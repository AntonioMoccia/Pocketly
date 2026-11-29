/**
 * Build dell'API su Vercel.
 *
 * In produzione applica prima le migrazioni (con la connessione diretta,
 * DATABASE_URL_UNPOOLED), poi compila. Nelle anteprime le salta: non devono
 * toccare il database di produzione.
 */
import { execSync } from "node:child_process";

const run = (command) => execSync(command, { stdio: "inherit" });

if (process.env.VERCEL_ENV === "production") {
  run("node --experimental-strip-types src/db/migrate.mts");
} else {
  console.log(`Migrazioni saltate (VERCEL_ENV=${process.env.VERCEL_ENV ?? "n/d"}).`);
}
run("npm run build");
