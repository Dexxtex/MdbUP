import { expect, test } from "@playwright/test";
import { ApiMock } from "./support/api-mock";
import { mockAppShell, mockAuthenticatedSession } from "./support/fixtures";

const CANDIDATES = {
  items: [
    {
      key: "tmdb:8",
      name: "Netflix",
      suggested_slug: "netflix",
      sources: ["tmdb"],
      source_key: "tmdb",
      tmdb_movie_id: "8",
      tmdb_tv_id: "213",
      justwatch_short_name: null,
      justwatch_technical_name: null,
      justwatch_monetization_types: ["FLATRATE"],
      tvdb_company_id: null,
      logo_url: null,
      justwatch_provider_id: null,
      content_scope: "both",
      observed_offer_types: [],
    },
    {
      key: "tmdb:337",
      name: "Disney+",
      suggested_slug: "disney-plus",
      sources: ["tmdb"],
      source_key: "tmdb",
      tmdb_movie_id: "337",
      tmdb_tv_id: null,
      justwatch_short_name: null,
      justwatch_technical_name: null,
      justwatch_monetization_types: ["FLATRATE"],
      tvdb_company_id: null,
      logo_url: null,
      justwatch_provider_id: null,
      content_scope: "movie",
      observed_offer_types: [],
    },
    {
      key: "justwatch:dnp",
      name: "Disney+ (pacchetto)",
      suggested_slug: "disney-plus-jw",
      sources: ["justwatch"],
      source_key: "justwatch",
      tmdb_movie_id: null,
      tmdb_tv_id: null,
      justwatch_short_name: "dnp",
      justwatch_technical_name: "disneyplus",
      justwatch_monetization_types: ["FLATRATE"],
      tvdb_company_id: null,
      logo_url: null,
      justwatch_provider_id: null,
      content_scope: "both",
      observed_offer_types: ["FLATRATE"],
    },
    {
      key: "justwatch:src",
      name: "Serie Channel (pacchetto)",
      suggested_slug: "serie-channel",
      sources: ["justwatch"],
      source_key: "justwatch",
      tmdb_movie_id: null,
      tmdb_tv_id: null,
      justwatch_short_name: "src",
      justwatch_technical_name: "seriechannel",
      justwatch_monetization_types: ["FLATRATE"],
      tvdb_company_id: null,
      logo_url: null,
      justwatch_provider_id: null,
      content_scope: "tv",
      observed_offer_types: ["FLATRATE", "ADS"],
    },
    {
      key: "justwatch:cst",
      name: "Cinema Store (pacchetto)",
      suggested_slug: "cinema-store",
      sources: ["justwatch"],
      source_key: "justwatch",
      tmdb_movie_id: null,
      tmdb_tv_id: null,
      justwatch_short_name: "cst",
      justwatch_technical_name: "cinemastore",
      justwatch_monetization_types: ["RENT", "BUY"],
      tvdb_company_id: null,
      logo_url: null,
      justwatch_provider_id: null,
      content_scope: "movie",
      observed_offer_types: ["RENT", "BUY"],
    },
  ],
  sources: [
    { source_key: "tmdb", status: "OK", message: "", count: 1 },
    { source_key: "justwatch", status: "OK", message: "", count: 1 },
    { source_key: "tvdb", status: "MANUAL_ONLY", message: "", count: 0 },
  ],
  total: 2,
};

