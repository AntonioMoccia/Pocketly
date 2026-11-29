/**
 * L'API come funzione Vercel.
 *
 * Vercel non tiene un processo acceso: ogni istanza costruisce l'app Nest una
 * volta, alla prima richiesta, e la riusa finche resta calda. Per questo:
 *  - i job pianificati non partono qui (DISABLE_JOBS=true): li lanciano i
 *    Cron Job chiamando /api/v1/cron/:job (vedi vercel.json);
 *  - il fuso orario si imposta da APP_TIMEZONE, perche le funzioni girano in
 *    UTC e "oggi" deve essere il giorno italiano, non quello di Greenwich.
 */
// Per primo: imposta fuso e DISABLE_JOBS prima che l'app legga la configurazione.
import "./serverless-env";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createApp } from "./app.factory";

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

let server: Promise<Handler> | null = null;

async function build(): Promise<Handler> {
  const app = await createApp({ shutdownHooks: false });
  await app.init();
  return app.getHttpAdapter().getInstance() as Handler;
}

export default async function handler(request: IncomingMessage, response: ServerResponse) {
  // Se la costruzione fallisce (configurazione mancante), la richiesta
  // successiva riprova invece di restare bloccata su un errore in cache.
  server ??= build().catch((error) => {
    server = null;
    throw error;
  });
  const app = await server;
  app(request, response);
}
