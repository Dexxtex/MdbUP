import { expect, test } from "@playwright/test";
import { ApiMock, errorEnvelope } from "./support/api-mock";
import {
  PROVIDER_NETFLIX,
  SOURCE_COLLECTION_NETFLIX,
  mockAppShell,
  mockAuthenticatedSession,
  mockSources,
} from "./support/fixtures";

/**
 * Il 409 della preview non è per forza una corsa in corso: senza uno snapshot
 * valido il server rifiuta con la stessa categoria. Il test segue il wizard
 * fino all'anteprima e verifica che il testo parli della causa, non di
 * "un'altra operazione in corso".
 */
test("l'anteprima senza snapshot valido spiega la causa invece di 'operazione in corso'", async ({
  page,
}) => {
  const api = new ApiMock(page);
  mockAuthenticatedSession(api);
  mockSources(api);
  api.json("GET", "/api/providers", { items: [PROVIDER_NETFLIX], total: 1 });
  api.json("GET", "/api/collections", {
    items: [SOURCE_COLLECTION_NETFLIX],
    total: 1,
    page: 1,
    page_size: 25,
    has_more: false,
  });
  // Stessa collezione, senza alcuno snapshot valido: il puntatore è vuoto e
  // l'ultimo snapshot (assente) non è valido.
  api.json("GET", `/api/collections/${SOURCE_COLLECTION_NETFLIX.id}`, SOURCE_COLLECTION_NETFLIX);
  api.json("GET", "/api/targets", {
    items: [],
    total: 0,
    page: 1,
    page_size: 25,
    has_more: false,
  });
  api.on("POST", "/api/previews", () => ({
    status: 409,
    body: errorEnvelope(
      "SNAPSHOT_INVALID",
      "CONFLICT",
      "Nessuno snapshot valido disponibile: acquisire la collezione prima della preview.",
    ),
  }));
  api.json("POST", `/api/collections/${SOURCE_COLLECTION_NETFLIX.id}/acquire`, {
    job_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1",
    collection_id: SOURCE_COLLECTION_NETFLIX.id,
    status: "QUEUED",
    snapshot_id: null,
  });
  mockAppShell(api);
  await api.install();

  await page.goto("/app/bindings/new");
  // Step 1 — Collezione: provider, fonte, collezione (il tipo media segue).
  await page.locator("#providerId").selectOption(PROVIDER_NETFLIX.id);
  await page.locator("#sourceId").selectOption(SOURCE_COLLECTION_NETFLIX.source_id);
  await page.locator("#collectionId").selectOption(SOURCE_COLLECTION_NETFLIX.id);
  const card = page.locator("main");
  await expect(card.getByText("Snapshot valido per anteprima e sync: non disponibile")).toBeVisible();
  await expect(card.getByText(/Senza uno snapshot valido l’anteprima non parte/)).toBeVisible();
  await page.getByRole("button", { name: "Avanti" }).click();

  // Step 2 — Lista e regole: nuova lista MDBList, il resto ha già i default validi.
  await page.locator('input[name="targetMode"][value="new"]').check();
  await page.locator("#newListName").fill("MUBI film");
  await page.getByRole("button", { name: "Avanti" }).click();

  // Step 3 — Anteprima e conferma.
  await page.getByRole("button", { name: "Calcola anteprima" }).click();

  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Nessuno snapshot valido");
  await expect(alert).toContainText("acquisiscila dalla sua pagina");
  await expect(alert).toContainText("SNAPSHOT_INVALID");
  await expect(alert).not.toContainText("Operazione già in corso");

  // Dalla stessa schermata si può chiedere l'acquisizione che sblocca la preview.
  await page.getByRole("button", { name: "Acquisisci snapshot ora" }).click();
  await expect(page.getByText(/Acquisizione avviata/)).toBeVisible();
  const acquire = api.callsTo(
    "POST",
    `/api/collections/${SOURCE_COLLECTION_NETFLIX.id}/acquire`,
  );
  expect(acquire).toHaveLength(1);
});
