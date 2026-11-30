import { expect, test, type BrowserContext, type Page } from "@playwright/test";

/**
 * Il primo avvio e le cose che servono per usare l'app dal primo giorno:
 * chi lascia l'onboarding a meta ci torna, una spesa si scrive a mano, un
 * Pocket puo vivere "nell'app" e decidere dei suoi avanzi.
 */

const user = {
  name: "Antonio",
  email: `setup+${Date.now()}@example.test`,
  password: "una-password-lunga",
};

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({ locale: "it-IT", timezoneId: "Europe/Rome" });
  page = await context.newPage();
});

test.afterAll(async () => {
  await context.close();
});

test("chi lascia l'onboarding dopo il primo passo ci torna, ma le impostazioni restano aperte", async () => {
  await page.goto("/signup");
  await page.getByLabel("Come ti chiami").fill(user.name);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Crea account" }).click();
  await page.waitForURL("**/onboarding");

  await page.getByLabel("Nome della casa").fill("Casa di prova");
  await page.getByRole("button", { name: "Avanti" }).click();
  await expect(page.getByRole("heading", { name: "Conti e Pocket" })).toBeVisible();

  // Esce senza aggiungere conti: la Home lo rimanda al passo dei conti.
  await page.goto("/");
  await page.waitForURL("**/onboarding");
  await expect(page.getByRole("heading", { name: "Conti e Pocket" })).toBeVisible();

  // Da qui si puo partire anche importando: le impostazioni non rimandano.
  await page.goto("/settings?section=data");
  await expect(page).toHaveURL(/\/settings/);
});

test("finito l'onboarding, la Home mostra i primi passi invece di 'tutto a posto'", async () => {
  await page.goto("/onboarding");
  await page.getByLabel("Nome").first().fill("BPER");
  await page.getByLabel("Saldo di oggi").first().fill("1.000,00");
  await page.getByRole("button", { name: "Avanti" }).click();
  await page.getByText("Parto da zero").click();
  await page.getByRole("button", { name: /Inizia a usare/i }).click();
  await page.waitForURL(/\/$/);

  await expect(page.getByText("Tre passi per partire")).toBeVisible();
  await expect(page.getByText("Tutto a posto")).toHaveCount(0);
});

test("una spesa si scrive a mano", async () => {
  await page.goto("/transactions/new");
  await page.getByLabel("Importo").fill("46,80");
  await page.getByLabel("Descrizione").fill("Conad");
  await page.getByRole("button", { name: "Salva movimento" }).click();

  await page.waitForURL("**/transactions?created=1");
  await expect(page.getByText("Movimento salvato.")).toBeVisible();
  await expect(page.getByText("Conad").first()).toBeVisible();
});

test("un'entrata scritta a mano si ripartisce subito", async () => {
  await page.goto("/transactions/new?kind=income");
  await page.getByLabel("Importo").fill("1.542,00");
  await page.getByLabel("Descrizione").fill("Stipendio");
  await page.getByRole("button", { name: "Salva e ripartisci" }).click();
  await page.waitForURL(/\/payday\?transaction=/);
});

test("un Pocket nell'app nasce dal conto e sceglie cosa fare degli avanzi", async () => {
  await page.goto("/accounts");
  await page.getByRole("link", { name: /\+ Pocket/ }).first().click();
  await expect(page.getByText("Dove stanno i soldi?")).toBeVisible();

  await page.getByLabel("Nome").fill("Viaggi");
  await page.getByRole("button", { name: "Crea Pocket" }).click();
  await page.waitForURL(/\/envelopes\//);
  await expect(page.getByRole("heading", { name: "Viaggi" })).toBeVisible();

  await page.getByLabel("Avanzi a fine mese").selectOption("sweep");
  await page.getByLabel("In quale Pocket").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByText("Salvato.")).toBeVisible();
});

test("piu entrate si scelgono dai movimenti e si ripartiscono insieme", async () => {
  await page.goto("/transactions/new?kind=income");
  await page.getByLabel("Importo").fill("40,00");
  await page.getByLabel("Descrizione").fill("Vinted");
  await page.getByRole("button", { name: "Salva movimento" }).click();
  await page.waitForURL("**/transactions?created=1");

  await page.goto("/transactions?filter=toSplit");
  await page.getByRole("checkbox", { name: /Stipendio/ }).check();
  await page.getByRole("checkbox", { name: /Vinted/ }).check();
  await page.getByRole("link", { name: /Ripartisci 2 entrate/ }).click();

  await page.waitForURL(/\/payday\?transactions=/);
  await expect(page.getByText("Entrate da ripartire insieme")).toBeVisible();
  await expect(page.getByLabel("Importo dell'entrata")).toHaveValue(/1582/);
  await page.getByRole("button", { name: "Ripartisci entrata", exact: true }).click();
  await page.waitForURL(/\/payday\/[0-9a-f-]+/);

  // Le due entrate non tornano tra quelle da ripartire.
  await page.goto("/transactions?filter=toSplit");
  await expect(page.getByText("Nessuna entrata da ripartire")).toBeVisible();
});
