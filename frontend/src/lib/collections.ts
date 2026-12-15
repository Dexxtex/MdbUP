import type { Binding, Collection, CollectionKind } from "../api/types";
import { isJustWatchSource } from "./justwatch";
import { sourceLabel, type Tone } from "./status";

/**
 * `CollectionOut` porta `provider_name`/`provider_slug` già risolti dal backend:
 * il fallback sull'id serve solo se il provider è stato rimosso.
 */
export function collectionProviderName(collection: Collection): string {
  return collection.provider_name ?? collection.provider_slug ?? collection.provider_id ?? "—";
}

export function bindingCollectionName(binding: Binding): string {
  return binding.collection?.name ?? binding.collection_id.slice(0, 8);
}

export function bindingTargetName(binding: Binding): string {
  if (binding.target?.name) return binding.target.name;
  return binding.target_id.slice(0, 8);
}

const COLLECTION_KIND_LABELS: Record<CollectionKind, string> = {
  CATALOG: "Catalogo",
  RECENTLY_ADDED: "Novità",
  CUSTOM_FILTER: "Combinata locale",
  CHART: "Classifica",
  UPCOMING: "In arrivo",
  STATIC: "Statica",
};

export function collectionKindLabel(kind: CollectionKind): string {
  return COLLECTION_KIND_LABELS[kind] ?? kind;
}

/**
 * `source_label` è già l'attribuzione calcolata dal backend (es. "Classifica
 * JustWatch"): usarla evita di ricostruire in UI un'etichetta ambigua.
 */
export function collectionSourceLabel(collection: Collection): string {
  return (
    collection.source_label ??
    sourceLabel(collection.source_key) ??
    collection.source_key ??
    "—"
  );
}

export function collectionSourceTone(collection: Collection): Tone {
  if (isJustWatchSource(collection.source_key)) return "warning";
  return collection.source_key ? "info" : "neutral";
}

export function isUpcomingCollection(collection: Collection): boolean {
  return collection.kind === "UPCOMING";
}

/**
 * Estrae gli ID numerici validi da un filtro TMDb (stringa separata da virgole
 * o array). È l'unico parser usato da builder e riepiloghi, così input sporchi
 * come `"28,12,"` non vengono contati in modo diverso tra le viste.
 */
export function parseIdList(value: unknown): number[] {
  const entries = Array.isArray(value) ? value : String(value ?? "").split(",");
  return entries
    .map((entry) => Number(typeof entry === "string" ? entry.trim() : entry))
    .filter((entry) => Number.isFinite(entry) && entry > 0);
}

/** Riepilogo leggibile dei filtri di una collezione (usato da Regole & Filtri). */
export function collectionFilterSummary(collection: Collection): string[] {
  const filters = collection.filters ?? {};
  const parts: string[] = [];
  const genreIds = parseIdList(filters.with_genres);
  if (genreIds.length > 0) {
    parts.push(genreIds.length === 1 ? "1 genere TMDb" : `${genreIds.length} generi TMDb`);
  }
  if (Array.isArray(filters.genres) && filters.genres.length > 0) {
    parts.push(
      filters.genres.length === 1
        ? "1 categoria JustWatch"
        : `${filters.genres.length} categorie JustWatch`,
    );
  }
  const excludedGenreIds = parseIdList(filters.exclude_genres);
  if (excludedGenreIds.length > 0) {
    parts.push(
      excludedGenreIds.length === 1
        ? "1 genere escluso"
        : `${excludedGenreIds.length} generi esclusi`,
    );
  }
  if (filters.min_vote_average != null) parts.push(`voto ≥ ${String(filters.min_vote_average)}`);
  if (filters.min_vote_count != null) parts.push(`voti ≥ ${String(filters.min_vote_count)}`);
  if (filters.year_from != null || filters.year_to != null) {
    parts.push(`anni ${filters.year_from ?? "—"}–${filters.year_to ?? "—"}`);
  }
  if (filters.original_language) parts.push(`lingua ${String(filters.original_language)}`);
  if (Array.isArray(filters.source_collection_ids) && filters.source_collection_ids.length > 0) {
    parts.push(
      filters.source_collection_ids.length === 1
        ? "1 sorgente"
        : `${filters.source_collection_ids.length} sorgenti`,
    );
  }
  if (filters.combine_mode) {
    parts.push(filters.combine_mode === "INTERSECTION" ? "intersezione" : "unione");
  }
  if (filters.window_days != null) parts.push(`finestra ${String(filters.window_days)}g`);
  return parts;
}

/** `BindingOut` espone le soglie sia piatte sia in `thresholds`: la UI usa le piatte. */
export function bindingThresholds(binding: Binding): {
  percent: number;
  absolute: number;
} {
  return { percent: binding.max_removal_pct, absolute: binding.max_removal_abs };
}

/** Etichetta leggibile per le pianificazioni supportate dal backend. */
export function bindingScheduleLabel(binding: Binding): string {
  switch (binding.schedule) {
    case "MANUAL":
      return "Manuale";
    case "INTERVAL":
      return `Ogni ${binding.schedule_interval_hours ?? "?"} ore`;
    case "CRON":
      return `Cron: ${binding.schedule_cron}`;
    case "DAILY":
      return `Giornaliero ${binding.schedule_time ?? ""}`.trim();
    case "WEEKLY":
      return `Settimanale ${binding.schedule_time ?? ""}`.trim();
    default:
      return binding.schedule;
  }
}
