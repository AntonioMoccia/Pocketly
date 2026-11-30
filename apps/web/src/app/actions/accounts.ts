"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import {
  fail,
  isoDateSchema,
  nullableId,
  ok,
  runAction,
  type ActionState,
} from "@/lib/actions";
import { requireWritableContext } from "@/lib/session";
import { api } from "@/lib/api";
import { ACCOUNT_CATEGORIES } from "@pocketly/domain/networth";
import { parseAmountToCents } from "@pocketly/domain/money";
import { today } from "@pocketly/domain/date";

const accountSchema = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(["checking", "savings", "pocket", "investment", "cash", "other"]),
  category: z.enum(ACCOUNT_CATEGORIES),
  currency: z.string().trim().length(3),
  liquid: z.preprocess((value) => value === "on" || value === "true", z.boolean()),
  parentId: nullableId,
  institutionId: nullableId,
  institutionName: z.string().trim().optional(),
  ownerUserId: nullableId,
  note: z.string().trim().max(500).optional(),
});

function refresh() {
  revalidatePath("/accounts");
  revalidatePath("/");
}

export async function saveAccountAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const redirectTo = String(formData.get("redirectTo") ?? "");
  const result = await runAction(async () => {
    await requireWritableContext();
    const accountId = String(formData.get("accountId") ?? "") || undefined;

    const parsed = accountSchema.parse({
      name: formData.get("name"),
      type: formData.get("type"),
      category: formData.get("category"),
      currency: formData.get("currency"),
      liquid: formData.get("liquid") ?? "false",
      parentId: formData.get("parentId") ?? "",
      institutionId: formData.get("institutionId") ?? "",
      institutionName: formData.get("institutionName") ?? "",
      ownerUserId: formData.get("ownerUserId") ?? "",
      note: formData.get("note") ?? "",
    });

    const input = {
      ...parsed,
      note: parsed.note ?? null,
      defaultPocketName: (await getTranslations("accounts"))("defaultPocketName"),
    };

    if (accountId) {
      await api.put(`/accounts/${encodeURIComponent(accountId)}`, input);
      refresh();
      return ok({ id: accountId });
    }

    const balanceText = String(formData.get("initialBalance") ?? "").trim();
    const amount = balanceText === "" ? null : parseAmountToCents(balanceText, parsed.currency);
    if (balanceText !== "" && amount === null) {
      return { status: "error", messageKey: "balances.invalidAmount", fieldErrors: { initialBalance: "invalid" } };
    }

    const { id } = await api.post<{ id: string }>("/accounts", { ...input, initialBalance: amount });
    refresh();
    return ok({ id });
  });

  // Chi ha scelto "Collego una banca" arriva sul conto, alla sezione bancaria.
  if (result.status === "success" && formData.get("source") === "bank" && result.id) {
    redirect(`/accounts/${result.id}?connect=1#bank`);
  }
  if (result.status === "success" && redirectTo) redirect(redirectTo);
  return result;
}

export async function archiveAccountAction(formData: FormData): Promise<void> {
  await requireWritableContext();
  const accountId = String(formData.get("accountId") ?? "");
  const archived = String(formData.get("archived") ?? "true") === "true";
  if (accountId) await api.post(`/accounts/${encodeURIComponent(accountId)}/archive`, { archived });
  refresh();
}

export async function deleteAccountAction(formData: FormData): Promise<void> {
  await requireWritableContext();
  const accountId = String(formData.get("accountId") ?? "");
  if (accountId) await api.delete(`/accounts/${encodeURIComponent(accountId)}`);
  refresh();
  // La pagina del conto eliminato non esiste piu: si torna ai conti, come nell'app.
  redirect("/accounts");
}

/**
 * Salvataggio dei saldi in blocco (F1.5): una schermata, un salvataggio.
 * I campi vuoti o invariati non scrivono nulla.
 */
export async function saveBalancesAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction(async () => {
    await requireWritableContext();
    const date = isoDateSchema.parse(formData.get("date") ?? today());
    if (date > today()) return fail("balances.futureDate");

    const updates: { accountId: string; amount: number }[] = [];
    const invalid: Record<string, string> = {};

    for (const [key, value] of formData.entries()) {
      if (!key.startsWith("balance:") || typeof value !== "string") continue;
      const accountId = key.slice("balance:".length);
      const text = value.trim();
      if (text === "") continue;

      const currency = String(formData.get(`currency:${accountId}`) ?? "EUR");
      const amount = parseAmountToCents(text, currency);
      if (amount === null) {
        invalid[key] = "invalid";
        continue;
      }

      // Un saldo identico a quello gia registrato non va riscritto.
      const previousText = String(formData.get(`previous:${accountId}`) ?? "");
      const previous = previousText === "" ? null : Number(previousText);
      if (previous !== null && previous === amount) continue;

      updates.push({ accountId, amount });
    }

    if (Object.keys(invalid).length > 0) {
      return { status: "error", messageKey: "balances.invalidAmount", fieldErrors: invalid };
    }
    if (updates.length === 0) return ok({ messageKey: "balances.nothingToSave" });

    const result = await api.post<{ saved: number; skipped: string[] }>("/balances", { date, updates });

    refresh();
    revalidatePath("/transactions");
    return ok({ messageKey: "balances.saved", messageValues: { count: result.saved } });
  });
}


