// Funzione Vercel dell'API: tutte le richieste arrivano qui (vedi vercel.json)
// e passano all'app Nest compilata da tsup in dist/serverless.js.
export { default } from "../dist/serverless.js";
