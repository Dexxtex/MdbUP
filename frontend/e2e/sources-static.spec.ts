import { expect, test } from "@playwright/test";
import type { Collection, SnapshotItem } from "../src/api/types";
import { ApiMock } from "./support/api-mock";
import {
  GENRES,
  PROVIDER_NETFLIX,
  SOURCE_COLLECTION_NETFLIX,
  mockAppShell,
  mockAuthenticatedSession,
} from "./support/fixtures";

const STATIC_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const MEDIA_MATRIX = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const MEDIA_RELOADED = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";

const STATIC_COLLECTION: Collection = {
  ...SOURCE_COLLECTION_NETFLIX,
  id: STATIC_ID,
  slug: "lista-statica-e2e",
  name: "Lista statica E2E",
  provider_id: null,
  provider_slug: null,
  provider_name: null,
  source_key: "static",
  source_label: "Collezione statica (curata a mano)",
  description: null,
  kind: "STATIC",
  origin: "CUSTOM",
  filters: { derivation: "STATIC_MANUAL" },
  offer_types: [],
  sort_mode: "CUSTOM",
  last_valid_snapshot_id: null,
  latest_snapshot: null,
  last_valid_snapshot: null,
};

function snapshotItem(mediaId: string, tmdbId: number, title: string, position: number): SnapshotItem {
  return {
    position,
    media_id: mediaId,
    media_type: "MOVIE",
    tmdb_id: tmdbId,
    imdb_id: tmdbId === 603 ? "tt0133093" : null,
    tvdb_id: null,
    poster_url: null,
    title,
    release_year: tmdbId === 603 ? 1999 : 2003,
    resolution_status: "RESOLVED",
    resolution_error: null,
    source_item_id: String(tmdbId),
    date_basis: "UNKNOWN",
    source_date_created: null,
    availability_status: "CURRENT",
    source_offer_types: [],
  } as SnapshotItem;
}

