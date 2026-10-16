#!/usr/bin/env node
/**
 * Reimposta la password di un utente dal terminale, per chi non riesce piu
 * ad accedere e non ha un'altra sessione aperta.
 *
 *   npm run reset-password -w @pocketly/api -- utente@example.com
 *
 * La password si digita qui, nascosta: non passa da argomenti, cronologia
 * della shell o log. Usa lo stesso hash di Better Auth e chiude le sessioni
 * aperte dell'utente.
 */
import { createInterface } from "node:readline";
import postgres from "postgres";
import { hashPassword } from "better-auth/crypto";

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error("Uso: reset-password <email>");
  process.exit(1);
}
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL non impostata.");
  process.exit(1);
}

/** Legge una riga dal terminale senza mostrarla. */
function askHidden(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (text) => {
      if (text.includes(question)) rl.output.write(text);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  const [user] = await sql`select id from users where lower(email) = ${email}`;
  if (!user) {
    console.error(`Nessun utente con email ${email}.`);
    process.exitCode = 1;
  } else {
    const password = await askHidden("Nuova password (min. 10 caratteri): ");
    const again = await askHidden("Ripetila: ");
    if (password.length < 10) {
      console.error("Password troppo corta: servono almeno 10 caratteri.");
      process.exitCode = 1;
    } else if (again !== password) {
      console.error("Le due password non coincidono.");
      process.exitCode = 1;
    } else {
      const hash = await hashPassword(password);
      const updated = await sql`
        update auth_accounts set password = ${hash}, updated_at = now()
        where user_id = ${user.id} and provider_id = 'credential'
        returning id`;
      if (updated.length === 0) {
        console.error("L'utente non ha un accesso con email e password.");
        process.exitCode = 1;
      } else {
        // Le sessioni aperte con la vecchia password si chiudono.
        const closed = await sql`delete from sessions where user_id = ${user.id} returning id`;
        console.log(`Password aggiornata. Sessioni chiuse: ${closed.length}.`);
      }
    }
  }
} finally {
  await sql.end({ timeout: 5 });
}
