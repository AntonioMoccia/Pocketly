/**
 * Job pianificati chiamati da fuori: i Cron Job di Vercel.
 *
 * Su Vercel l'API e una funzione che vive solo per la durata di una
 * richiesta, quindi pg-boss non puo tenere un worker acceso. I Cron Job
 * chiamano questi endpoint con `Authorization: Bearer <CRON_SECRET>`.
 *
 * Senza CRON_SECRET (il caso del self-hosted con Docker) gli endpoint non
 * esistono: rispondono 404 come qualsiasi percorso sconosciuto.
 */
import { Controller, Get, Headers, NotFoundException, Param, UnauthorizedException } from "@nestjs/common";
import { timingSafeEqual } from "node:crypto";
import { isTaskName, runTask } from "@api/jobs/tasks";
import { Public } from "../common/guards";

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

@Controller("cron")
export class CronController {
  @Public()
  @Get(":job")
  async run(@Param("job") job: string, @Headers("authorization") authorization?: string) {
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret || !isTaskName(job)) throw new NotFoundException({ code: "notFound" });
    if (!authorization || !sameSecret(authorization, `Bearer ${secret}`)) {
      throw new UnauthorizedException({ code: "unauthenticated" });
    }
    const summary = await runTask(job);
    return { job, summary };
  }
}
