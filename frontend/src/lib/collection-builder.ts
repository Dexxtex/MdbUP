import type { Collection, CollectionCreatePayload, Provider } from "../api/types";
import { parseIdList } from "./collections";
import { hasJustWatchMapping } from "./justwatch";
import type {
  BuilderSource,
  CollectionKind,
  CombineMode,
  DefaultSource,
  MediaType,
  OfferType,
} from "../api/types";

const COMBINED_SOURCE_LABEL = "Combinata locale (JustWatch + TMDb)";
const JUSTWATCH_SOURCE_LABEL = "Fonte: JustWatch (Aggregatore)";
const JUSTWATCH_CHART_SOURCE_LABEL = "Classifica JustWatch";

/**
 * Il provider ha un ID TMDb per il tipo media richiesto. La verifica live è
 * separata: un mapping manuale resta selezionabile nel builder, mentre il
 * backend registra ``provider_mapping_verified=false``.
 */
export function hasTmdbMapping(provider: Provider, mediaType: MediaType): boolean {
  const externalId =
    mediaType === "SHOW" ? provider.tmdb_provider_id_tv : provider.tmdb_provider_id_movie;
  return Boolean(externalId);
}

/**
 * Copertura media del provider: gli ID TMDb per media e, per JustWatch, il
 * contenuto scelto alla creazione. Un provider che copre un solo tipo media
 * fa riconoscere al builder il tipo della collezione.
 */
export function providerCoveredMedia(provider: Provider): {
  movie: boolean;
  tv: boolean;
} {
  return {
    movie:
      hasTmdbMapping(provider, "MOVIE") ||
      (hasJustWatchMapping(provider) && provider.justwatch_movie_covered),
    tv:
      hasTmdbMapping(provider, "SHOW") ||
      (hasJustWatchMapping(provider) && provider.justwatch_tv_covered),
  };
}

/** `settings.default_source` può mancare o essere invalido: JustWatch vince. */
export function resolveDefaultSource(value: unknown): DefaultSource {
  return value === "tmdb" ? "tmdb" : "justwatch";
}

/** Anteprima esatta del `source_label` che il backend restituirà. */
export function builderProvenanceLabel(
  sourceKey: BuilderSource,
  kind: CollectionKind,
): string {
  if (sourceKey === "combined") return COMBINED_SOURCE_LABEL;
  if (sourceKey === "justwatch") {
    return kind === "CHART" ? JUSTWATCH_CHART_SOURCE_LABEL : JUSTWATCH_SOURCE_LABEL;
  }
  return "TMDb";
}

/** Stato completo del form del builder: serve per l'idratazione e per il dirty check. */
export interface CollectionBuilderFormState {
  sourceKey: BuilderSource;
  providerId: string;
  mediaType: MediaType;
  kind: CollectionKind;
  combineMode: CombineMode;
  name: string;
  slug: string;
  description: string;
  monetization: OfferType;
  genreIds: number[];
  sourceCollectionId: string;
  sourceCollectionIds: string[];
  sharedSnapshotId: string;
  excludeGenreIds: number[];
  minVoteAverage: string;
  minVoteCount: string;
  yearFrom: string;
  yearTo: string;
  jwGenres: string[];
  originalLanguage: string;
  localSortBy: string;
  windowDays: string;
  isActive: boolean;
}

/** Mappa una collezione persistita nello stato del form (stesse regole dell'idratazione). */
export function formStateFromCollection(collection: Collection): CollectionBuilderFormState {
  const filters = collection.filters ?? {};
  const sourceKey: BuilderSource =
    collection.source_key === "justwatch"
      ? "justwatch"
      : collection.source_key === "combined"
        ? "combined"
        : collection.source_key === "static"
          ? "static"
          : "tmdb";
  return {
    sourceKey,
    providerId: collection.provider_id ?? "",
    mediaType: collection.media_type,
    kind: collection.kind,
    combineMode: filters.combine_mode === "INTERSECTION" ? "INTERSECTION" : "UNION",
    name: collection.name,
    slug: collection.slug,
    description: collection.description ?? "",
    monetization: (collection.offer_types[0] as OfferType | undefined) ?? "FLATRATE",
    genreIds: parseIdList(filters.with_genres),
    sourceCollectionId: String(filters.source_collection_id ?? ""),
    sourceCollectionIds: Array.isArray(filters.source_collection_ids)
      ? filters.source_collection_ids.map(String)
      : [],
    sharedSnapshotId: String(filters.shared_snapshot_collection_id ?? ""),
    excludeGenreIds: parseIdList(filters.exclude_genres),
    minVoteAverage: String(filters.min_vote_average ?? ""),
    minVoteCount: String(filters.min_vote_count ?? ""),
    yearFrom: String(filters.year_from ?? ""),
    yearTo: String(filters.year_to ?? ""),
    jwGenres: Array.isArray(filters.genres) ? filters.genres.map(String) : [],
    originalLanguage: String(filters.original_language ?? ""),
    localSortBy: String(filters.sort_by ?? "vote_average.desc"),
    windowDays: String(filters.window_days ?? 14),
    isActive: collection.is_active,
  };
}

