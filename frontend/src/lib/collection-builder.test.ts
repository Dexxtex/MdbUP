import { describe, expect, it } from "vitest";
import {
  buildCollectionPayload,
  builderInputFromForm,
  builderProvenanceLabel,
  formStateFromCollection,
  hasTmdbMapping,
  providerCoveredMedia,
  resolveDefaultSource,
  type CollectionBuilderInput,
} from "./collection-builder";
import type { Collection, Provider } from "../api/types";

function input(overrides: Partial<CollectionBuilderInput> = {}): CollectionBuilderInput {
  return {
    sourceKey: "tmdb",
    providerId: "provider-1",
    mediaType: "MOVIE",
    kind: "CATALOG",
    name: "Netflix IT — Film",
    slug: "netflix-it-movie",
    description: "Catalogo",
    offerType: "FLATRATE",
    genreIds: [28, 12],
    genres: [],
    sourceCollectionId: "",
    sourceCollectionIds: [],
    sharedSnapshotId: "",
    excludeGenreIds: [],
    minVoteAverage: "",
    minVoteCount: "",
    yearFrom: "",
    yearTo: "",
    originalLanguage: "",
    localSortBy: "vote_average.desc",
    windowDays: "14",
    isActive: true,
    ...overrides,
  };
}

function collection(overrides: Partial<Collection> = {}): Collection {
  return {
    id: "col-1",
    slug: "netflix-it-movie",
    name: "Netflix IT — Film",
    provider_id: "provider-1",
    provider_slug: "netflix",
    provider_name: "Netflix",
    source_id: "source-1",
    source_key: "tmdb",
    country_code: "IT",
    media_type: "MOVIE",
    kind: "CATALOG",
    origin: "AGGREGATOR",
    date_basis: "UNKNOWN",
    description: null,
    filters: {},
    quality_flags: {},
    provider_names: ["Netflix"],
    is_local_filter: false,
    is_multi_provider: false,
    offer_types: ["FLATRATE"],
    sort_mode: "popularity.desc",
    is_active: true,
    ...overrides,
  };
}

describe("fonte predefinita del builder", () => {
  it("usa JustWatch come fallback e rispetta TMDb", () => {
    expect(resolveDefaultSource(undefined)).toBe("justwatch");
    expect(resolveDefaultSource("unknown")).toBe("justwatch");
    expect(resolveDefaultSource("tmdb")).toBe("tmdb");
  });
});

