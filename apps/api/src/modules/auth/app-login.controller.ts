/**
 * Accesso dell'app passando dal sito (vedi `data/app-login.ts`).
 *
 * `authorize` lo chiama il sito, con la sessione dell'utente appena entrato,
 * quando preme "Consenti". `token` lo chiama l'app con il codice ricevuto e
 * il suo segreto: e pubblico, perche l'app non ha ancora una sessione.
 */
import { Body, Controller, HttpCode, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { authorizeApp, exchangeAppCode } from "@api/data/app-login";
import { CLIENT_IP_HEADER } from "../../auth/auth";
import { CurrentUser, Public, SessionOnly } from "../../common/guards";
import type { SessionUser } from "../../common/context";

const authorizeSchema = z.object({
  challenge: z.string().min(1).max(128),
  deviceName: z.string().max(200).default(""),
});

const tokenSchema = z.object({
  code: z.string().min(1).max(128),
  verifier: z.string().min(43).max(128),
});

@Controller("auth/app")
export class AppLoginController {
  @SessionOnly()
  @Post("authorize")
  @HttpCode(200)
  authorize(@CurrentUser() user: SessionUser, @Body() body: unknown) {
    return authorizeApp(user.id, authorizeSchema.parse(body));
  }

  @Public()
  @Post("token")
  @HttpCode(200)
  token(@Req() request: Request, @Body() body: unknown) {
    return exchangeAppCode(tokenSchema.parse(body), {
      userAgent: String(request.headers["user-agent"] ?? ""),
      ipAddress: String(request.headers[CLIENT_IP_HEADER] ?? ""),
    });
  }
}