/** Converte lo stato del form nell'input di `buildCollectionPayload`. */
export function builderInputFromForm(
  form: CollectionBuilderFormState,
  isEdit = false,
): CollectionBuilderInput {
  return {
    isEdit,
    sourceKey: form.sourceKey,
    combineMode: form.combineMode,
    providerId: form.providerId,
    mediaType: form.mediaType,
    kind: form.kind,
    name: form.name,
    slug: form.slug,
    description: form.description,
    offerType: form.monetization,
    genreIds: form.genreIds,
    genres: form.jwGenres,
    sourceCollectionId: form.sourceCollectionId,
    sourceCollectionIds: form.sourceCollectionIds,
    sharedSnapshotId: form.sharedSnapshotId,
    excludeGenreIds: form.excludeGenreIds,
    minVoteAverage: form.minVoteAverage,
    minVoteCount: form.minVoteCount,
    yearFrom: form.yearFrom,
    yearTo: form.yearTo,
    originalLanguage: form.originalLanguage,
    localSortBy: form.localSortBy,
    windowDays: form.windowDays,
    isActive: form.isActive,
  };
}

export interface CollectionBuilderInput {
  sourceKey: BuilderSource;
  combineMode?: CombineMode;
  providerId: string;
  mediaType: MediaType;
  kind: CollectionKind;
  name: string;
  slug: string;
  description: string;
  offerType: OfferType;
  genreIds: number[];
  /** Categorie JustWatch (short name), solo per `sourceKey="justwatch"`. */
  genres: string[];
  sourceCollectionId: string;
  sourceCollectionIds: string[];
  sharedSnapshotId: string;
  excludeGenreIds: number[];
  minVoteAverage: string;
  minVoteCount: string;
  yearFrom: string;
  yearTo: string;
  originalLanguage: string;
  localSortBy: string;
  windowDays: string;
  isActive: boolean;
  /** In modifica i campi vuoti diventano null/[ ] espliciti (clear lato backend). */
  isEdit?: boolean;
}

function optionalNumber(
  value: string,
  emptyValue: number | null | undefined = undefined,
): number | null | undefined {
  if (!value.trim()) return emptyValue;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : emptyValue;
}

/**
 * Il payload cambia con la fonte: JustWatch usa `offer_types`, categorie e kind
 * propri, mentre i filtri TMDb/locali non vengono inviati. Tenere la
 * costruzione fuori dalla pagina rende verificabile il contratto via test.
 */
export function buildCollectionPayload(input: CollectionBuilderInput): CollectionCreatePayload {
  const identity = {
    provider_id: input.providerId || undefined,
    media_type: input.mediaType,
    name: input.name.trim(),
    slug: input.slug.trim(),
    kind: input.kind,
    description: input.isEdit
      ? input.description.trim() || null
      : input.description.trim() || undefined,
    is_active: input.isActive,
  };

  if (input.sourceKey === "static") {
    // Lista curata a mano: nessun provider, nessun filtro; gli item arrivano
    // dalle API /collections/{id}/items.
    return {
      ...identity,
      kind: "STATIC",
      source_key: "static",
      monetization_type: "FLATRATE",
      genre_ids: [],
    };
  }

  if (input.sourceKey === "combined") {
    return {
      ...identity,
      kind: "CUSTOM_FILTER",
      source_key: "combined",
      combine_mode: input.combineMode ?? "UNION",
      source_collection_ids: input.sourceCollectionIds,
      monetization_type: "FLATRATE",
      genre_ids: [],
    };
  }

  if (input.sourceKey === "justwatch") {
    // No offer types from the UI: the backend derives them from the provider's
    // measured payment profile (a store is not a subscription). Sending an
    // explicit list here was the old "Flatrate / Tutte le offerte" toggle.
    return {
      ...identity,
      source_key: "justwatch",
      // Shared payload schema: required, but the JustWatch path ignores it and
      // derives the allowed types from the provider's measured profile.
      monetization_type: "FLATRATE",
      genre_ids: [],
      // Categorie della fonte, validate live dal backend: il valore è lo short
      // name. Gli anni non fanno più parte del form JustWatch (restano ai
      // filtri locali TMDb). Il connector le applica solo al catalogo.
      ...(input.kind === "CATALOG" && (input.genres.length > 0 || input.isEdit)
        ? { genres: input.genres }
        : {}),
    };
  }

  const emptyValue = input.isEdit ? null : undefined;
  const days = optionalNumber(input.windowDays, emptyValue);
  return {
    ...identity,
    source_key: "tmdb",
    genre_ids: input.genreIds,
    monetization_type: input.offerType,
    ...(input.kind === "RECENTLY_ADDED"
      ? {
          window_days: days,
          source_collection_id: input.sourceCollectionId || (input.isEdit ? null : undefined),
        }
      : {}),
    ...(input.kind === "CUSTOM_FILTER"
      ? {
          source_collection_ids: input.sourceCollectionIds,
          exclude_genre_ids: input.excludeGenreIds,
          min_vote_average: optionalNumber(input.minVoteAverage, emptyValue),
          min_vote_count: optionalNumber(input.minVoteCount, emptyValue),
          year_from: optionalNumber(input.yearFrom, emptyValue),
          year_to: optionalNumber(input.yearTo, emptyValue),
          original_language: input.originalLanguage.trim() || emptyValue,
          local_sort_by: input.localSortBy,
        }
      : {}),
    ...(input.kind === "CATALOG" && (input.sharedSnapshotId || input.isEdit)
      ? { shared_snapshot_collection_id: input.sharedSnapshotId || emptyValue }
      : {}),
  };
}
