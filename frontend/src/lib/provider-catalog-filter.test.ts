import { describe, expect, it } from "vitest";

import type { ProviderCandidate } from "../api/types";
import {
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

describe("catalogMediaOptions", () => {
  it("dalla stessa fonte offre i contenuti che i candidi dichiarano", () => {
    const items = [
      candidate({ key: "a", tmdb_movie_id: "8", tmdb_tv_id: "9" }),
      candidate({ key: "b", tmdb_movie_id: "10" }),
      candidate({ key: "c" }),
    ];
    expect(catalogMediaOptions(items)).toEqual([
      { kind: "movie", count: 2 },
      { kind: "tv", count: 1 },
    ]);
  });

  it("con soli candidi serie offre solo Serie TV", () => {
    const items = [candidate({ key: "a", tmdb_tv_id: "9" })];
    expect(catalogMediaOptions(items)).toEqual([{ kind: "tv", count: 1 }]);
  });

  it("i package senza identificativi per media non offrono contenuti", () => {
    const items = [
      candidate({
        key: "a",
        source_key: "justwatch",
        justwatch_short_name: "nfx",
      }),
    ];
    expect(catalogMediaOptions(items)).toEqual([]);
  });
});

describe("filterCatalogCandidates", () => {
  const items = [
    candidate({ key: "movie-both", source_key: "tmdb", tmdb_movie_id: "8", tmdb_tv_id: "9" }),
    candidate({ key: "movie-only", source_key: "tmdb", tmdb_movie_id: "10" }),
    candidate({ key: "tv-only", source_key: "tmdb", tmdb_tv_id: "11" }),
    candidate({ key: "package", source_key: "justwatch", justwatch_short_name: "nfx" }),
  ];

  it("senza contenuto mostra tutti i candidi della fonte", () => {
    expect(filterCatalogCandidates(items, "tmdb", null).map((item) => item.key)).toEqual([
      "movie-both",
      "movie-only",
      "tv-only",
    ]);
  });

  it("il contenuto Film tiene anche i candidi con entrambi gli identificativi", () => {
    expect(filterCatalogCandidates(items, "tmdb", "movie").map((item) => item.key)).toEqual([
      "movie-both",
      "movie-only",
    ]);
  });

  it("il contenuto Serie TV tiene anche i candidi con entrambi gli identificativi", () => {
    expect(filterCatalogCandidates(items, "tmdb", "tv").map((item) => item.key)).toEqual([
      "movie-both",
      "tv-only",
    ]);
  });

  it("per una fonte senza contenuti il filtro media non cambia nulla", () => {
    expect(filterCatalogCandidates(items, "justwatch", "movie").map((item) => item.key)).toEqual([]);
    expect(filterCatalogCandidates(items, "justwatch", null).map((item) => item.key)).toEqual([
      "package",
    ]);
  });

  it("una fonte sconosciuta non ha candidi", () => {
    expect(filterCatalogCandidates(items, "inesistente", null)).toEqual([]);
  });
});
