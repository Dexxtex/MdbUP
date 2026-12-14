import { expect, test } from "@playwright/test";
import { ApiMock } from "./support/api-mock";
import {
  BINDING,
  DRY_RUN,
  DRY_RUN_ID,
  TO_ADD_SAMPLE,
  TO_REMOVE_SAMPLE,
  mockAppShell,
  mockAuthenticatedSession,
} from "./support/fixtures";

const PREVIEW_ID = "12121212-1212-4121-8121-121212121211";

function previewPayload() {
  return {
    id: PREVIEW_ID,
    state: "READY",
    counts: {
      to_add: 3,
      to_remove: 2,
      unchanged: 35,
      unresolved: 0,
      unmapped_remote: 1,
      remote_duplicates: 0,
    },
    blocked: null,
    sample: {
      to_add: TO_ADD_SAMPLE,
      to_remove: TO_REMOVE_SAMPLE,
      unresolved: [],
      unmapped_remote: [],
    },
    lists: {
      to_add: TO_ADD_SAMPLE,
      to_remove: TO_REMOVE_SAMPLE,
      unchanged: [],
      truncated: { to_add: false, to_remove: false, unchanged: false },
    },
    snapshot_id: "88888888-8888-4888-8888-888888888881",
    snapshot_hash: "snapshot-hash-e2e",
    plan_hash: "plan-hash-e2e",
    order_enforced: true,
    generated_at: "2026-01-02T10:00:00Z",
    warnings: [],
  };
}

test("Anteprima & Sync: diff nel drawer, dry-run e log live", async ({ page }) => {
  const api = new ApiMock(page);
  mockAuthenticatedSession(api);
  api.json("GET", "/api/bindings", {
    items: [BINDING],
    total: 1,
    page: 1,
    page_size: 25,
    has_more: false,
  });
  api.json("POST", "/api/previews", { preview_id: PREVIEW_ID });
  api.json("GET", `/api/previews/${PREVIEW_ID}`, previewPayload());
  api.json("POST", `/api/bindings/${BINDING.id}/runs`, {
    run_id: DRY_RUN_ID,
    job_id: null,
    status: "PENDING",
  });
  api.json("GET", `/api/runs/${DRY_RUN_ID}`, DRY_RUN);
  api.json("GET", `/api/runs/${DRY_RUN_ID}/operations`, {
    items: [
      {
        id: "13131313-1313-4131-8131-131313131311",
        run_id: DRY_RUN_ID,
        action: "ADD",
        media_id: null,
        media: { title: "Dune: Parte due" },
        status: "SUCCEEDED",
        attempt: 1,
        error: null,
        error_code: null,
        remote_id: null,
        batch_id: null,
        http_status: null,
        updated_at: "2026-01-02T10:00:01Z",
      },
    ],
    total: 1,
    page: 1,
    page_size: 100,
    has_more: false,
  });
  mockAppShell(api);
  await api.install();

  await page.goto("/app/bindings");
  await page.getByTestId(`binding-preview-${BINDING.id}`).click();

  const drawer = page.getByTestId("diff-sync-drawer");
  await expect(drawer).toBeVisible();
  // Il piano viene chiesto con gli stessi parametri del binding.
  const previewCall = api.callsTo("POST", "/api/previews")[0];
  expect(previewCall.body).toMatchObject({
    collection_id: BINDING.collection_id,
    target_id: BINDING.target_id,
    mode: BINDING.mode,
    thresholds: { max_removal_pct: BINDING.max_removal_pct, max_removal_abs: BINDING.max_removal_abs },
  });

  await expect(drawer.getByTestId("diff-to-add")).toContainText("3");
  await expect(drawer.getByTestId("diff-to-remove")).toContainText("2");
  await expect(drawer.getByTestId("diff-unchanged")).toContainText("35");
  await expect(drawer.getByTestId("diff-list-to_add")).toContainText(TO_ADD_SAMPLE[0]);
  await expect(drawer.getByTestId("diff-list-to_remove")).toContainText(TO_REMOVE_SAMPLE[0]);

  await drawer.getByTestId("diff-start-dry-run").click();
  const runs = api.callsTo("POST", `/api/bindings/${BINDING.id}/runs`);
  expect(runs).toHaveLength(1);
  expect(runs[0].body).toMatchObject({ dry_run: true });

  const log = drawer.getByTestId("diff-run-log");
  await expect(log).toContainText("Dune: Parte due");
  await expect(log).toContainText("SUCCEEDED");
  // Il log resta nel drawer, che linka il dettaglio del run.
  await expect(drawer.getByRole("link", { name: "Apri il run" })).toBeVisible();
  expect(api.unmatched).toEqual([]);
});

test("la dashboard apre lo stesso pannello diff dalla card del binding", async ({ page }) => {
  const api = new ApiMock(page);
  mockAuthenticatedSession(api);
  api.json("GET", "/api/bindings", {
    items: [BINDING],
    total: 1,
    page: 1,
    page_size: 25,
    has_more: false,
  });
  api.json("POST", "/api/previews", { preview_id: PREVIEW_ID });
  api.json("GET", `/api/previews/${PREVIEW_ID}`, previewPayload());
  mockAppShell(api);
  await api.install();

  await page.goto("/app");
  const card = page.getByTestId(`dashboard-binding-${BINDING.id}`);
  await expect(card).toBeVisible();
  await expect(card).toContainText("attivo");
  await page.getByTestId(`dashboard-diff-${BINDING.id}`).click();
  await expect(page.getByTestId("diff-sync-drawer")).toBeVisible();
  await expect(page.getByTestId("diff-to-add")).toContainText("3");
});