test("collezione statica: creazione, aggiunta da TMDb, riordino e rimozione", async ({ page }) => {
  const api = new ApiMock(page);
  mockAuthenticatedSession(api);
  api.json("GET", "/api/providers", { items: [PROVIDER_NETFLIX], total: 1 });
  api.json("GET", "/api/genres", GENRES);
  let items: SnapshotItem[] = [];
  const statics: Collection[] = [];
  const response = (extra: Partial<Record<string, unknown>> = {}) => ({
    collection_id: STATIC_ID,
    snapshot_id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd1",
    items_count: items.length,
    added: 0,
    skipped: 0,
    removed: 0,
    reordered: false,
    items,
    ...extra,
  });

  api.on("POST", "/api/collections", () => {
    statics.push(STATIC_COLLECTION);
    return { status: 201, body: STATIC_COLLECTION };
  });
  api.on("GET", "/api/collections", () => ({
    body: { items: statics, total: statics.length, page: 1, page_size: 25, has_more: false },
  }));
  api.json("GET", `/api/collections/${STATIC_ID}`, STATIC_COLLECTION);
  api.on("GET", `/api/collections/${STATIC_ID}/items`, () => ({ body: response() }));
  api.on("POST", `/api/collections/${STATIC_ID}/items`, (call) => {
    const body = call.body as {
      items: { tmdb_id?: number; title?: string }[];
    };
    let added = 0;
    let skipped = 0;
    for (const item of body.items) {
      const exists = items.some((row) => row.tmdb_id === item.tmdb_id);
      if (exists) {
        skipped += 1;
        continue;
      }
      added += 1;
      const mediaId = item.tmdb_id === 603 ? MEDIA_MATRIX : MEDIA_RELOADED;
      items = [
        ...items,
        snapshotItem(
          mediaId,
          item.tmdb_id ?? 0,
          item.title ?? "",
          items.length,
        ),
      ];
    }
    return { body: response({ added, skipped }) };
  });
  api.on("PUT", `/api/collections/${STATIC_ID}/items/order`, (call) => {
    const body = call.body as { media_ids: string[] };
    const byId = new Map(items.map((item) => [item.media_id ?? "", item]));
    items = body.media_ids
      .map((id, index) => {
        const item = byId.get(id);
        return item ? { ...item, position: index } : null;
      })
      .filter((item): item is SnapshotItem => item !== null);
    return { body: response({ reordered: true }) };
  });
  api.on("DELETE", `/api/collections/${STATIC_ID}/items`, (call) => {
    const body = call.body as { media_ids: string[] };
    const removed = new Set(body.media_ids);
    const before = items.length;
    items = items.filter((item) => !removed.has(item.media_id ?? ""));
    return { body: response({ removed: before - items.length }) };
  });

  api.on("GET", "/api/sources/tmdb/search", (call) => {
    const query = new URLSearchParams(call.search.replace(/^\?/, "")).get("q") ?? "";
    const results =
      query.toLowerCase().includes("matrix")
        ? [
            {
              source: "tmdb",
              tmdb_id: 603,
              title: "Matrix",
              year: 1999,
              overview: "Neo scopre la verità.",
              poster_url: null,
            },
            {
              source: "tmdb",
              tmdb_id: 604,
              title: "Matrix Reloaded",
              year: 2003,
              overview: "Il ritorno di Neo.",
              poster_url: null,
            },
          ]
        : [];
    return {
      body: {
        source: "tmdb",
        media_type: "MOVIE",
        query,
        page: 1,
        total: results.length,
        items: results,
      },
    };
  });
  mockAppShell(api);
  await api.install();

  // 1. Creazione: nessun provider, solo identità e tipo.
  await page.goto("/app/collections/new?source=static");
  await expect(page.getByTestId("collection-builder")).toBeVisible();
  await expect(page.getByTestId("builder-source-static")).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("#collection-provider")).toHaveCount(0);
  await page.locator("#collection-name").fill("Lista statica E2E");
  await page.locator("#collection-slug").fill("lista-statica-e2e");
  await page.getByTestId("collection-submit").click();

  // 2. Dopo la creazione si aprono gli elementi della collezione (vuota).
  await expect(page).toHaveURL(new RegExp(`/app/collections/${STATIC_ID}$`));
  await expect(page.getByText("Nessun titolo")).toBeVisible();

  // 3. Aggiungi titoli: la ricerca TMDb e l'aggiunta non fanno perdere il testo.
  await page.getByTestId("static-add-titles").click();
  await expect(page).toHaveURL(new RegExp(`/app/sources\\?collection=${STATIC_ID}`));
  const search = page.getByTestId("source-search-input");
  await search.fill("matrix");
  const addMatrix = page.getByTestId(`add-603-${STATIC_ID}`);
  await expect(addMatrix).toBeVisible();
  await addMatrix.click();
  await expect(page.getByText("Aggiunto a Lista statica E2E")).toBeVisible();
  // Lo stesso titolo ora è "già presente"; la ricerca resta dov'era.
  await expect(page.getByText(/Già in Lista statica E2E/)).toBeVisible();
  await expect(search).toHaveValue("matrix");
  await page.getByTestId(`add-604-${STATIC_ID}`).click();
  await expect(page.getByText(/Già in Lista statica E2E/)).toHaveCount(2);

  // 4. Tabella titoli: pillole ID, riordino e rimozione bulk.
  await page.goto(`/app/collections/${STATIC_ID}`);
  await expect(page.getByTestId("static-item-603")).toBeVisible();
  await expect(page.getByTestId("static-item-603")).toContainText("TMDb 603");
  await expect(page.getByTestId("static-item-603")).toContainText("IMDb tt0133093");

  await page.getByTestId(`static-down-${MEDIA_MATRIX}`).click();
  await expect
    .poll(() => api.callsTo("PUT", `/api/collections/${STATIC_ID}/items/order`).length)
    .toBe(1);
  const order = api.callsTo("PUT", `/api/collections/${STATIC_ID}/items/order`)[0]
    .body as { media_ids: string[] };
  expect(order.media_ids).toEqual([MEDIA_RELOADED, MEDIA_MATRIX]);
  // Il primo titolo in tabella ora è Matrix Reloaded.
  await expect(page.locator("tbody tr").first()).toContainText("Matrix Reloaded");

  await page.getByTestId(`static-check-${MEDIA_RELOADED}`).check();
  await expect(page.getByTestId("static-bulk-bar")).toContainText("1 selezionato");
  await page.getByTestId("static-remove-selected").click();
  const removal = api.callsTo("DELETE", `/api/collections/${STATIC_ID}/items`);
  expect(removal).toHaveLength(1);
  expect((removal[0].body as { media_ids: string[] }).media_ids).toEqual([MEDIA_RELOADED]);
  await expect(page.getByTestId("static-item-604")).toHaveCount(0);
  await expect(page.getByTestId("static-item-603")).toBeVisible();
});

