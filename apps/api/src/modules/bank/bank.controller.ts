/**
 * Collegamento bancario in sola lettura (fase 2). Avviare e chiudere un
 * consenso tocca l'accesso ai dati della banca: lo fa solo l'owner.
 * Collegare i conti e aggiornare spetta a chi puo scrivere.
 */
import { Body, Controller, Delete, Get, NotFoundException, Param, Post, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { getBankProvider, isBankEnabled } from "@api/bank";
import {
  completeConnection,
  disconnectConnection,
  getConnectionView,
  linkBankAccount,
  setupConnectionAccounts,
  listBankInstitutions,
  listConnections,
  requireProvider,
  startConnection,
} from "@api/data/bank";
import { syncConnection } from "@api/data/bank-sync";
import { CLIENT_IP_HEADER } from "../../auth/auth";
import { Ctx, OwnerOnly, Writable } from "../../common/guards";
import type { RequestContext } from "../../common/context";

const countrySchema = z.string().trim().length(2).toUpperCase();

const startSchema = z.object({
  aspspName: z.string().trim().min(1).max(200),
  country: countrySchema,
  replacesConnectionId: z.string().uuid().nullish(),
  language: z.enum(["it", "en"]).optional(),
  appRedirect: z.string().trim().max(300).nullish(),
});

const callbackSchema = z.object({
  code: z.string().trim().min(1).max(2000),
  // Partito dall'app, lo state porta anche il rimando (vedi appBankState).
  state: z.string().trim().min(1).max(600),
});

const linkSchema = z.union([
  z.object({ create: z.literal(true) }),
  z.object({ accountId: z.string().uuid().nullable() }),
]);

@Controller("bank")
export class BankController {
  /** Se il collegamento e configurato su questa istanza. */
  @Get("status")
  status() {
    return { enabled: isBankEnabled() };
  }

  @Writable()
  @Get("aspsps")
  aspsps(@Query("country") country?: string) {
    return listBankInstitutions(countrySchema.parse(country ?? "IT"));
  }

  @Get("connections")
  connections(@Ctx() ctx: RequestContext) {
    return listConnections(ctx.household.id);
  }

  @Get("connections/:id")
  async connection(@Ctx() ctx: RequestContext, @Param("id") id: string) {
    const view = await getConnectionView(ctx.household.id, id);
    if (!view) throw new NotFoundException({ code: "notFound" });
    return view;
  }

  @OwnerOnly()
  @Post("connections")
  start(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return startConnection(ctx.household.id, ctx.user.id, startSchema.parse(body));
  }

  @OwnerOnly()
  @Post("callback")
  callback(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return completeConnection(ctx.household.id, ctx.user.id, callbackSchema.parse(body));
  }

  /** Porta in Pocketly i conti della banca: conti principali e i loro Pocket. */
  @Writable()
  @Post("connections/:id/setup")
  setup(@Ctx() ctx: RequestContext, @Param("id") id: string) {
    return setupConnectionAccounts(ctx.household.id, id);
  }

  @Writable()
  @Post("accounts/:id/link")
  link(@Ctx() ctx: RequestContext, @Param("id") id: string, @Body() body: unknown) {
    return linkBankAccount(ctx.household.id, id, linkSchema.parse(body));
  }

  /** "Aggiorna ora": l'utente e presente, quindi si passano gli header PSU. */
  @Writable()
  @Post("connections/:id/sync")
  async sync(@Ctx() ctx: RequestContext, @Param("id") id: string, @Req() request: Request) {
    requireProvider();
    const report = await syncConnection(id, {
      householdId: ctx.household.id,
      psu: {
        ipAddress: String(request.headers[CLIENT_IP_HEADER] ?? request.ip ?? ""),
        userAgent: String(request.headers["user-agent"] ?? ""),
      },
    });
    return {
      outcome: report.outcome,
      imported: report.accounts.reduce((total, account) => total + account.imported, 0),
    };
  }

  @OwnerOnly()
  @Delete("connections/:id")
  disconnect(@Ctx() ctx: RequestContext, @Param("id") id: string) {
    return disconnectConnection(ctx.household.id, id, getBankProvider() ?? undefined);
  }
}
