import { and, desc, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@api/db";
import { balanceSnapshots, bankAccounts, bankConnections, transactions } from "@api/db/schema";
import {
  completeConnection,
  disconnectConnection,
  linkBankAccount,
  listConnections,
  startConnection,
} from "@api/data/bank";
import { syncAllDue, syncConnection } from "@api/data/bank-sync";
import { createAccount } from "@api/data/accounts";
import { ensureEnvelopeForAccount } from "@api/data/envelopes";
import { decryptSecret } from "@api/lib/crypto";
import { BankProviderError, type BankProvider } from "@api/bank/provider";
import { bankStateAppRedirect, type BankTxInput } from "@pocketly/domain/bank";
import { seedHousehold } from "../support/fixtures";

/** Provider finto: una banca, un conto, movimenti e saldo modificabili. */
function fakeProvider() {
  const state = {
    lastStart: null as null | { state: string; validUntil: string },
    sessions: 0,
    revoked: [] as string[],
    balance: "1000.00",
    transactions: [] as BankTxInput[],
    fail: null as null | BankProviderError,
    accountHash: "hash-bper",
    noAccounts: false,
  };
  const provider: BankProvider = {
    async listInstitutions() {
      return [
        {
          name: "Mock ASPSP",
          country: "IT",
          logo: null,
          maxConsentSeconds: 180 * 86400,
          requiredPsuHeaders: [],
          beta: false,
        },
      ];
    },
    async startConsent(input) {
      state.lastStart = { state: input.state, validUntil: input.validUntil };
      return { url: "https://bank.example/login", authorizationId: "auth-1" };
    },
    async completeConsent() {
      state.sessions += 1;
      return {
        sessionId: `session-${state.sessions}`,
        validUntil: "2027-04-01T00:00:00+00:00",
        accounts: state.noAccounts
          ? []
          : [
              {
                uid: `uid-${state.sessions}`,
                iban: "IT60X0542811101000000123456",
                name: "Conto BPER",
                currency: "EUR",
                identificationHash: state.accountHash,
                cashAccountType: "CACC",
              },
            ],
      };
    },
    async fetchBalances() {
      if (state.fail) throw state.fail;
      return [{ type: "CLBD", amount: { currency: "EUR", amount: state.balance } }];
    },
    async fetchTransactions() {
      if (state.fail) throw state.fail;
      return state.transactions;
    },
    async revoke(sessionId) {
      state.revoked.push(sessionId);
    },
  };
  return { provider, state };
}

const tx = (ref: string, amount: string, creditDebit: "CRDT" | "DBIT", date = "2026-10-10") => ({
  entryReference: ref,
  amount: { currency: "EUR", amount },
  creditDebit,
  status: "BOOK",
  bookingDate: date,
  remittance: [`Movimento ${ref}`],
});

async function connect(seed: Awaited<ReturnType<typeof seedHousehold>>, fake = fakeProvider()) {
  await startConnection(
    seed.householdId,
    seed.userId,
    { aspspName: "Mock ASPSP", country: "IT" },
    fake.provider,
  );
  const { connectionId } = await completeConnection(
    seed.householdId,
    seed.userId,
    { code: "code-1", state: fake.state.lastStart!.state },
    fake.provider,
  );
  return { connectionId, fake };
}

describe("consenso", () => {
  let seed: Awaited<ReturnType<typeof seedHousehold>>;
  beforeEach(async () => {
    seed = await seedHousehold();
  });

  it("avvia con uno state di cui si salva solo l'hash", async () => {
    const fake = fakeProvider();
    const { url } = await startConnection(
      seed.householdId,
      seed.userId,
      { aspspName: "Mock ASPSP", country: "IT" },
      fake.provider,
    );
    expect(url).toBe("https://bank.example/login");
    const [row] = await db
      .select()
      .from(bankConnections)
      .where(eq(bankConnections.householdId, seed.householdId));
    expect(row?.status).toBe("pending");
    expect(row?.stateHash).toBeTruthy();
    expect(row?.stateHash).not.toBe(fake.state.lastStart!.state);
  });

  it("partito dall'app: lo state porta il rimando all'app e si completa come gli altri", async () => {
    const fake = fakeProvider();
    await startConnection(
      seed.householdId,
      seed.userId,
      { aspspName: "Mock ASPSP", country: "IT", appRedirect: "pocketly://bank" },
      fake.provider,
    );
    const state = fake.state.lastStart!.state;
    expect(bankStateAppRedirect(state)).toBe("pocketly://bank");

    const { connectionId } = await completeConnection(
      seed.householdId,
      seed.userId,
      { code: "c", state },
      fake.provider,
    );
    const [row] = await db.select().from(bankConnections).where(eq(bankConnections.id, connectionId));
    expect(row?.status).toBe("active");
  });

  it("partito dall'app: un rimando che non e dell'app viene rifiutato", async () => {
    await expect(
      startConnection(
        seed.householdId,
        seed.userId,
        { aspspName: "Mock ASPSP", country: "IT", appRedirect: "https://evil.example" },
        fakeProvider().provider,
      ),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("una banca che non c'e nel catalogo viene rifiutata", async () => {
    await expect(
      startConnection(
        seed.householdId,
        seed.userId,
        { aspspName: "Banca Inventata", country: "IT" },
        fakeProvider().provider,
      ),
    ).rejects.toMatchObject({ code: "bankNotFound" });
  });

  it("completa il consenso: sessione cifrata, conti salvati, IBAN mascherato", async () => {
    const { connectionId } = await connect(seed);
    const [row] = await db.select().from(bankConnections).where(eq(bankConnections.id, connectionId));
    expect(row?.status).toBe("active");
    expect(row?.stateHash).toBeNull();
    expect(row?.sessionRefEnc).not.toContain("session-1");
    expect(decryptSecret(row!.sessionRefEnc!)).toBe("session-1");

    const found = await db.select().from(bankAccounts).where(eq(bankAccounts.connectionId, connectionId));
    expect(found).toHaveLength(1);
    expect(found[0]?.ibanMasked).toBe("IT60 •••• 3456");
    expect(found[0]?.accountId).toBeNull();
  });

  it("state sconosciuto, gia usato o di un altro utente: rifiutato", async () => {
    const fake = fakeProvider();
    await startConnection(
      seed.householdId,
      seed.userId,
      { aspspName: "Mock ASPSP", country: "IT" },
      fake.provider,
    );
    const goodState = fake.state.lastStart!.state;

    await expect(
      completeConnection(seed.householdId, seed.userId, { code: "c", state: "inventato" }, fake.provider),
    ).rejects.toMatchObject({ code: "bankStateInvalid" });
    await expect(
      completeConnection(seed.householdId, "altro-utente", { code: "c", state: goodState }, fake.provider),
    ).rejects.toMatchObject({ code: "bankStateInvalid" });

    await completeConnection(seed.householdId, seed.userId, { code: "c", state: goodState }, fake.provider);
    await expect(
      completeConnection(seed.householdId, seed.userId, { code: "c", state: goodState }, fake.provider),
    ).rejects.toMatchObject({ code: "bankStateInvalid" });
  });

  it("una banca che autorizza senza condividere conti: errore chiaro, sessione revocata", async () => {
    const fake = fakeProvider();
    fake.state.noAccounts = true;
    await startConnection(
      seed.householdId,
      seed.userId,
      { aspspName: "Mock ASPSP", country: "IT" },
      fake.provider,
    );
    await expect(
      completeConnection(
        seed.householdId,
        seed.userId,
        { code: "c", state: fake.state.lastStart!.state },
        fake.provider,
      ),
    ).rejects.toMatchObject({ code: "bankNoAccounts" });
    expect(fake.state.revoked).toEqual(["session-1"]);
    const rows = await db
      .select()
      .from(bankConnections)
      .where(eq(bankConnections.householdId, seed.householdId));
    expect(rows.filter((row) => row.status === "active")).toHaveLength(0);
  });

  it("l'elenco non espone mai la sessione", async () => {
    await connect(seed);
    const list = await listConnections(seed.householdId);
    expect(JSON.stringify(list)).not.toContain("sessionRef");
    expect(JSON.stringify(list)).not.toContain("session-1");
    expect(list[0]?.consent).toBe("ok");
    expect(list[0]?.accounts).toHaveLength(1);
  });

  it("il rinnovo sposta i collegamenti sulla nuova connessione e chiude la vecchia", async () => {
    const { connectionId, fake } = await connect(seed);
    const [bankAccount] = await db
      .select()
      .from(bankAccounts)
      .where(eq(bankAccounts.connectionId, connectionId));
    await linkBankAccount(seed.householdId, bankAccount!.id, { accountId: seed.accountId });

    await startConnection(
      seed.householdId,
      seed.userId,
      { aspspName: "Mock ASPSP", country: "IT", replacesConnectionId: connectionId },
      fake.provider,
    );
    const renewed = await completeConnection(
      seed.householdId,
      seed.userId,
      { code: "code-2", state: fake.state.lastStart!.state },
      fake.provider,
    );

    const [old] = await db.select().from(bankConnections).where(eq(bankConnections.id, connectionId));
    expect(old?.status).toBe("revoked");
    expect(fake.state.revoked).toEqual(["session-1"]);
    const [moved] = await db
      .select()
      .from(bankAccounts)
      .where(eq(bankAccounts.connectionId, renewed.connectionId));
    expect(moved?.accountId).toBe(seed.accountId);
  });

  it("se la banca non conferma la revoca, la sessione cifrata resta per riprovare", async () => {
    const { connectionId, fake } = await connect(seed);
    fake.provider.revoke = async () => {
      throw new BankProviderError("upstream", "Enable Banking 503");
    };
    const result = await disconnectConnection(seed.householdId, connectionId, fake.provider);
    expect(result.revoked).toBe(false);
    const [row] = await db.select().from(bankConnections).where(eq(bankConnections.id, connectionId));
    expect(row?.status).toBe("revoked");
    expect(row?.sessionRefEnc).not.toBeNull();
  });

  it("scollegare revoca la sessione e la cancella", async () => {
    const { connectionId, fake } = await connect(seed);
    await disconnectConnection(seed.householdId, connectionId, fake.provider);
    const [row] = await db.select().from(bankConnections).where(eq(bankConnections.id, connectionId));
    expect(row?.status).toBe("revoked");
    expect(row?.sessionRefEnc).toBeNull();
    expect(fake.state.revoked).toEqual(["session-1"]);
  });
});

describe("collegamento dei conti", () => {
  it("rifiuta Pocket, valute diverse e conti gia collegati; crea un conto nuovo", async () => {
    const seed = await seedHousehold();
    const { connectionId } = await connect(seed);
    const [bankAccount] = await db
      .select()
      .from(bankAccounts)
      .where(eq(bankAccounts.connectionId, connectionId));

    // Il Principale si aggiorna dal conto: abbinarlo da solo creerebbe due fonti.
    await expect(
      linkBankAccount(seed.householdId, bankAccount!.id, { accountId: seed.defaultPocketId }),
    ).rejects.toMatchObject({ code: "bankLinkPocket" });

    const usd = await createAccount(seed.householdId, {
      name: "USD",
      type: "checking",
      category: "operational",
      currency: "USD",
      liquid: true,
      parentId: null,
      institutionId: null,
      ownerUserId: null,
      note: null,
    });
    await expect(
      linkBankAccount(seed.householdId, bankAccount!.id, { accountId: usd }),
    ).rejects.toMatchObject({ code: "bankLinkCurrency" });

    const created = await linkBankAccount(seed.householdId, bankAccount!.id, { create: true });
    expect(created.accountId).not.toBe(seed.accountId);

    // Un secondo conto bancario non puo finire sullo stesso conto.
    const second = await connect(await seedHousehold());
    const [other] = await db
      .select()
      .from(bankAccounts)
      .where(eq(bankAccounts.connectionId, second.connectionId));
    await expect(
      linkBankAccount(seed.householdId, other!.id, { accountId: seed.accountId }),
    ).rejects.toMatchObject({ code: "notFound" });
  });
});

describe("ricollegamento", () => {
  it("cambiare il conto collegato riparte dallo storico completo", async () => {
    const seed = await seedHousehold();
    const { connectionId, fake } = await connect(seed);
    const [bankAccount] = await db
      .select()
      .from(bankAccounts)
      .where(eq(bankAccounts.connectionId, connectionId));
    await linkBankAccount(seed.householdId, bankAccount!.id, { accountId: seed.accountId });
    fake.state.transactions = [tx("r1", "1.00", "DBIT")];
    await syncConnection(connectionId, { provider: fake.provider });

    await linkBankAccount(seed.householdId, bankAccount!.id, { create: true });
    const [after] = await db.select().from(bankAccounts).where(eq(bankAccounts.id, bankAccount!.id));
    expect(after?.lastTransactionDate).toBeNull();
    expect(after?.lastSyncedAt).toBeNull();
  });
});

describe("sincronizzazione", () => {
  it("importa i movimenti contabilizzati e il saldo, senza doppioni al secondo giro", async () => {
    const seed = await seedHousehold();
    const { connectionId, fake } = await connect(seed);
    const [bankAccount] = await db
      .select()
      .from(bankAccounts)
      .where(eq(bankAccounts.connectionId, connectionId));
    await linkBankAccount(seed.householdId, bankAccount!.id, { accountId: seed.accountId });

    fake.state.transactions = [
      tx("r1", "12.50", "DBIT"),
      tx("r2", "508.00", "CRDT"),
      { ...tx("r3", "1.00", "DBIT"), status: "PDNG" },
    ];
    const first = await syncConnection(connectionId, { provider: fake.provider });
    expect(first.outcome).toBe("ok");
    expect(first.accounts[0]).toMatchObject({ imported: 2, balanceSaved: true });

    await db.update(bankConnections).set({ syncStartedAt: null }).where(eq(bankConnections.id, connectionId));
    const second = await syncConnection(connectionId, { provider: fake.provider });
    expect(second.accounts[0]?.imported).toBe(0);

    const rows = await db
      .select({ amount: transactions.amount, ref: transactions.providerRef })
      .from(transactions)
      .where(eq(transactions.accountId, seed.accountId));
    expect(rows.map((row) => row.amount).sort((a, b) => a - b)).toEqual([-1250, 50800]);

    const [snapshot] = await db
      .select()
      .from(balanceSnapshots)
      .where(eq(balanceSnapshots.accountId, seed.defaultPocketId))
      .orderBy(desc(balanceSnapshots.createdAt));
    expect(snapshot?.amount).toBe(100000);
    expect(snapshot?.source).toBe("bank");
  });

  it("due aggiornamenti a pochi secondi non chiamano la banca due volte", async () => {
    const seed = await seedHousehold();
    const { connectionId, fake } = await connect(seed);
    const [bankAccount] = await db
      .select()
      .from(bankAccounts)
      .where(eq(bankAccounts.connectionId, connectionId));
    await linkBankAccount(seed.householdId, bankAccount!.id, { accountId: seed.accountId });
    const psu = { ipAddress: "10.0.0.1", userAgent: "test" };
    expect((await syncConnection(connectionId, { provider: fake.provider, psu })).outcome).toBe("ok");
    expect((await syncConnection(connectionId, { provider: fake.provider, psu })).outcome).toBe("skipped");
  });

  it("il job automatico salta le connessioni aggiornate da meno di sei ore", async () => {
    const seed = await seedHousehold();
    const { connectionId, fake } = await connect(seed);
    const mine = (reports: Awaited<ReturnType<typeof syncAllDue>>) =>
      reports.filter((report) => report.connectionId === connectionId);
    expect(mine(await syncAllDue(fake.provider))).toHaveLength(1);
    expect(mine(await syncAllDue(fake.provider))).toHaveLength(0);

    // Sette ore dopo (il Mac era in stop, il turno delle 18 e saltato) si riparte.
    await db
      .update(bankConnections)
      .set({ lastSyncAt: new Date(Date.now() - 7 * 3600_000), syncStartedAt: null })
      .where(eq(bankConnections.id, connectionId));
    expect(mine(await syncAllDue(fake.provider))).toHaveLength(1);
  });

  it("il saldo del Principale e quello della banca meno gli altri Pocket", async () => {
    const seed = await seedHousehold();
    await createAccount(
      seed.householdId,
      {
        name: "Vacanze",
        type: "pocket",
        category: "pocket",
        currency: "EUR",
        liquid: true,
        parentId: seed.accountId,
        institutionId: null,
        ownerUserId: null,
        note: null,
      },
      { amount: 30000, date: "2026-10-01", rateToBase: 1, userId: seed.userId },
    );
    const { connectionId, fake } = await connect(seed);
    const [bankAccount] = await db
      .select()
      .from(bankAccounts)
      .where(eq(bankAccounts.connectionId, connectionId));
    await linkBankAccount(seed.householdId, bankAccount!.id, { accountId: seed.accountId });

    fake.state.balance = "1000.00";
    await syncConnection(connectionId, { provider: fake.provider });
    const [snapshot] = await db
      .select()
      .from(balanceSnapshots)
      .where(
        and(eq(balanceSnapshots.accountId, seed.defaultPocketId), eq(balanceSnapshots.source, "bank")),
      );
    expect(snapshot?.amount).toBe(70000);
  });

  it("un Pocket della banca abbinato a un Pocket riceve saldo e movimenti", async () => {
    const seed = await seedHousehold();
    const pocketId = await createAccount(seed.householdId, {
      name: "Vacanze",
      type: "pocket",
      category: "pocket",
      currency: "EUR",
      liquid: true,
      parentId: seed.accountId,
      institutionId: null,
      ownerUserId: null,
      note: null,
    });
    const { connectionId, fake } = await connect(seed);
    const [bankAccount] = await db
      .select()
      .from(bankAccounts)
      .where(eq(bankAccounts.connectionId, connectionId));
    await linkBankAccount(seed.householdId, bankAccount!.id, { accountId: pocketId });

    fake.state.balance = "250.00";
    fake.state.transactions = [tx("p1", "50.00", "CRDT")];
    const report = await syncConnection(connectionId, { provider: fake.provider });
    expect(report.accounts[0]).toMatchObject({ imported: 1, balanceSaved: true });

    const [snapshot] = await db
      .select()
      .from(balanceSnapshots)
      .where(and(eq(balanceSnapshots.accountId, pocketId), eq(balanceSnapshots.source, "bank")));
    expect(snapshot?.amount).toBe(25000);
    const rows = await db.select().from(transactions).where(eq(transactions.accountId, pocketId));
    expect(rows).toHaveLength(1);
  });

  it("i Pocket collegati alla banca non si sottraggono dal saldo del conto (Revolut)", async () => {
    const seed = await seedHousehold();
    const pocketId = await createAccount(
      seed.householdId,
      {
        name: "Vacanze",
        type: "pocket",
        category: "pocket",
        currency: "EUR",
        liquid: true,
        parentId: seed.accountId,
        institutionId: null,
        ownerUserId: null,
        note: null,
      },
      { amount: 30000, date: "2026-10-01", rateToBase: 1, userId: seed.userId },
    );
    const fake = fakeProvider();
    // Due conti dalla banca: il conto (gia al netto dei Pocket) e il Pocket.
    const original = fake.provider.completeConsent;
    fake.provider.completeConsent = async (code) => {
      const session = await original(code);
      return {
        ...session,
        accounts: [
          ...session.accounts,
          { uid: "uid-pocket", iban: null, name: "Vacanze", currency: "EUR", identificationHash: "hash-pocket", cashAccountType: "SVGS" },
        ],
      };
    };
    const { connectionId } = await connect(seed, fake);
    const rows = await db.select().from(bankAccounts).where(eq(bankAccounts.connectionId, connectionId));
    await linkBankAccount(seed.householdId, rows.find((row) => row.providerAccountUid !== "uid-pocket")!.id, { accountId: seed.accountId });
    await linkBankAccount(seed.householdId, rows.find((row) => row.providerAccountUid === "uid-pocket")!.id, { accountId: pocketId });

    fake.state.balance = "100.00";
    await syncConnection(connectionId, { provider: fake.provider });
    const [main] = await db
      .select()
      .from(balanceSnapshots)
      .where(and(eq(balanceSnapshots.accountId, seed.defaultPocketId), eq(balanceSnapshots.source, "bank")));
    expect(main?.amount).toBe(10000);
  });

  it("su un conto senza Pocket in banca i Pocket sono virtuali: saldo calcolato dalle spese", async () => {
    const seed = await seedHousehold();
    // Pocket manuale con 300 € scritti a mano: e il saldo di partenza.
    const pocketId = await createAccount(
      seed.householdId,
      {
        name: "Auto",
        type: "pocket",
        category: "pocket",
        currency: "EUR",
        liquid: true,
        parentId: seed.accountId,
        institutionId: null,
        ownerUserId: null,
        note: null,
      },
      { amount: 30000, date: "2026-10-01", rateToBase: 1, userId: seed.userId },
    );
    const envelopeId = await ensureEnvelopeForAccount(seed.householdId, pocketId, "Auto", 2);

    const { connectionId, fake } = await connect(seed);
    const [bankAccount] = await db.select().from(bankAccounts).where(eq(bankAccounts.connectionId, connectionId));
    await linkBankAccount(seed.householdId, bankAccount!.id, { accountId: seed.accountId });

    // Spesa dal conto in banca, assegnata al Pocket Auto (come farebbe una regola).
    fake.state.balance = "1000.00";
    fake.state.transactions = [tx("q8", "50.00", "DBIT", "2026-10-10")];
    await syncConnection(connectionId, { provider: fake.provider });
    await db.update(transactions).set({ envelopeId }).where(eq(transactions.providerRef, "eb:q8"));

    await db.update(bankConnections).set({ syncStartedAt: null }).where(eq(bankConnections.id, connectionId));
    await syncConnection(connectionId, { provider: fake.provider });

    const latest = async (accountId: string) =>
      (
        await db
          .select()
          .from(balanceSnapshots)
          .where(eq(balanceSnapshots.accountId, accountId))
          .orderBy(desc(balanceSnapshots.date), desc(balanceSnapshots.createdAt))
      )[0]?.amount;
    // 300 di partenza - 50 di benzina = 250; il Principale e il resto.
    expect(await latest(pocketId)).toBe(25000);
    expect(await latest(seed.defaultPocketId)).toBe(100000 - 25000);
  });

  it("un saldo scritto a mano oggi su un Pocket virtuale non viene sovrascritto dal sync", async () => {
    const seed = await seedHousehold();
    const day = new Date().toISOString().slice(0, 10);
    const pocketId = await createAccount(
      seed.householdId,
      {
        name: "Casa",
        type: "pocket",
        category: "pocket",
        currency: "EUR",
        liquid: true,
        parentId: seed.accountId,
        institutionId: null,
        ownerUserId: null,
        note: null,
      },
      { amount: 12345, date: day, rateToBase: 1, userId: seed.userId },
    );
    const { connectionId, fake } = await connect(seed);
    const [bankAccount] = await db.select().from(bankAccounts).where(eq(bankAccounts.connectionId, connectionId));
    await linkBankAccount(seed.householdId, bankAccount!.id, { accountId: seed.accountId });
    await syncConnection(connectionId, { provider: fake.provider });

    const [row] = await db.select().from(balanceSnapshots).where(eq(balanceSnapshots.accountId, pocketId));
    expect(row?.source).toBe("manual");
    expect(row?.amount).toBe(12345);
  });

  it("limite della banca: niente crash, si riprova dopo", async () => {
    const seed = await seedHousehold();
    const { connectionId, fake } = await connect(seed);
    const [bankAccount] = await db
      .select()
      .from(bankAccounts)
      .where(eq(bankAccounts.connectionId, connectionId));
    await linkBankAccount(seed.householdId, bankAccount!.id, { accountId: seed.accountId });

    fake.state.fail = new BankProviderError("rate_limited", "Enable Banking 429", 6 * 3600);
    const report = await syncConnection(connectionId, { provider: fake.provider });
    expect(report.outcome).toBe("rate_limited");
    const [row] = await db.select().from(bankConnections).where(eq(bankConnections.id, connectionId));
    expect(row?.status).toBe("active");
    expect(row?.nextSyncAfter?.getTime()).toBeGreaterThan(Date.now());

    // Il job automatico rispetta l'attesa.
    fake.state.fail = null;
    await db.update(bankConnections).set({ syncStartedAt: null }).where(eq(bankConnections.id, connectionId));
    const skipped = await syncConnection(connectionId, { provider: fake.provider });
    expect(skipped.outcome).toBe("skipped");
  });

  it("consenso scaduto: la connessione passa a expired", async () => {
    const seed = await seedHousehold();
    const { connectionId, fake } = await connect(seed);
    const [bankAccount] = await db
      .select()
      .from(bankAccounts)
      .where(eq(bankAccounts.connectionId, connectionId));
    await linkBankAccount(seed.householdId, bankAccount!.id, { accountId: seed.accountId });

    fake.state.fail = new BankProviderError("consent_expired", "Enable Banking 401");
    const report = await syncConnection(connectionId, { provider: fake.provider });
    expect(report.outcome).toBe("expired");
    const [row] = await db.select().from(bankConnections).where(eq(bankConnections.id, connectionId));
    expect(row?.status).toBe("expired");
  });
});