describe("formStateFromCollection", () => {
  it("mappa i filtri persistiti nello stato del form", () => {
    const state = formStateFromCollection(
      collection({
        kind: "CUSTOM_FILTER",
        offer_types: ["RENT"],
        filters: {
          with_genres: "28,12,",
          exclude_genres: "27",
          min_vote_average: 7.5,
          min_vote_count: 100,
          year_from: 2000,
          year_to: 2025,
          original_language: "it",
          sort_by: "vote_count.desc",
          window_days: 30,
          source_collection_ids: ["a", "b"],
          combine_mode: "INTERSECTION",
          genres: ["act"],
        },
      }),
    );
    expect(state.sourceKey).toBe("tmdb");
    expect(state.monetization).toBe("RENT");
    expect(state.genreIds).toEqual([28, 12]);
    expect(state.excludeGenreIds).toEqual([27]);
    expect(state.sourceCollectionIds).toEqual(["a", "b"]);
    expect(state.jwGenres).toEqual(["act"]);
    expect(state.combineMode).toBe("INTERSECTION");
    expect(state.minVoteAverage).toBe("7.5");
    expect(state.localSortBy).toBe("vote_count.desc");
    expect(state.windowDays).toBe("30");
    expect(state.slug).toBe("netflix-it-movie");
  });

  it("in modifica invia null/[] espliciti per svuotare i filtri", () => {
    const tmdb = buildCollectionPayload(
      input({
        sourceKey: "tmdb",
        kind: "CUSTOM_FILTER",
        isEdit: true,
        name: "Regola",
        description: "",
        minVoteAverage: "",
        minVoteCount: "",
        yearFrom: "",
        yearTo: "",
        originalLanguage: "",
      }),
    );
    expect(tmdb.description).toBeNull();
    expect(tmdb.min_vote_average).toBeNull();
    expect(tmdb.min_vote_count).toBeNull();
    expect(tmdb.year_from).toBeNull();
    expect(tmdb.year_to).toBeNull();
    expect(tmdb.original_language).toBeNull();
    const catalog = buildCollectionPayload(
      input({ sourceKey: "tmdb", kind: "CATALOG", isEdit: true, sharedSnapshotId: "" }),
    );
    expect(catalog.shared_snapshot_collection_id).toBeNull();
    const justwatch = buildCollectionPayload(
      input({ sourceKey: "justwatch", kind: "CATALOG", genres: [], isEdit: true }),
    );
    expect(justwatch.genres).toEqual([]);
    const create = buildCollectionPayload(
      input({ sourceKey: "justwatch", kind: "CATALOG", genres: [], isEdit: false }),
    );
    expect(create.genres).toBeUndefined();
  });

  it("ricostruisce lo stesso payload dalla forma idratata", () => {
    const saved = collection({
      kind: "CUSTOM_FILTER",
      filters: { with_genres: "28,12,", min_vote_average: 7.5 },
    });
    const payload = buildCollectionPayload(
      builderInputFromForm(formStateFromCollection(saved)),
    );
    expect(payload.kind).toBe("CUSTOM_FILTER");
    expect(payload.genre_ids).toEqual([28, 12]);
    expect(payload.min_vote_average).toBe(7.5);
  });

  it("riconosce tutte le fonti e i default quando i campi mancano", () => {
    for (const [sourceKey, expected] of [
      ["justwatch", "justwatch"],
      ["combined", "combined"],
      ["static", "static"],
      ["tmdb", "tmdb"],
    ] as const) {
      expect(formStateFromCollection(collection({ source_key: sourceKey })).sourceKey).toBe(
        expected,
      );
    }
    const sparse = formStateFromCollection(
      collection({
        provider_id: null,
        description: null,
        offer_types: [],
        filters: undefined as never,
      }),
    );
    expect(sparse.providerId).toBe("");
    expect(sparse.description).toBe("");
    expect(sparse.monetization).toBe("FLATRATE");
    expect(sparse.minVoteAverage).toBe("");
    expect(sparse.windowDays).toBe("14");
  });
});

describe("badge di provenienza", () => {
  it("restituisce l'etichetta esatta della combinata e di JustWatch", () => {
    expect(builderProvenanceLabel("combined", "CUSTOM_FILTER")).toBe(
      "Combinata locale (JustWatch + TMDb)",
    );
    expect(builderProvenanceLabel("justwatch", "CHART")).toBe(
      "Classifica JustWatch",
    );
    expect(builderProvenanceLabel("justwatch", "CATALOG")).toBe(
      "Fonte: JustWatch (Aggregatore)",
    );
    expect(builderProvenanceLabel("tmdb", "CATALOG")).toBe("TMDb");
  });
});