type AccountRow = {
  id: string;
  parentId: string | null;
  isDefault: boolean;
  category: string;
  currency: string;
  liquid: boolean;
  institutionId: string | null;
  ownerUserId: string | null;
};

type EnvelopeRow = { id: string; name: string; kind: "real" | "virtual"; accountId: string; color: number };

/** Un colore stabile dal nome, come fa l'API per i Pocket nati da un conto. */
function colorOf(name: string): number {
  let sum = 0;
  for (const char of name) sum += char.codePointAt(0) ?? 0;
  return sum % 7;
}

/**
 * Nuovo Pocket sotto un conto, con una scelta sola che conta: dove stanno i
 * soldi.
 *  - in banca: esiste anche nella banca, ha un saldo suo (un conto figlio);
 *  - nell'app: una parte del saldo principale del conto, il disponibile lo
 *    calcola l'app da assegnato e spese (una busta virtuale).
 * In entrambi i casi si sceglie cosa fare degli avanzi a fine mese.
 */
export async function createPocketAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let created: string | null = null;
  const result = await runAction(async () => {
    await requireWritableContext();
    const parentId = String(formData.get("parentId") ?? "");
    const name = String(formData.get("name") ?? "").trim();
    if (!name) return { status: "error", messageKey: "errors.validation", fieldErrors: { name: "required" } };
    const where = formData.get("where") === "bank" ? "bank" : "app";
    const leftoverPolicy = formData.get("leftoverPolicy") === "sweep" ? "sweep" : "accumulate";
    const sweepToEnvelopeId = leftoverPolicy === "sweep" ? nullableId.parse(formData.get("sweepToEnvelopeId") ?? "") : null;
    if (leftoverPolicy === "sweep" && !sweepToEnvelopeId) {
      return { status: "error", messageKey: "accounts.sweepTargetRequired", fieldErrors: { sweepToEnvelopeId: "required" } };
    }

    const accounts = await api.get<AccountRow[]>("/accounts");
    const parent = accounts.find((account) => account.id === parentId && !account.parentId);
    if (!parent) return fail("errors.accountNotFound");

    if (where === "app") {
      // Vive nel saldo principale del conto: e li che stanno i soldi non
      // spostati in un Pocket della banca.
      const main = accounts.find((account) => account.parentId === parent.id && account.isDefault);
      const { id } = await api.post<{ id: string }>("/envelopes", {
        name,
        kind: "virtual",
        accountId: main?.id ?? parent.id,
        leftoverPolicy,
        sweepToEnvelopeId,
        color: colorOf(name),
      });
      created = `/envelopes/${id}`;
    } else {
      const balanceText = String(formData.get("initialBalance") ?? "").trim();
      const amount = balanceText === "" ? null : parseAmountToCents(balanceText, parent.currency);
      if (balanceText !== "" && amount === null) {
        return { status: "error", messageKey: "balances.invalidAmount", fieldErrors: { initialBalance: "invalid" } };
      }
      const { id } = await api.post<{ id: string }>("/accounts", {
        name,
        type: "pocket",
        category: parent.category,
        currency: parent.currency.trim(),
        liquid: parent.liquid,
        parentId: parent.id,
        institutionId: parent.institutionId,
        ownerUserId: parent.ownerUserId,
        note: null,
        defaultPocketName: (await getTranslations("accounts"))("defaultPocketName"),
        initialBalance: amount,
      });
      // Il Pocket in banca nasce con la sua busta: gli avanzi si scelgono li.
      if (leftoverPolicy === "sweep") {
        const envelopes = await api.get<EnvelopeRow[]>("/envelopes");
        const envelope = envelopes.find((row) => row.kind === "real" && row.accountId === id);
        if (envelope) {
          await api.put(`/envelopes/${encodeURIComponent(envelope.id)}`, {
            name: envelope.name,
            kind: envelope.kind,
            accountId: envelope.accountId,
            leftoverPolicy,
            sweepToEnvelopeId,
            color: envelope.color,
          });
        }
      }
      created = `/accounts/${id}`;
    }
    refresh();
    revalidatePath("/budget");
    revalidatePath("/transactions");
    return ok();
  });
  if (result.status === "success" && created) redirect(created);
  return result;
}
