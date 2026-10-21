/**
 * Sicurezza dell'account per i client col token (l'app): stato del secondo
 * fattore, cambio password, attivazione e disattivazione della verifica in
 * due passaggi. La logica sta in `data/security.ts`; il sito usa gli stessi
 * endpoint di Better Auth direttamente.
 *
 * Gli errori tornano come 400 (`invalidCredentials`, `invalidTwoFactorCode`)
 * e non 401: per il client un 401 vuol dire sessione scaduta.
 */
import { Body, Controller, Get, HttpCode, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import {
  changePassword,
  disableTwoFactor,
  enableTwoFactor,
  securityStatus,
  verifyTwoFactor,
  type SecurityClient,
} from "@api/data/security";
import { CLIENT_IP_HEADER } from "../../auth/auth";
import { CurrentUser, SessionOnly } from "../../common/guards";
import type { SessionUser } from "../../common/context";

const passwordSchema = z.object({
  currentPassword: z.string().min(1),
  // La stessa regola del sito: almeno 10 caratteri.
  newPassword: z.string().min(10),
});
const confirmSchema = z.object({ password: z.string().min(1) });
const codeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/) });

function clientOf(request: Request): SecurityClient {
  const header = (name: string) => {
    const value = request.headers[name];
    return Array.isArray(value) ? value[0] : value;
  };
  return {
    authorization: header("authorization"),
    cookie: header("cookie"),
    ipAddress: String(header(CLIENT_IP_HEADER) ?? ""),
    userAgent: header("user-agent"),
  };
}

@Controller("me/security")
export class SecurityController {
  @SessionOnly()
  @Get()
  status(@CurrentUser() user: SessionUser) {
    return securityStatus(user.id);
  }

  @SessionOnly()
  @Post("password")
  @HttpCode(200)
  password(@Req() request: Request, @Body() body: unknown) {
    return changePassword(clientOf(request), passwordSchema.parse(body));
  }

  @SessionOnly()
  @Post("two-factor/enable")
  @HttpCode(200)
  enable(@Req() request: Request, @Body() body: unknown) {
    return enableTwoFactor(clientOf(request), confirmSchema.parse(body).password);
  }

  @SessionOnly()
  @Post("two-factor/verify")
  @HttpCode(200)
  verify(@Req() request: Request, @Body() body: unknown) {
    return verifyTwoFactor(clientOf(request), codeSchema.parse(body).code);
  }

  @SessionOnly()
  @Post("two-factor/disable")
  @HttpCode(200)
  disable(@Req() request: Request, @Body() body: unknown) {
    return disableTwoFactor(clientOf(request), confirmSchema.parse(body).password);
  }
}