describe("buildCollectionPayload", () => {
  it("costruisce un payload JustWatch senza tipi di offerta (li deriva il backend)", () => {
    const payload = buildCollectionPayload(
      input({
        sourceKey: "justwatch",
        kind: "CHART",
        offerType: "FLATRATE",
        yearFrom: "2000",
        yearTo: "2025",
      }),
    );
    expect(payload.source_key).toBe("justwatch");
    expect(payload.kind).toBe("CHART");
    // Il profilo di pagamento è una proprietà misurata del provider: la UI non
    // manda più l'elenco, così un negozio non viene importato come abbonamento.
    expect(payload.offer_types).toBeUndefined();
    // Gli anni non fanno più parte del form JustWatch; il payload non li manda.
    expect(payload.year_from).toBeUndefined();
    expect(payload.year_to).toBeUndefined();
    expect(payload.genre_ids).toEqual([]);
    expect(payload.genres).toBeUndefined();
    expect(payload.window_days).toBeUndefined();
    expect(payload.source_collection_id).toBeUndefined();
  });

  it("scarta i numeri non validi invece di inviarli", () => {
    const payload = buildCollectionPayload(
      input({
        kind: "CUSTOM_FILTER",
        minVoteAverage: "abc",
        windowDays: "n/d",
      }),
    );
    expect(payload.min_vote_average).toBeUndefined();
    expect(payload.window_days).toBeUndefined();
  });

  it("costruisce il payload di una collezione statica senza provider né filtri", () => {
    const payload = buildCollectionPayload(
      input({
        sourceKey: "static",
        kind: "STATIC",
        providerId: "",
        genreIds: [28],
        genres: ["act"],
      }),
    );
    expect(payload.source_key).toBe("static");
    expect(payload.kind).toBe("STATIC");
    expect(payload.provider_id).toBeUndefined();
    expect(payload.genre_ids).toEqual([]);
    expect(payload.genres).toBeUndefined();
    expect(payload.year_from).toBeUndefined();
  });

  it("manda le categorie JustWatch solo nel catalogo", () => {
    const catalog = buildCollectionPayload(
      input({ sourceKey: "justwatch", kind: "CATALOG", genres: ["act", "drm"] }),
    );
    expect(catalog.genres).toEqual(["act", "drm"]);

    // Novità, in arrivo e classifiche non accettano il filtro: non si manda.
    for (const kind of ["RECENTLY_ADDED", "UPCOMING", "CHART"] as const) {
      const payload = buildCollectionPayload(
        input({ sourceKey: "justwatch", kind, genres: ["act"] }),
      );
      expect(payload.genres).toBeUndefined();
    }

    // Il ramo TMDb non deve mai trascinare categorie JustWatch.
    const tmdb = buildCollectionPayload(input({ genres: ["act"] }));
    expect(tmdb.genres).toBeUndefined();
  });

  it("non invia filtri locali TMDb al ramo JustWatch", () => {
    const payload = buildCollectionPayload(
      input({
        sourceKey: "justwatch",
        kind: "UPCOMING",
        sourceCollectionIds: ["collection-1"],
        excludeGenreIds: [18],
        originalLanguage: "it",
      }),
    );
    expect(payload.source_collection_ids).toBeUndefined();
    expect(payload.exclude_genre_ids).toBeUndefined();
    expect(payload.original_language).toBeUndefined();
  });

  it("costruisce il payload della combinata locale con modo e sorgenti", () => {
    const payload = buildCollectionPayload(
      input({
        sourceKey: "combined",
        combineMode: "INTERSECTION",
        sourceCollectionIds: ["collection-jw", "collection-tmdb"],
        name: "Combinata Netflix",
        slug: "combinata-netflix",
      }),
    );
    expect(buildCollectionPayload(input({ sourceKey: "combined" })).combine_mode).toBe("UNION");
    expect(payload.source_key).toBe("combined");
    expect(payload.kind).toBe("CUSTOM_FILTER");
    expect(payload.combine_mode).toBe("INTERSECTION");
    expect(payload.source_collection_ids).toEqual([
      "collection-jw",
      "collection-tmdb",
    ]);
    expect(payload.monetization_type).toBe("FLATRATE");
  });

  it("non manda monetization_type come se fosse una scelta di offerta", () => {
    const payload = buildCollectionPayload(input({ sourceKey: "justwatch" }));
    expect(payload.offer_types).toBeUndefined();
    // Il campo resta per lo schema condiviso, ma il ramo JustWatch lo ignora.
    expect(payload.monetization_type).toBe("FLATRATE");
  });

  it("mantiene il payload TMDb attuale per le novità", () => {
    const payload = buildCollectionPayload(
      input({
        kind: "RECENTLY_ADDED",
        sourceCollectionId: "collection-1",
        windowDays: "7",
      }),
    );
    expect(payload.source_key).toBe("tmdb");
    expect(payload.genre_ids).toEqual([28, 12]);
    expect(payload.window_days).toBe(7);
    expect(payload.source_collection_id).toBe("collection-1");
  });
});

  it("costruisce il payload CUSTOM_FILTER con tutti i filtri locali", () => {
    const payload = buildCollectionPayload(
      input({
        kind: "CUSTOM_FILTER",
        sourceCollectionIds: ["a", "b"],
        excludeGenreIds: [27],
        minVoteAverage: "7.5",
        minVoteCount: "100",
        yearFrom: "2000",
        yearTo: "2025",
        originalLanguage: "it",
        localSortBy: "vote_count.desc",
      }),
    );
    expect(payload.kind).toBe("CUSTOM_FILTER");
    expect(payload.source_collection_ids).toEqual(["a", "b"]);
    expect(payload.exclude_genre_ids).toEqual([27]);
    expect(payload.min_vote_average).toBe(7.5);
    expect(payload.min_vote_count).toBe(100);
    expect(payload.original_language).toBe("it");
  });

  it("aggiunge lo snapshot condiviso solo al catalogo TMDb", () => {
    const withShared = buildCollectionPayload(input({ sharedSnapshotId: "snap-1" }));
    expect(withShared.shared_snapshot_collection_id).toBe("snap-1");
    const recently = buildCollectionPayload(input({ kind: "RECENTLY_ADDED", sharedSnapshotId: "snap-1" }));
    expect(recently.shared_snapshot_collection_id).toBeUndefined();
  });

  it("normalizza descrizione e campi numerici vuoti", () => {
    const payload = buildCollectionPayload(
      input({ description: "   ", name: "  Name  ", slug: "  slug  ", yearFrom: "", yearTo: "" }),
    );
    expect(payload.description).toBeUndefined();
    expect(payload.name).toBe("Name");
    expect(payload.slug).toBe("slug");
    expect(payload.year_from).toBeUndefined();
  });

