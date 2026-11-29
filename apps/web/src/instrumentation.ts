/**
 * Eseguito una volta all'avvio del server Next.
 *
 * Su Vercel le funzioni girano in UTC: le pagine che calcolano "oggi" (giorno
 * di paga, saldi, movimenti) segnerebbero il giorno prima tra mezzanotte e
 * l'una italiana. In Docker il fuso arriva gia dalla variabile TZ.
 */
export function register() {
  if (process.env.VERCEL) {
    process.env.TZ = process.env.APP_TIMEZONE?.trim() || "Europe/Rome";
  }
}
