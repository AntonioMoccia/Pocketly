/**
 * Dati di partenza per i test di integrazione: un household con un utente e
 * un conto principale (con il suo Pocket di default).
 */
import { and, eq } from "drizzle-orm";
import { db } from "@api/db";
import { accounts, householdMembers, households, users } from "@api/db/schema";
import { createAccount } from "@api/data/accounts";

export async function seedHousehold(label = crypto.randomUUID().slice(0, 8)) {
  const userId = `user-${label}`;
  await db.insert(users).values({ id: userId, name: "Test", email: `${label}@example.test` });
  const [household] = await db
    .insert(households)
    .values({ name: `Casa ${label}` })
    .returning({ id: households.id });
  await db.insert(householdMembers).values({ householdId: household!.id, userId, role: "owner" });

  const accountId = await createAccount(household!.id, {
    name: "BPER",
    type: "checking",
    category: "operational",
    currency: "EUR",
    liquid: true,
    parentId: null,
    institutionId: null,
    ownerUserId: null,
    note: null,
  });
  const [pocket] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.parentId, accountId), eq(accounts.isDefault, true)));

  return { householdId: household!.id, userId, accountId, defaultPocketId: pocket!.id };
}
