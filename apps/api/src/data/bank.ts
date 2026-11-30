/**
 * Collegamento bancario (fase 2): consenso, conti trovati, collegamento ai
 * conti di Pocketly. La sincronizzazione sta in `bank-sync.ts`.
 *
 * Segreti: la sessione del provider si salva solo cifrata, lo state del
 * consenso solo come hash, l'IBAN solo mascherato. Nessuna funzione di
 * questo modulo restituisce la sessione.
 */
import { randomBytes } from "node:crypto";
import { and, eq, gt, inArray, isNotNull, lt, ne } from "drizzle-orm";
import { db } from "@api/db";
import { accounts, bankAccounts, bankConnections } from "@api/db/schema";
import { getBankProvider, type Aspsp, type BankProvider } from "@api/bank";
import {
  appBankState,
  consentStatus,
  clampConsentValidUntil,
  isAppRedirect,
  type ConsentStatus,
} from "@pocketly/domain/bank";
import { decryptSecret, encryptSecret, hashToken } from "@api/lib/crypto";
import { bankConfig } from "@api/bank/config";
import { createAccount, DomainError } from "./accounts";
import { ensureEnvelopeForAccount } from "./envelopes";

/** Il ritorno dalla banca deve arrivare entro questo tempo. */
const STATE_TTL_MS = 15 * 60 * 1000;

export function requireProvider(provider?: BankProvider): BankProvider {
  const resolved = provider ?? getBankProvider();
  if (!resolved) throw new DomainError("bankNotConfigured");
  return resolved;
}

/**
 * Catalogo delle banche, in memoria per un'ora: cambia di rado, e ogni
 * richiesta a vuoto consuma la quota dell'applicazione.
 */
const CATALOG_TTL_MS = 60 * 60 * 1000;
const catalogs = new WeakMap<BankProvider, Map<string, { at: number; banks: Aspsp[] }>>();

export async function listBankInstitutions(country: string, provider?: BankProvider): Promise<Aspsp[]> {
  const bank = requireProvider(provider);
  const key = country.trim().toUpperCase();
  const byCountry = catalogs.get(bank) ?? new Map<string, { at: number; banks: Aspsp[] }>();
  catalogs.set(bank, byCountry);
  const cached = byCountry.get(key);
  if (cached && Date.now() - cached.at < CATALOG_TTL_MS) return cached.banks;
  const banks = await bank.listInstitutions(key);
  byCountry.set(key, { at: Date.now(), banks });
  return banks;
}

/** "IT60X0542811101000000123456" -> "IT60 •••• 3456". */
export function maskIban(iban: string | null): string | null {
  if (!iban) return null;
  const compact = iban.replace(/\s+/g, "");
  if (compact.length < 8) return "••••";
  return `${compact.slice(0, 4)} •••• ${compact.slice(-4)}`;
}

// ---------------------------------------------------------------------------
// Consenso
// ---------------------------------------------------------------------------

