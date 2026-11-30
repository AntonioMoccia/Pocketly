# Deploy su Vercel

Alternativa a Docker per chi non vuole gestire un server. Il database sta su
Neon (o un altro Postgres gestito), l'API e il sito diventano due progetti
Vercel dallo stesso repository.

## Cosa cambia rispetto a Docker

| Docker | Vercel |
| --- | --- |
| L'API e un processo sempre acceso | L'API e una funzione (`apps/api/api/index.mjs` → `dist/serverless.js`) |
| I job li pianifica pg-boss dentro l'API | I job li lanciano i Cron Job di Vercel su `/api/v1/cron/:job` (`apps/api/vercel.json`) |
| Le migrazioni partono all'avvio del container | Le migrazioni partono nel build di produzione (`apps/api/scripts/vercel-build.mjs`) |
| Il fuso arriva da `TZ` | Il fuso arriva da `APP_TIMEZONE`: le funzioni girano in UTC |

Il codice e lo stesso: i job condividono `apps/api/src/jobs/tasks.ts`.

## Progetti

| Progetto | Root Directory | Framework |
| --- | --- | --- |
| API | `apps/api` | Other (la configurazione sta in `apps/api/vercel.json`) |
| Sito | `apps/web` | Next.js |

Entrambi installano le dipendenze dalla radice del monorepo (`cd ../.. && npm ci`).

## Variabili d'ambiente

API:

| Variabile | Valore |
| --- | --- |
| `DATABASE_URL` | Connessione del pooler |
| `DATABASE_URL_UNPOOLED` | Connessione diretta, per le migrazioni |
| `DATABASE_PREPARE` | `false` |
| `DATABASE_POOL_MAX` | `5` |
| `BETTER_AUTH_SECRET` | 32+ caratteri casuali |
| `BETTER_AUTH_URL` | URL pubblico del **sito** |
| `ENCRYPTION_KEY` | 32 byte in base64 (`openssl rand -base64 32`). Senza, i segreti cifrati non si recuperano: conservala |
| `CRON_SECRET` | Stringa casuale: Vercel la manda ai Cron Job, l'API la verifica |
| `DISABLE_JOBS` | `true` |
| `APP_TIMEZONE` | `Europe/Rome` |
| `SIGNUP` | `invite` |
| `ENABLE_BANKING_APP_ID`, `ENABLE_BANKING_PRIVATE_KEY` | Facoltative: la chiave PEM su una riga, con `\n` |

Sito:

| Variabile | Valore |
| --- | --- |
| `API_URL` | URL pubblico dell'API |
| `BETTER_AUTH_URL` | URL pubblico del sito |
| `APP_TIMEZONE` | `Europe/Rome` |

## Note

- I Cron Job girano solo sui deploy di produzione. Al primo avvio lancia a mano
  i tassi: `curl -H "Authorization: Bearer $CRON_SECRET" https://<api>/api/v1/cron/fx`.
- Le anteprime saltano le migrazioni, cosi non toccano il database di produzione.
- Cambiare dominio dopo il primo accesso invalida le passkey e il redirect
  registrato su Enable Banking: scegli il dominio definitivo prima di usarli.
