/**
 * Avvio dell'API di Pocketly come server (Docker e sviluppo).
 *
 * La costruzione dell'app sta in app.factory.ts, condivisa con l'handler
 * serverless di Vercel (serverless.ts).
 */
import { createApp } from "./app.factory";

async function bootstrap() {
  const app = await createApp();
  const port = Number(process.env.API_PORT ?? 4000);
  const host = process.env.API_HOST ?? "127.0.0.1";
  await app.listen(port, host);
  console.log(`Pocketly API: in ascolto su http://${host}:${port}`);
}

void bootstrap();