export async function startConnection(
  householdId: string,
  userId: string,
  input: {
    aspspName: string;
    country: string;
    replacesConnectionId?: string | null;
    language?: string;
    redirectUrl?: string;
    /** Collegamento partito dall'app: il sito, al ritorno, rimanda qui. */
    appRedirect?: string | null;
  },
  provider?: BankProvider,
): Promise<{ url: string; connectionId: string }> {
  const bank = requireProvider(provider);
  if (input.appRedirect && !isAppRedirect(input.appRedirect)) throw new DomainError("validation");
  const country = input.country.trim().toUpperCase();

  // La banca deve esistere nel catalogo: da li vengono durata del consenso e
  // header richiesti.
  const aspsp = (await listBankInstitutions(country, bank)).find(
    (row) => row.name === input.aspspName,
  );
  if (!aspsp) throw new DomainError("bankNotFound");

  if (input.replacesConnectionId) {
    const [previous] = await db
      .select({ id: bankConnections.id })
      .from(bankConnections)
      .where(
        and(
          eq(bankConnections.id, input.replacesConnectionId),
          eq(bankConnections.householdId, householdId),
        ),
      );
    if (!previous) throw new DomainError("notFound");
  }

  const random = randomBytes(32).toString("base64url");
  const state = input.appRedirect ? appBankState(input.appRedirect, random) : random;
  const [row] = await db
    .insert(bankConnections)
    .values({
      householdId,
      aspspName: aspsp.name,
      aspspCountry: aspsp.country,
      status: "pending",
      stateHash: hashToken(state),
      stateExpiresAt: new Date(Date.now() + STATE_TTL_MS),
      psuHeaders: aspsp.requiredPsuHeaders,
      replacesConnectionId: input.replacesConnectionId ?? null,
      createdBy: userId,
    })
    .returning({ id: bankConnections.id });
  if (!row) throw new DomainError("validation");

  const redirectUrl = input.redirectUrl ?? defaultRedirectUrl();
  const { url } = await bank.startConsent({
    aspsp: { name: aspsp.name, country: aspsp.country },
    validUntil: clampConsentValidUntil(new Date(), aspsp.maxConsentSeconds),
    state,
    redirectUrl,
    language: input.language,
  });
  return { url, connectionId: row.id };
}