test("JustWatch: risultati misti film/serie, aggiunta solo alla collezione compatibile", async ({
  page,
}) => {
  const api = new ApiMock(page);
  mockAuthenticatedSession(api);
  api.json("GET", "/api/collections", {
    items: [STATIC_COLLECTION],
    total: 1,
    page: 1,
    page_size: 25,
    has_more: false,
  });

  let items: SnapshotItem[] = [];
  const response = () => ({
    collection_id: STATIC_ID,
    snapshot_id: null,
    items_count: items.length,
    added: 0,
    skipped: 0,
    removed: 0,
    reordered: false,
    items,
  });
  api.on("GET", `/api/collections/${STATIC_ID}/items`, () => ({ body: response() }));
  api.on("POST", `/api/collections/${STATIC_ID}/items`, (call) => {
    const body = call.body as { items: { tmdb_id?: number; title?: string }[] };
    let added = 0;
    for (const item of body.items) {
      if (items.some((row) => row.tmdb_id === item.tmdb_id)) continue;
      added += 1;
      items = [...items, snapshotItem(MEDIA_MATRIX, item.tmdb_id ?? 0, item.title ?? "", items.length)];
    }
    return { body: { ...response(), added } };
  });
  api.on("GET", "/api/sources/justwatch/search", () => ({
    body: {
      source: "justwatch",
      media_type: "ANY",
      query: "matrix",
      page: 1,
      total: 2,
      items: [
        {
          source: "justwatch",
          media_type: "MOVIE",
          tmdb_id: 603,
          imdb_id: "tt0133093",
          tvdb_id: null,
          title: "Matrix",
          year: 1999,
          overview: null,
          poster_url: "https://images.justwatch.com/poster/355553699/s166/the-matrix.jpg",
        },
        {
          source: "justwatch",
          media_type: "SHOW",
          tmdb_id: 11393,
          imdb_id: null,
          tvdb_id: null,
          title: "Matrix (serie)",
          year: 1993,
          overview: null,
          poster_url: null,
        },
      ],
    },
  }));
  mockAppShell(api);
  await api.install();

  await page.goto("/app/sources");
  await page.getByRole("tab", { name: "JustWatch · Tutti" }).click();
  await page.getByTestId("source-search-input").fill("matrix");

  // Il film è aggiungibile alla collezione di film; la serie no (collezione Film).
  const addMovie = page.getByTestId(`add-603-${STATIC_ID}`);
  await expect(addMovie).toBeEnabled();
  const addShow = page.getByTestId(`add-11393-${STATIC_ID}`);
  await expect(addShow).toBeDisabled();
  await expect(page.getByTestId("source-result-11393")).toContainText("Serie");

  await addMovie.click();
  await expect(page.getByText("Aggiunto a Lista statica E2E")).toBeVisible();
  await expect(page.getByText(/Già in Lista statica E2E/)).toBeVisible();
  const calls = api.callsTo("POST", `/api/collections/${STATIC_ID}/items`);
  expect(calls).toHaveLength(1);
  expect(calls[0].body).toMatchObject({
    items: [{ media_type: "MOVIE", tmdb_id: 603, imdb_id: "tt0133093", title: "Matrix" }],
  });
});
