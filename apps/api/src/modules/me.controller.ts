/**
 * Chi sta usando l'app: l'utente della sessione e, se ne ha uno, il suo
 * household con il ruolo. Il frontend lo chiede a ogni pagina per sapere se
 * mandare al login, all'onboarding o avanti.
 */
import { Controller, Get } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { db } from "@api/db";
import { accounts } from "@api/db/schema";
import { CurrentUser, SessionOnly } from "../common/guards";
import { loadContext, type SessionUser } from "../common/context";

@Controller("me")
export class MeController {
  @SessionOnly()
  @Get()
  async me(@CurrentUser() user: SessionUser) {
    const context = await loadContext(user.id);
    // Un household senza conti non ha finito l'onboarding: chi lo lascia a
    // meta dopo il primo passo deve tornarci, non trovare un'app vuota.
    let needsSetup = false;
    if (context.household) {
      const [account] = await db
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.householdId, context.household.id), eq(accounts.archived, false)))
        .limit(1);
      needsSetup = !account;
    }
    return { ...context, needsSetup };
  }
}