function defaultRedirectUrl(): string {
  const config = bankConfig();
  if (config) return config.redirectUrl;
  const app = (process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return `${app}/accounts/bank/callback`;
}

/**
 * Ritorno dalla banca. Lo state deve corrispondere a una richiesta in corso
 * dello stesso household e dello stesso utente, non scaduta: altrimenti il
 * codice non si scambia.
 */
export async function completeConnection(
  householdId: string,
  userId: string,
  input: { code: string; state: string },
  provider?: BankProvider,
): Promise<{ connectionId: string }> {
  const bank = requireProvider(provider);
  // Verifica e consumo dello state in un'unica istruzione: due ritorni
  // simultanei con lo stesso valore non possono passare entrambi.
  const [pending] = await db
    .update(bankConnections)
    .set({ stateHash: null, stateExpiresAt: null })
    .where(
      and(
        eq(bankConnections.stateHash, hashToken(input.state)),
        eq(bankConnections.householdId, householdId),
        eq(bankConnections.status, "pending"),
        eq(bankConnections.createdBy, userId),
        gt(bankConnections.stateExpiresAt, new Date()),
      ),
    )
    .returning();
  if (!pending) throw new DomainError("bankStateInvalid");

  let session: Awaited<ReturnType<BankProvider["completeConsent"]>>;
  try {
    session = await bank.completeConsent(input.code);
  } catch (error) {
    // Nessuna sessione: la richiesta non lascia tracce, si riprova da capo.
    await db.delete(bankConnections).where(eq(bankConnections.id, pending.id));
    throw error;
  }

  // Sessione valida ma senza conti: con l'app Enable Banking in modalita
  // ristretta succede finche i conti non sono abilitati dal Control Panel.
  // Una connessione "attiva" vuota non sincronizzerebbe mai nulla.
  if (session.accounts.length === 0) {
    await bank.revoke(session.sessionId).catch(() => undefined);
    await db.delete(bankConnections).where(eq(bankConnections.id, pending.id));
    throw new DomainError("bankNoAccounts");
  }

  const replaced = await db.transaction(async (tx) => {
    await tx
      .update(bankConnections)
      .set({
        status: "active",
        sessionRefEnc: encryptSecret(session.sessionId),
        consentValidUntil: session.validUntil ? new Date(session.validUntil) : null,
        lastError: null,
      })
      .where(eq(bankConnections.id, pending.id));

    // Conti della connessione che questa rinnova: i collegamenti passano ai
    // conti nuovi corrispondenti.
    const previous = pending.replacesConnectionId
      ? await tx
          .select()
          .from(bankAccounts)
          .where(eq(bankAccounts.connectionId, pending.replacesConnectionId))
      : [];

    // Ogni riga vecchia passa il suo collegamento una volta sola.
    const used = new Set<string>();
    for (const account of session.accounts) {
      const masked = maskIban(account.iban);
      // Prima l'impronta stabile del conto; l'IBAN mascherato solo se non e
      // ambiguo (prime e ultime quattro cifre possono coincidere).
      const byHash = account.identificationHash
        ? previous.find(
            (old) => !used.has(old.id) && old.identificationHash === account.identificationHash,
          )
        : undefined;
      const byIban =
        masked !== null &&
        previous.filter((old) => old.ibanMasked === masked).length === 1 &&
        session.accounts.filter((other) => maskIban(other.iban) === masked).length === 1
          ? previous.find((old) => !used.has(old.id) && old.ibanMasked === masked)
          : undefined;
      const match = byHash ?? byIban;
      if (match) used.add(match.id);
      if (match?.accountId) {
        // Prima si libera il conto Pocketly dalla riga vecchia.
        await tx.update(bankAccounts).set({ accountId: null }).where(eq(bankAccounts.id, match.id));
      }
      await tx
        .insert(bankAccounts)
        .values({
          householdId,
          connectionId: pending.id,
          providerAccountUid: account.uid,
          identificationHash: account.identificationHash,
          ibanMasked: masked,
          name: account.name?.slice(0, 100) ?? null,
          currency: account.currency,
          accountId: match?.accountId ?? null,
          lastSyncedAt: match?.lastSyncedAt ?? null,
          lastTransactionDate: match?.lastTransactionDate ?? null,
        })
        .onConflictDoNothing();
    }

    if (!pending.replacesConnectionId) return null;
    const [old] = await tx
      .update(bankConnections)
      .set({ status: "revoked" })
      .where(
        and(
          eq(bankConnections.id, pending.replacesConnectionId),
          eq(bankConnections.householdId, householdId),
        ),
      )
      .returning({ sessionRefEnc: bankConnections.sessionRefEnc, id: bankConnections.id });
    return old ?? null;
  });

  // La sessione vecchia si chiude solo dopo che la nuova e attiva: alcune
  // banche ammettono un consenso alla volta.
  if (replaced?.sessionRefEnc) {
    await revokeQuietly(bank, replaced.sessionRefEnc);
    await db
      .update(bankConnections)
      .set({ sessionRefEnc: null })
      .where(eq(bankConnections.id, replaced.id));
  }

  return { connectionId: pending.id };
}

/** Revoca la sessione presso la banca; false se non e riuscita. */
async function revokeQuietly(bank: BankProvider, sessionRefEnc: string): Promise<boolean> {
  try {
    await bank.revoke(decryptSecret(sessionRefEnc));
    return true;
  } catch {
    return false;
  }
}

/**
 * Scollega: la connessione smette subito di sincronizzare. La sessione si
 * cancella solo se la banca ha confermato la revoca; altrimenti resta
 * (cifrata) e il job riprova, perche il consenso presso la banca non resti
 * vivo senza piu un modo per chiuderlo.
 */
export async function disconnectConnection(
  householdId: string,
  connectionId: string,
  provider?: BankProvider,
): Promise<{ revoked: boolean }> {
  const [row] = await db
    .select({ id: bankConnections.id, sessionRefEnc: bankConnections.sessionRefEnc })
    .from(bankConnections)
    .where(and(eq(bankConnections.id, connectionId), eq(bankConnections.householdId, householdId)));
  if (!row) throw new DomainError("notFound");

  const bank = provider ?? getBankProvider();
  const revoked = !row.sessionRefEnc || (bank ? await revokeQuietly(bank, row.sessionRefEnc) : false);

  await db
    .update(bankConnections)
    .set({
      status: "revoked",
      stateHash: null,
      ...(revoked ? { sessionRefEnc: null } : { lastError: "revoke_pending" }),
    })
    .where(eq(bankConnections.id, row.id));
  // I conti di Pocketly tornano liberi per un'altra connessione.
  await db.update(bankAccounts).set({ accountId: null }).where(eq(bankAccounts.connectionId, row.id));
  return { revoked };
}

/** Job: riprova le revoche non riuscite. */
export async function retryPendingRevocations(provider?: BankProvider): Promise<number> {
  const bank = provider ?? getBankProvider();
  if (!bank) return 0;
  const rows = await db
    .select({ id: bankConnections.id, sessionRefEnc: bankConnections.sessionRefEnc })
    .from(bankConnections)
    .where(and(eq(bankConnections.status, "revoked"), isNotNull(bankConnections.sessionRefEnc)));
  let done = 0;
  for (const row of rows) {
    if (row.sessionRefEnc && (await revokeQuietly(bank, row.sessionRefEnc))) {
      await db
        .update(bankConnections)
        .set({ sessionRefEnc: null, lastError: null })
        .where(eq(bankConnections.id, row.id));
      done += 1;
    }
  }
  return done;
}

/**
 * Prima di un ripristino da backup: revoca e cancella le connessioni
 * dell'household, che il backup non contiene.
 */
export async function revokeAllConnections(householdId: string): Promise<void> {
  const bank = getBankProvider();
  const rows = await db
    .select({ id: bankConnections.id, sessionRefEnc: bankConnections.sessionRefEnc })
    .from(bankConnections)
    .where(and(eq(bankConnections.householdId, householdId), isNotNull(bankConnections.sessionRefEnc)));
  for (const row of rows) {
    if (bank && row.sessionRefEnc) await revokeQuietly(bank, row.sessionRefEnc);
  }
}

// ---------------------------------------------------------------------------
// Elenco
// ---------------------------------------------------------------------------

export type BankAccountView = {
  id: string;
  name: string | null;
  ibanMasked: string | null;
  currency: string;
  accountId: string | null;
  accountName: string | null;
  lastSyncedAt: Date | null;
};

export type BankConnectionView = {
  id: string;
  aspspName: string;
  aspspCountry: string;
  status: "active" | "expired" | "error";
  consent: ConsentStatus;
  consentValidUntil: Date | null;
  lastSyncAt: Date | null;
  nextSyncAfter: Date | null;
  lastError: string | null;
  accounts: BankAccountView[];
};

/** Connessioni da mostrare: niente richieste in corso, niente revocate. */
export async function listConnections(householdId: string): Promise<BankConnectionView[]> {
  const rows = await db
    .select({
      id: bankConnections.id,
      aspspName: bankConnections.aspspName,
      aspspCountry: bankConnections.aspspCountry,
      status: bankConnections.status,
      consentValidUntil: bankConnections.consentValidUntil,
      lastSyncAt: bankConnections.lastSyncAt,
      nextSyncAfter: bankConnections.nextSyncAfter,
      lastError: bankConnections.lastError,
    })
    .from(bankConnections)
    .where(
      and(
        eq(bankConnections.householdId, householdId),
        inArray(bankConnections.status, ["active", "expired", "error"]),
      ),
    )
    .orderBy(bankConnections.createdAt);
  if (rows.length === 0) return [];

  const linked = await db
    .select({
      id: bankAccounts.id,
      connectionId: bankAccounts.connectionId,
      name: bankAccounts.name,
      ibanMasked: bankAccounts.ibanMasked,
      currency: bankAccounts.currency,
      accountId: bankAccounts.accountId,
      accountName: accounts.name,
      lastSyncedAt: bankAccounts.lastSyncedAt,
    })
    .from(bankAccounts)
    .leftJoin(accounts, eq(accounts.id, bankAccounts.accountId))
    .where(
      inArray(
        bankAccounts.connectionId,
        rows.map((row) => row.id),
      ),
    );

  return rows.map((row) => ({
    ...row,
    aspspCountry: row.aspspCountry.trim(),
    status: row.status as BankConnectionView["status"],
    // Senza scadenza nota una connessione attiva si considera valida.
    consent:
      row.status === "expired"
        ? "expired"
        : row.consentValidUntil
          ? consentStatus(row.consentValidUntil)
          : "ok",
    accounts: linked
      .filter((account) => account.connectionId === row.id)
      .map(({ connectionId: _connectionId, ...account }) => ({
        ...account,
        currency: account.currency.trim(),
      })),
  }));
}

export async function getConnectionView(
  householdId: string,
  connectionId: string,
): Promise<BankConnectionView | null> {
  return (await listConnections(householdId)).find((row) => row.id === connectionId) ?? null;
}

// ---------------------------------------------------------------------------
// Collegamento ai conti di Pocketly
// ---------------------------------------------------------------------------

/**
 * Collega un conto della banca a un conto di Pocketly (o ne crea uno), o lo
 * scollega con `{ accountId: null }`. Un conto principale riceve il saldo nel
 * suo Pocket Principale; un Pocket (Revolut li espone come conti separati)
 * lo riceve direttamente.
 */
export async function linkBankAccount(
  householdId: string,
  bankAccountId: string,
  target: { accountId: string | null } | { create: true },
): Promise<{ accountId: string | null }> {
  // Solo conti di connessioni in uso: non quelle revocate o mai completate.
  const [found] = await db
    .select({ bankAccount: bankAccounts, aspspName: bankConnections.aspspName })
    .from(bankAccounts)
    .innerJoin(bankConnections, eq(bankConnections.id, bankAccounts.connectionId))
    .where(
      and(
        eq(bankAccounts.id, bankAccountId),
        eq(bankAccounts.householdId, householdId),
        inArray(bankConnections.status, ["active", "expired", "error"]),
      ),
    );
  if (!found) throw new DomainError("notFound");
  const bankAccount = found.bankAccount;
  const currency = bankAccount.currency.trim();

  let accountId: string | null;
  if ("create" in target) {
    accountId = await createForBankAccount(householdId, bankAccount, found.aspspName);
  } else {
    accountId = target.accountId;
    if (accountId) {
      const [account] = await db
        .select({ isDefault: accounts.isDefault, currency: accounts.currency })
        .from(accounts)
        .where(and(eq(accounts.id, accountId), eq(accounts.householdId, householdId)));
      if (!account) throw new DomainError("accountNotFound");
      // Il Principale riceve il saldo dal conto a cui appartiene: abbinarlo da
      // solo darebbe due fonti per lo stesso saldo.
      if (account.isDefault) throw new DomainError("bankLinkPocket");
      if (account.currency.trim() !== currency) throw new DomainError("bankLinkCurrency");

      // Un conto di Pocketly riceve una sola fonte bancaria attiva.
      const [taken] = await db
        .select({ id: bankAccounts.id })
        .from(bankAccounts)
        .innerJoin(bankConnections, eq(bankConnections.id, bankAccounts.connectionId))
        .where(
          and(
            eq(bankAccounts.accountId, accountId),
            ne(bankAccounts.id, bankAccountId),
            inArray(bankConnections.status, ["active", "expired", "error"]),
          ),
        );
      if (taken) throw new DomainError("bankLinkTaken");
    }
  }

  // Cambiando conto, il prossimo sync riparte dallo storico completo.
  const changed = accountId !== bankAccount.accountId;
  try {
    await db
      .update(bankAccounts)
      .set({
        accountId,
        ...(changed ? { lastTransactionDate: null, lastSyncedAt: null } : {}),
      })
      .where(eq(bankAccounts.id, bankAccountId));
  } catch (error) {
    // L'indice unico protegge dalle richieste simultanee sullo stesso conto.
    if (error instanceof Error && /bank_accounts_account_unique/.test(String(error.message) + String((error as { cause?: unknown }).cause ?? ""))) {
      throw new DomainError("bankLinkTaken");
    }
    throw error;
  }
  return { accountId };
}

/**
 * Crea in Pocketly il conto per un conto della banca. Chi ha l'IBAN e un conto
 * vero e diventa un conto principale col nome della banca; chi non ce l'ha
 * (i Pocket di Revolut) diventa un Pocket in banca sotto il conto con l'IBAN
 * della stessa connessione e valuta, se e gia in Pocketly.
 */
async function createForBankAccount(
  householdId: string,
  bankAccount: typeof bankAccounts.$inferSelect,
  aspspName: string,
): Promise<string> {
  const currency = bankAccount.currency.trim();
  const name = bankAccount.name?.trim() || bankAccount.ibanMasked || "Conto";

  if (!bankAccount.ibanMasked) {
    const siblings = await db
      .select({ accountId: bankAccounts.accountId, currency: bankAccounts.currency })
      .from(bankAccounts)
      .where(
        and(
          eq(bankAccounts.connectionId, bankAccount.connectionId),
          isNotNull(bankAccounts.ibanMasked),
          isNotNull(bankAccounts.accountId),
        ),
      );
    const main = siblings.find((row) => row.currency.trim() === currency && row.accountId);
    if (main?.accountId) {
      const [mainAccount] = await db
        .select({ id: accounts.id, parentId: accounts.parentId })
        .from(accounts)
        .where(and(eq(accounts.id, main.accountId), eq(accounts.householdId, householdId)));
      if (mainAccount) {
        const pocketId = await createAccount(householdId, {
          name,
          type: "pocket",
          category: "pocket",
          currency,
          liquid: true,
          parentId: mainAccount.parentId ?? mainAccount.id,
          institutionId: null,
          ownerUserId: null,
          note: null,
        });
        await ensureEnvelopeForAccount(householdId, pocketId, name, colorFor(name));
        return pocketId;
      }
    }
  }

  // "Conto EUR" dice poco: il conto principale prende il nome della banca.
  const generic = /^(conto|account|main|current)\b/i.test(name) || name === bankAccount.ibanMasked;
  return createAccount(householdId, {
    name: generic ? aspspName : name,
    type: "checking",
    category: "operational",
    currency,
    liquid: true,
    parentId: null,
    institutionId: null,
    ownerUserId: null,
    note: null,
  });
}

function colorFor(name: string): number {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % 7;
}

/**
 * Porta in Pocketly tutti i conti non ancora abbinati di una connessione:
 * prima i conti con l'IBAN, poi i Pocket della banca sotto di loro.
 */
export async function setupConnectionAccounts(
  householdId: string,
  connectionId: string,
): Promise<{ accounts: number; pockets: number }> {
  const rows = await db
    .select({ id: bankAccounts.id, iban: bankAccounts.ibanMasked, accountId: bankAccounts.accountId })
    .from(bankAccounts)
    .where(and(eq(bankAccounts.connectionId, connectionId), eq(bankAccounts.householdId, householdId)));
  if (rows.length === 0) throw new DomainError("notFound");

  const result = { accounts: 0, pockets: 0 };
  const pending = rows.filter((row) => !row.accountId);
  for (const row of [...pending.filter((row) => row.iban), ...pending.filter((row) => !row.iban)]) {
    await linkBankAccount(householdId, row.id, { create: true });
    if (row.iban) result.accounts += 1;
    else result.pockets += 1;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Manutenzione (job)
// ---------------------------------------------------------------------------

/** Le richieste di consenso abbandonate a meta si cancellano dopo un giorno. */
export async function purgeStalePending(): Promise<number> {
  const removed = await db
    .delete(bankConnections)
    .where(
      and(
        eq(bankConnections.status, "pending"),
        lt(bankConnections.createdAt, new Date(Date.now() - 86_400_000)),
      ),
    )
    .returning({ id: bankConnections.id });
  return removed.length;
}

/** Le connessioni con il consenso scaduto smettono di sincronizzare. */
export async function markExpiredConnections(): Promise<number> {
  const expired = await db
    .update(bankConnections)
    .set({ status: "expired" })
    .where(
      and(
        eq(bankConnections.status, "active"),
        isNotNull(bankConnections.consentValidUntil),
        lt(bankConnections.consentValidUntil, new Date()),
      ),
    )
    .returning({ id: bankConnections.id });
  return expired.length;
}