test("la scelta dal catalogo è una cascata: fonte, contenuto, provider", async ({ page }) => {
  const api = new ApiMock(page);
  mockAuthenticatedSession(api);
  mockAppShell(api);
  api.on("GET", "/api/providers/catalog", () => ({ body: CANDIDATES }));
  api.on("GET", "/api/providers", () => ({ body: { items: [], total: 0 } }));
  api.on("GET", "/api/sources/tvdb/companies", () => ({
    body: {
      items: [
        { company_id: "2120", name: "Netflix", company_type: "Production", slug: "netflix", country: "us" },
        { company_id: "3543", name: "Netflix Studios", company_type: "Production", slug: "netflix-studios", country: "us" },
      ],
      total: 2,
    },
  }));
  api.on("GET", "/api/collections", () => ({ body: { items: [], total: 0 } }));
  await api.install();

  await page.goto("/app/providers");
  await page.getByRole("button", { name: "Aggiungi provider" }).click();

  // 1. fonte: solo le fonti con candidi a catalogo; TVDB non ha elenco streaming
  const card = page.getByTestId("provider-create-card");
  const tmdbChip = card.getByRole("button", { name: "TMDb", exact: true });
  const justwatchChip = card.getByRole("button", { name: "JustWatch", exact: true });
  await expect(tmdbChip).toBeVisible();
  await expect(justwatchChip).toBeVisible();
  await expect(tmdbChip).toHaveAttribute("aria-pressed", "true");
  await expect(card.getByRole("button", { name: "TVDB", exact: true })).toHaveCount(0);

  // 2. contenuto: esiste solo dove la fonte distingue i media
  const serieChip = card.getByRole("button", { name: "Serie TV", exact: true });
  const filmChip = card.getByRole("button", { name: "Film", exact: true });
  await expect(filmChip).toBeVisible();
  await expect(serieChip).toBeVisible();
  await expect(filmChip).toHaveAttribute("aria-pressed", "true");

  const picker = card.getByLabel("Provider", { exact: true });
  await expect(page.getByLabel("Provider disponibili")).toHaveCount(0); // niente select separata

  // i campi ID manuali non ci sono più: senza scelta dal catalogo non si crea nulla
  await expect(page.getByLabel("ID TMDb per i film")).toHaveCount(0);
  await expect(page.getByLabel("Codice breve")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Crea provider" })).toBeDisabled();
  await expect(page.getByText("Scegli prima un provider dal catalogo")).toBeVisible();

  await picker.click();
  const listbox = page.getByRole("listbox", { name: "Provider disponibili" });
  await expect(listbox).toBeVisible();
  await expect(listbox.getByRole("group", { name: "TMDb" })).toBeVisible();
  await expect(listbox.getByRole("group", { name: "JustWatch" })).toHaveCount(0);
  // dentro la fonte, la categoria (tipo di catalogo coperto)
  await expect(listbox.getByRole("group", { name: "Film e serie" })).toBeVisible();
  await expect(listbox.getByRole("group", { name: "Solo film" })).toBeVisible();
  await expect(listbox.getByRole("option")).toHaveCount(2);

  await picker.fill("disney");
  await expect(listbox.getByRole("option")).toHaveCount(1);
  // il candidato scelto arriva da TMDb: "Solo film" perché manca l'ID serie
  await listbox.getByRole("group", { name: "Solo film" }).getByRole("option").first().click();

  // la scelta compila l'identità del provider e si vede nel selettore
  await expect(page.getByLabel("Identificativo (slug)")).toHaveValue("disney-plus");
  await expect(page.getByRole("button", { name: "Crea provider" })).toBeEnabled();
  await expect(page.getByLabel("Nome del provider")).toHaveValue("Disney+");
  await expect(picker).toHaveValue("Disney+");
  // il campo era già focalizzato: il click deve riaprire il menu da solo
  await picker.click();
  await expect(listbox.getByRole("option")).toHaveCount(2);

  // cambio contenuto: Serie TV lascia solo i provider con ID serie
  await serieChip.click();
  await picker.fill("");
  await expect(listbox.getByRole("option")).toHaveCount(1);
  await expect(
    listbox.getByRole("group", { name: "Film e serie" }).getByRole("option"),
  ).toHaveText("Netflix");

  // cambio fonte: i chip restano selezionabili, il filtro è quello misurato
  await justwatchChip.click();
  await expect(filmChip).toBeEnabled();
  await expect(serieChip).toBeEnabled();
  // la scelta contenuto persiste dalla fonte TMDb: Serie TV è premuto
  await expect(serieChip).toHaveAttribute("aria-pressed", "true");
  await picker.click();
  await expect(listbox.getByRole("group", { name: "JustWatch" })).toBeVisible();
  await expect(listbox.getByRole("group", { name: "Pacchetti della fonte" })).toBeVisible();
  await expect(listbox.getByRole("option")).toHaveCount(2); // both + solo serie

  // Film: il package solo-serie sparisce, il filtro discrimina davvero
  await filmChip.click();
  await picker.click();
  await expect(listbox.getByRole("option")).toHaveCount(2); // both + solo film
  await expect(
    listbox.getByRole("option", { name: "Serie Channel (pacchetto)" }),
  ).toHaveCount(0);

  // Serie TV: entrambi i package; sceglie il solo-serie
  await serieChip.click();
  await picker.click();
  await listbox.getByRole("option", { name: "Serie Channel (pacchetto)" }).click();
  await expect(page.getByLabel("Identificativo (slug)")).toHaveValue("serie-channel");
  await expect(picker).toHaveValue("Serie Channel (pacchetto)");

  // 4. tipo di abbonamento: solo i package con quelle offerte osservate
  await filmChip.click();
  await picker.click();
  await expect(listbox.getByRole("option")).toHaveCount(2); // dnp + cst
  const rentChip = card.getByRole("button", { name: "Noleggio", exact: true });
  await rentChip.click();
  await picker.click();
  await expect(listbox.getByRole("option")).toHaveCount(1);
  await expect(listbox.getByRole("option")).toHaveText("Cinema Store (pacchetto)");
  await listbox.getByRole("option", { name: "Cinema Store (pacchetto)" }).click();
  await expect(page.getByLabel("Identificativo (slug)")).toHaveValue("cinema-store");

  // togliere il filtro (toggle): tornano tutti i film
  await rentChip.click();
  await picker.click();
  await expect(listbox.getByRole("option")).toHaveCount(2);

  // il catalogo è chiesto per il paese selezionato, non per IT fisso
  await page.getByLabel("Paese").click();
  await page.getByLabel("Paese").fill("germania");
  await page.getByRole("option", { name: "DE — Germania" }).click();
  await expect
    .poll(() =>
      api.calls
        .filter((call) => call.pathname === "/api/providers/catalog")
        .map((call) => call.search),
    )
    .toContain("?country=DE");
});

test("l'ID azienda TVDB si sceglie da un menù con ricerca", async ({ page }) => {
  const api = new ApiMock(page);
  mockAuthenticatedSession(api);
  mockAppShell(api);
  api.on("GET", "/api/providers/catalog", () => ({ body: CANDIDATES }));
  api.on("GET", "/api/providers", () => ({ body: { items: [], total: 0 } }));
  api.on("GET", "/api/collections", () => ({ body: { items: [], total: 0 } }));
  let search = "";
  api.on("GET", "/api/sources/tvdb/companies", (call) => {
    search = call.search;
    return {
      body: {
        items: [
          { company_id: "2120", name: "Netflix", company_type: "Production", slug: "netflix", country: "us" },
          { company_id: "3543", name: "Netflix Studios", company_type: "Production", slug: "netflix-studios", country: "us" },
        ],
        total: 2,
      },
    };
  });
  await api.install();

  await page.goto("/app/providers");
  await page.getByRole("button", { name: "Aggiungi provider" }).click();

  const field = page.getByLabel("ID azienda su TheTVDB");
  await expect(field).toHaveValue("");
  await field.click();
  await field.fill("netflix");

  // la ricerca è server-side: la query arriva all'endpoint TVDB
  await expect.poll(() => search).toBe("?q=netflix");
  const listbox = page.getByRole("listbox", { name: "Company TheTVDB" });
  await expect(listbox.getByRole("option")).toHaveCount(2);
  await listbox.getByRole("option", { name: /Netflix Studios/ }).click();

  await expect(field).toHaveValue("3543");
  await expect(page.getByText("Selezionato: Netflix Studios")).toBeVisible();
  await expect(listbox).toHaveCount(0);
});
