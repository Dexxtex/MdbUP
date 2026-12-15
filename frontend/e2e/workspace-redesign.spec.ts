import { expect, test } from "@playwright/test";
import { ApiMock } from "./support/api-mock";
import type { Binding, Collection, Preview } from "../src/api/types";
import {
  BINDING,
  DRY_RUN,
  DRY_RUN_ID,
  GENRES,
  JUSTWATCH_ITEM,
  JUSTWATCH_SNAPSHOT,
  JUSTWATCH_SNAPSHOT_ID,
  PROVIDER_APPLE_TV,
  SETTINGS,
  SOURCE_COLLECTION_NETFLIX,
  justwatchCollection,
  mockAppShell,
  mockAuthenticatedSession,
  mockSources,
} from "./support/fixtures";

const COLLECTION_ID = "abababab-abab-4bab-8bab-abababababa1";
const BINDING_ID = "abababab-abab-4bab-8bab-abababababa2";
const PREVIEW_ID = "abababab-abab-4bab-8bab-abababababa3";

test("Regole & Filtri: soglie globali, fonte predefinita e filtri delle collezioni", async ({
  page,
}) => {
  const updatedSettings = {
    ...SETTINGS,
    items: SETTINGS.items.map((item) =>
      item.key === "default_source" ? { ...item, value: "tmdb" } : item,
    ),
  };
  const api = new ApiMock(page);
  mockAuthenticatedSession(api);
  api.json("GET", "/api/collections", {
    items: [SOURCE_COLLECTION_NETFLIX],
    total: 1,
    page: 1,
    page_size: 25,
    has_more: false,
  });
  api.json("PATCH", "/api/settings", updatedSettings);
  mockAppShell(api);
  await api.install();

  await page.goto("/app/rules");
  await expect(page.getByRole("heading", { name: "Regole & Filtri" })).toBeVisible();
  await expect(page.getByTestId("rules-threshold-absolute")).toContainText("50");
  await expect(page.getByTestId("rules-threshold-percent")).toContainText("10%");
  await expect(page.getByTestId("rules-default-source")).toContainText("JustWatch");

  // I filtri della collezione sono riassunti con i valori reali del payload.
  await expect(page.getByText("Netflix film azione").first()).toBeVisible();
  await expect(page.getByText("1 genere TMDb").first()).toBeVisible();

  await page.getByTestId("rules-default-tmdb").click();
  await expect(
    page.getByTestId("toast").filter({ hasText: "Fonte predefinita: TMDb" }),
  ).toBeVisible();
  // La risposta aggiornata del PATCH deve riflettersi nel KPI.
  await expect(page.getByTestId("rules-default-source")).toContainText("TMDb");
  await page.getByTestId("rules-catalog-schedule").click();
  await expect(
    page.getByTestId("toast").filter({ hasText: "Pianificazione catalogo disattivata" }),
  ).toBeVisible();
  const patches = api.callsTo("PATCH", "/api/settings");
  expect(patches).toHaveLength(2);
  expect(patches[0].body).toEqual({ items: { default_source: "tmdb" } });
  expect(patches[1].body).toEqual({ items: { catalog_schedule_enabled: false } });
  expect(api.unmatched).toEqual([]);
});

function workspaceScenario(): {
  collection: Collection;
  binding: Binding;
  preview: Preview;
} {
  const collection = justwatchCollection({
    id: COLLECTION_ID,
    last_valid_snapshot_id: JUSTWATCH_SNAPSHOT_ID,
    latest_snapshot: JUSTWATCH_SNAPSHOT,
    last_valid_snapshot: JUSTWATCH_SNAPSHOT,
  });
  const binding: Binding = {
    ...BINDING,
    id: BINDING_ID,
    collection_id: COLLECTION_ID,
    collection,
  };
  const preview: Preview = {
    id: PREVIEW_ID,
    state: "READY",
    counts: {
      to_add: 3,
      to_remove: 2,
      unchanged: 35,
      unresolved: 0,
      unmapped_remote: 0,
      remote_duplicates: 0,
    },
    blocked: null,
    sample: {},
    lists: {
      to_add: ["MOVIE:tmdb:693134", "MOVIE:tmdb:693135", "MOVIE:tmdb:693136"],
      to_remove: ["MOVIE:tmdb:999", "MOVIE:tmdb:998"],
      unchanged: Array.from({ length: 35 }, (_, index) => `MOVIE:tmdb:${1000 + index}`),
      truncated: { to_add: false, to_remove: false, unchanged: false },
    },
    snapshot_id: JUSTWATCH_SNAPSHOT_ID,
    snapshot_hash: "snapshot-hash-workspace",
    plan_hash: "plan-hash-workspace",
    order_enforced: true,
    generated_at: "2026-01-04T10:00:00Z",
    warnings: [],
  };
  return { collection, binding, preview };
}

