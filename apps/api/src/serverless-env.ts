/**
 * Impostazioni dell'ambiente serverless, importate per prime da serverless.ts.
 *
 * Stanno in un modulo a parte perche alcuni moduli dell'app leggono la
 * configurazione (env()) appena caricati: un'assegnazione nel corpo di
 * serverless.ts arriverebbe dopo, quando la configurazione e gia in cache.
 */
process.env.TZ = process.env.APP_TIMEZONE?.trim() || "Europe/Rome";
process.env.DISABLE_JOBS ??= "true";

export {};
