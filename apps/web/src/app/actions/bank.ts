"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { fail, ok, runAction, type ActionState } from "@/lib/actions";
import { assertOwner, requireWritableContext } from "@/lib/session";
import { api } from "@/lib/api";

/** Conto da cui e partito il collegamento: il ritorno dalla banca riporta li. */
const BANK_RETURN_COOKIE = "pocketly_bank_return";

/** Si va solo verso pagine sicure della banca: mai un indirizzo qualunque. */
function assertBankUrl(url: string): string {
  if (new URL(url).protocol !== "https:") throw new Error("URL della banca non sicuro");
  return url;
}

function refresh(connectionId?: string) {
  revalidatePath("/accounts");
  if (connectionId) revalidatePath(`/accounts/bank/${connectionId}`);
  revalidatePath("/transactions");
  revalidatePath("/");
}

/**
 * Avvia il consenso e manda il browser sul sito della banca. Il ritorno
 * arriva su /accounts/bank/callback.
 */
export async function startBankConnectionAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let url: string | null = null;
  const result = await runAction(async () => {
    const context = await requireWritableContext();
    assertOwner(context);
    const parsed = z
      .object({
        aspspName: z.string().trim().min(1),
        country: z.string().trim().length(2),
        replacesConnectionId: z.string().uuid().nullable(),
      })
      .parse({
        aspspName: formData.get("aspspName"),
        country: formData.get("country") ?? "IT",
        replacesConnectionId: String(formData.get("replacesConnectionId") ?? "") || null,
      });
    const started = await api.post<{ url: string }>("/bank/connections", {
      ...parsed,
      language: context.locale === "en" ? "en" : "it",
    });
    url = assertBankUrl(started.url);

    const returnAccountId = z.string().uuid().safeParse(formData.get("returnAccountId"));
    const store = await cookies();
    if (returnAccountId.success) {
      store.set(BANK_RETURN_COOKIE, returnAccountId.data, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 15 * 60,
      });
    } else {
      store.delete(BANK_RETURN_COOKIE);
    }
    return ok();
  });
  // Il redirect sta fuori da runAction: e un'eccezione di controllo di Next.
  if (result.status === "success" && url) redirect(url);
  return result.status === "success" ? fail("bank.startFailed") : result;
}

/**
 * Rinnovo: stessa banca, nuova connessione che prende il posto della vecchia.
 * Se non parte si torna alla scelta della banca con un messaggio, non a una
 * pagina d'errore.
 */
export async function renewBankConnectionAction(formData: FormData): Promise<void> {
  const context = await requireWritableContext();
  assertOwner(context);
  const connectionId = z.string().uuid().parse(formData.get("connectionId"));
  let target: string;
  try {
    const started = await api.post<{ url: string }>("/bank/connections", {
      aspspName: String(formData.get("aspspName") ?? ""),
      country: String(formData.get("country") ?? "IT"),
      replacesConnectionId: connectionId,
      language: context.locale === "en" ? "en" : "it",
    });
    target = assertBankUrl(started.url);
  } catch {
    target = `/accounts/bank/new?error=bank_upstream&replaces=${connectionId}`;
  }
  redirect(target);
}

export async function linkBankAccountAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction(async () => {
    await requireWritableContext();
    const bankAccountId = String(formData.get("bankAccountId") ?? "");
    const connectionId = String(formData.get("connectionId") ?? "");
    const target = String(formData.get("target") ?? "");
    if (!bankAccountId) return fail("errors.notFound");

    await api.post(
      `/bank/accounts/${encodeURIComponent(bankAccountId)}/link`,
      target === "__new__" ? { create: true } : { accountId: target === "" ? null : target },
    );
    refresh(connectionId);
    return ok();
  });
}

/** Porta in Pocketly i conti della banca: il conto con l'IBAN e i suoi Pocket. */
export async function setupBankConnectionAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction(async () => {
    await requireWritableContext();
    const connectionId = z.string().uuid().parse(formData.get("connectionId"));
    const result = await api.post<{ accounts: number; pockets: number }>(
      `/bank/connections/${encodeURIComponent(connectionId)}/setup`,
      {},
    );
    refresh(connectionId);
    return ok({ messageKey: "bank.setupDone", messageValues: result });
  });
}