function installWorkspaceRoutes(
  api: ApiMock,
  collection: Collection,
  binding: Binding,
  preview: Preview,
): void {
  mockAuthenticatedSession(api);
  mockSources(api);
  api.json("GET", "/api/providers", { items: [PROVIDER_APPLE_TV], total: 1 });
  api.json("GET", "/api/genres", GENRES);
  api.json("GET", "/api/collections", {
    items: [collection],
    total: 1,
    page: 1,
    page_size: 25,
    has_more: false,
  });
  api.json("GET", `/api/collections/${COLLECTION_ID}`, collection);
  api.json("GET", "/api/bindings", {
    items: [binding],
    total: 1,
    page: 1,
    page_size: 25,
    has_more: false,
  });
  api.json("POST", "/api/previews", { preview_id: PREVIEW_ID });
  api.json("GET", `/api/previews/${PREVIEW_ID}`, preview);
  api.json("GET", `/api/snapshots/${JUSTWATCH_SNAPSHOT_ID}/items`, {
    items: [JUSTWATCH_ITEM],
    total: 1,
    page: 1,
    page_size: 200,
  });
  api.json("POST", `/api/bindings/${BINDING_ID}/runs`, {
    run_id: DRY_RUN_ID,
    job_id: null,
    status: "PENDING",
  });
  api.json("GET", `/api/runs/${DRY_RUN_ID}`, DRY_RUN);
  api.json("GET", `/api/runs/${DRY_RUN_ID}/operations`, {
    items: [],
    total: 0,
    page: 1,
    page_size: 100,
    has_more: false,
  });
  mockAppShell(api);
}

test("workspace collezione: target MDBList, valutazione live e anteprima dry-run", async ({ page }) => {
  const { collection, binding, preview } = workspaceScenario();
  const api = new ApiMock(page);
  installWorkspaceRoutes(api, collection, binding, preview);
  await api.install();

  await page.goto(`/app/collections/${COLLECTION_ID}/edit`);
  await expect(page.getByTestId("collection-builder")).toBeVisible();

  // La valutazione live parte da sola in modifica: piano calcolato sul target.
  await expect(page.getByTestId("live-eval-count")).toContainText("38");
  await expect(page.getByText("Target Binding MDBList")).toBeVisible();
  await expect(page.getByText("Azione combinata")).toBeVisible();
  await expect(page.getByText("Modifiche locali in sospeso")).toBeVisible();
  await expect(page.getByTestId("workspace-diff-to-add")).toContainText("3");
  await expect(page.getByTestId("workspace-diff-to-remove")).toContainText("2");
  await expect(page.getByTestId("workspace-apply-sync")).toBeEnabled();

  // Modifiche non salvate: il diff salvato non viene spacciato per live e le CTA si bloccano.
  const nameInput = page.locator("#collection-name");
  await nameInput.fill(`${collection.name} modificato`);
  await expect(page.getByText("DA SALVARE").first()).toBeVisible();
  await expect(page.getByTestId("workspace-apply-sync")).toBeDisabled();
  await nameInput.fill(collection.name);
  await expect(page.getByTestId("workspace-apply-sync")).toBeEnabled();

  const previews = api.callsTo("POST", "/api/previews");
  expect(previews).toHaveLength(1);
  expect(previews[0].body).toMatchObject({
    collection_id: COLLECTION_ID,
    target_id: binding.target_id,
    mode: binding.mode,
  });

  // Il pannello risultati arricchisce le chiavi del piano con titolo/ID dello snapshot.
  await page.getByTestId("live-preview-results").click();
  const drawer = page.getByTestId("live-results-drawer");
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText("3 aggiunte");
  await expect(drawer).toContainText("2 rimozioni");
  await expect(drawer).toContainText("Dune: Parte due");
  await expect(drawer).toContainText("TMDb 693134");
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);

  // Dry-run completo: avvia il run del binding e apre il dettaglio.
  await page.getByTestId("workspace-full-dry-run").click();
  await expect(page).toHaveURL(new RegExp(`/app/runs/${DRY_RUN_ID}$`));
  await expect(page.getByTestId("run-diff")).toBeVisible();
  const runs = api.callsTo("POST", `/api/bindings/${BINDING_ID}/runs`);
  expect(runs).toHaveLength(1);
  expect(runs[0].body).toMatchObject({ dry_run: true });

  // Anche il CTA di sync reale invia dry_run:false dopo la conferma.
  await page.goto(`/app/collections/${COLLECTION_ID}/edit`);
  await expect(page.getByTestId("collection-builder")).toBeVisible();
  const apply = page.getByTestId("workspace-apply-sync");
  await expect(apply).toBeEnabled();
  page.once("dialog", (dialog) => dialog.accept());
  await apply.click();
  await expect(page).toHaveURL(new RegExp(`/app/runs/${DRY_RUN_ID}$`));
  const runsAfterApply = api.callsTo("POST", `/api/bindings/${BINDING_ID}/runs`);
  expect(runsAfterApply).toHaveLength(2);
  expect(runsAfterApply[1].body).toMatchObject({ dry_run: false });
  expect(api.unmatched).toEqual([]);
});

test("workspace collezione: un'anteprima fallita non viene mostrata come lista allineata", async ({
  page,
}) => {
  const { collection, binding, preview } = workspaceScenario();
  const failed: Preview = {
    ...preview,
    state: "FAILED",
    counts: {
      to_add: 0,
      to_remove: 0,
      unchanged: 0,
      unresolved: 0,
      unmapped_remote: 0,
      remote_duplicates: 0,
    },
    lists: {},
  };
  const api = new ApiMock(page);
  installWorkspaceRoutes(api, collection, binding, failed);
  await api.install();

  await page.goto(`/app/collections/${COLLECTION_ID}/edit`);
  await expect(page.getByTestId("collection-builder")).toBeVisible();
  await expect(page.getByTestId("live-eval-count")).toContainText("—");
  await expect(
    page.getByText("Anteprima fallita: la fonte remota non ha risposto correttamente.").first(),
  ).toBeVisible();
  await expect(page.getByTestId("workspace-apply-sync")).toBeDisabled();
  await expect(page.getByText("Sincronizzato")).toHaveCount(0);
  await expect(page.getByText("Nessun cambiamento: la lista è allineata alla regola.")).toHaveCount(0);
  expect(api.unmatched).toEqual([]);
});