describe("mapping TMDb manuale", () => {
  const manual = {
    tmdb_provider_id_movie: "9999",
    tmdb_provider_id_tv: null,
  } as Provider;

  it("rende selezionabile un provider con ID TMDb anche se non verificato live", () => {
    expect(hasTmdbMapping(manual, "MOVIE")).toBe(true);
    expect(hasTmdbMapping(manual, "SHOW")).toBe(false);
    expect(hasTmdbMapping({ ...manual, tmdb_provider_id_tv: "9998" } as Provider, "SHOW")).toBe(true);
  });
});

describe("copertura media del provider", () => {
  it("un provider JustWatch solo serie copre solo le serie", () => {
    const serieOnly = {
      tmdb_provider_id_movie: null,
      tmdb_provider_id_tv: null,
      justwatch_provider_id: "sro",
      justwatch_movie_covered: false,
      justwatch_tv_covered: true,
    } as Provider;
    expect(providerCoveredMedia(serieOnly)).toEqual({ movie: false, tv: true });
  });

  it("un provider TMDb solo film copre solo i film", () => {
    const movieOnly = {
      tmdb_provider_id_movie: "9999",
      tmdb_provider_id_tv: null,
      justwatch_provider_id: null,
    } as Provider;
    expect(providerCoveredMedia(movieOnly)).toEqual({ movie: true, tv: false });
  });

  it("un provider con ID TMDb per entrambi i media copre entrambi i lati", () => {
    const both = {
      tmdb_provider_id_movie: "8",
      tmdb_provider_id_tv: "350",
    } as Provider;
    expect(providerCoveredMedia(both)).toEqual({ movie: true, tv: true });
  });

  it("la copertura unisce le fonti del provider", () => {
    const mixed = {
      tmdb_provider_id_movie: "8",
      tmdb_provider_id_tv: null,
      justwatch_provider_id: "nfx",
      justwatch_movie_covered: false,
      justwatch_tv_covered: true,
    } as Provider;
    expect(providerCoveredMedia(mixed)).toEqual({ movie: true, tv: true });
  });
});