/** Abbina al conto aperto un conto bancario gia autorizzato. */
export async function attachBankAccountAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction(async () => {
    await requireWritableContext();
    const accountId = z.string().uuid().parse(formData.get("accountId"));
    const bankAccountId = z.string().uuid().parse(formData.get("bankAccountId"));
    await api.post(`/bank/accounts/${encodeURIComponent(bankAccountId)}/link`, { accountId });
    revalidatePath(`/accounts/${accountId}`);
    refresh();
    return ok();
  });
}

/**
 * Abbina in un colpo i Pocket della banca ai Pocket del conto: per ognuno un
 * Pocket esistente, "__new__" per crearlo sotto il conto con lo stesso nome,
 * o niente. Revolut espone ogni Pocket come conto separato: cosi la struttura
 * di Pocketly ricalca quella della banca.
 */
export async function linkBankPocketsAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction(async () => {
    await requireWritableContext();
    const mainAccountId = z.string().uuid().parse(formData.get("mainAccountId"));
    const currency = z.string().trim().length(3).parse(formData.get("currency"));

    let linked = 0;
    for (const [key, raw] of formData.entries()) {
      if (!key.startsWith("pocket:") || typeof raw !== "string" || raw === "") continue;
      const bankAccountId = z.string().uuid().parse(key.slice("pocket:".length));
      let accountId = raw;
      if (raw === "__new__") {
        const name = String(formData.get(`name:${bankAccountId}`) ?? "").trim().slice(0, 80) || "Pocket";
        const created = await api.post<{ id: string }>("/accounts", {
          name,
          type: "pocket",
          category: "pocket",
          currency,
          liquid: true,
          parentId: mainAccountId,
          institutionId: null,
          ownerUserId: null,
          note: null,
          initialBalance: null,
        });
        accountId = created.id;
      }
      z.string().uuid().parse(accountId);
      await api.post(`/bank/accounts/${encodeURIComponent(bankAccountId)}/link`, { accountId });
      linked += 1;
    }

    revalidatePath(`/accounts/${mainAccountId}`);
    refresh();
    return ok({ messageKey: "bank.pocketsLinked", messageValues: { count: linked } });
  });
}

/** Stacca il conto dalla banca: saldi e movimenti gia letti restano. */
export async function detachBankAccountAction(formData: FormData): Promise<void> {
  await requireWritableContext();
  const accountId = String(formData.get("accountId") ?? "");
  const bankAccountId = z.string().uuid().parse(formData.get("bankAccountId"));
  await api.post(`/bank/accounts/${encodeURIComponent(bankAccountId)}/link`, { accountId: null });
  if (accountId) revalidatePath(`/accounts/${accountId}`);
  refresh();
}

export async function syncBankConnectionAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction(async () => {
    await requireWritableContext();
    const connectionId = String(formData.get("connectionId") ?? "");
    if (!connectionId) return fail("errors.notFound");
    const result = await api.post<{ outcome: string; imported: number }>(
      `/bank/connections/${encodeURIComponent(connectionId)}/sync`,
    );
    refresh(connectionId);
    if (result.outcome === "expired") return fail("bank.consentExpired");
    if (result.outcome === "rate_limited") return fail("bank.rateLimited");
    if (result.outcome === "error") return fail("bank.syncFailed");
    if (result.outcome === "skipped") return fail("bank.tooSoon");
    return ok({ messageKey: "bank.synced", messageValues: { count: result.imported } });
  });
}

export async function disconnectBankAction(formData: FormData): Promise<void> {
  const context = await requireWritableContext();
  assertOwner(context);
  const connectionId = String(formData.get("connectionId") ?? "");
  if (connectionId) await api.delete(`/bank/connections/${encodeURIComponent(connectionId)}`);
  refresh();
  redirect("/accounts");
}
