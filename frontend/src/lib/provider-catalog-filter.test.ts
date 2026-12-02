import { describe, expect, it } from "vitest";

import type { ProviderCandidate } from "../api/types";
import {
  candidateCoversMedia,
  catalogMediaOptions,
  catalogSourceOptions,
  filterCatalogCandidates,
} from "./provider-catalog-filter";

function candidate(overrides: Partial<ProviderCandidate>): ProviderCandidate {
  return {
    key: "key",
    name: "Nome",
    suggested_slug: "nome",
    sources: [],
    source_key: "tmdb",
    tmdb_movie_id: null,
    tmdb_tv_id: null,
    justwatch_short_name: null,
    justwatch_technical_name: null,
    justwatch_monetization_types: [],
    tvdb_company_id: null,
    logo_url: null,
    country_code: null,
    available_in_country: null,
    content_scope: null,
    ...overrides,
  };
}

describe("catalogSourceOptions", () => {
  it("senza candidi non offre nessuna fonte", () => {
    expect(catalogSourceOptions([])).toEqual([]);
  });

  it("conta i candidi per fonte nell'ordine di arrivo", () => {
    const items = [
      candidate({ key: "a", source_key: "tmdb" }),
      candidate({ key: "b", source_key: "justwatch" }),
      candidate({ key: "c", source_key: "tmdb" }),
    ];
    expect(catalogSourceOptions(items)).toEqual([
      { source: "tmdb", count: 2 },
      { source: "justwatch", count: 1 },
    ]);
  });

  it("una fonte senza candidi non compare", () => {
    const items = [candidate({ key: "a", source_key: "justwatch" })];
    const options = catalogSourceOptions(items);
    expect(options.map((option) => option.source)).toEqual(["justwatch"]);
  });
});

describe("candidateCoversMedia", () => {
  it("uno scope dichiarato copre solo il suo contenuto", () => {
    const movieOnly = candidate({ key: "a", content_scope: "movie" });
    expect(candidateCoversMedia(movieOnly, "movie")).toBe(true);
    expect(candidateCoversMedia(movieOnly, "tv")).toBe(false);
  });

  it("both copre entrambi", () => {
    const both = candidate({ key: "a", content_scope: "both" });
    expect(candidateCoversMedia(both, "movie")).toBe(true);
    expect(candidateCoversMedia(both, "tv")).toBe(true);
  });

  it("unknown e assente restano visibili in entrambe: niente filtro cieco", () => {
    for (const scope of ["unknown", null] as const) {
      const unmeasured = candidate({ key: "a", content_scope: scope });
      expect(candidateCoversMedia(unmeasured, "movie")).toBe(true);
      expect(candidateCoversMedia(unmeasured, "tv")).toBe(true);
    }
  });
});

describe("catalogMediaOptions", () => {
  it("offre i contenuti che i candidi coprono, con i loro conteggi", () => {
    const items = [
      candidate({ key: "a", content_scope: "both" }),
      candidate({ key: "b", content_scope: "movie" }),
      candidate({ key: "c", content_scope: "unknown" }),
    ];
    expect(catalogMediaOptions(items)).toEqual([
      { kind: "movie", count: 3 },
      { kind: "tv", count: 2 },
    ]);
  });

  it("con soli candidi film offre solo Film", () => {
    const items = [candidate({ key: "a", content_scope: "movie" })];
    expect(catalogMediaOptions(items)).toEqual([{ kind: "movie", count: 1 }]);
  });

  it("senza candidi non offre contenuti", () => {
    expect(catalogMediaOptions([])).toEqual([]);
  });
});

describe("filterCatalogCandidates", () => {
  const items = [
    candidate({ key: "both", source_key: "tmdb", content_scope: "both" }),
    candidate({ key: "movie-only", source_key: "tmdb", content_scope: "movie" }),
    candidate({ key: "tv-only", source_key: "tmdb", content_scope: "tv" }),
    candidate({ key: "unmeasured", source_key: "justwatch", content_scope: "unknown" }),
    candidate({ key: "package", source_key: "justwatch", content_scope: "both" }),
  ];

  it("senza contenuto mostra tutti i candidi della fonte", () => {
    expect(filterCatalogCandidates(items, "tmdb", null).map((item) => item.key)).toEqual([
      "both",
      "movie-only",
      "tv-only",
    ]);
  });

  it("il contenuto Film tiene both, movie-only e i non misurati", () => {
    expect(filterCatalogCandidates(items, "tmdb", "movie").map((item) => item.key)).toEqual([
      "both",
      "movie-only",
    ]);
    expect(
      filterCatalogCandidates(items, "justwatch", "movie").map((item) => item.key),
    ).toEqual(["unmeasured", "package"]);
  });

  it("il contenuto Serie TV tiene both, tv-only e i non misurati", () => {
    expect(filterCatalogCandidates(items, "tmdb", "tv").map((item) => item.key)).toEqual([
      "both",
      "tv-only",
    ]);
    expect(filterCatalogCandidates(items, "justwatch", "tv").map((item) => item.key)).toEqual([
      "unmeasured",
      "package",
    ]);
  });

  it("una fonte sconosciuta non ha candidi", () => {
    expect(filterCatalogCandidates(items, "inesistente", null)).toEqual([]);
  });
});
