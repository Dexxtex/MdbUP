/**
 * Il catalogo dei provider come cascata di tre scelte: fonte → contenuto → voce.
 *
 * Tutto è derivato dai dati, non dai nomi delle fonti: le opzioni di fonte sono
 * i `source_key` presenti tra i candidi (il backend li ordina già tmdb,
 * justwatch, tvdb), e il contenuto esiste solo dove i candidi dichiarano un
 * identificativo per media. Un package JustWatch non distingue film e serie,
 * quindi per quella fonte l'elenco dei contenuti è vuoto e il passo non si
 * può scegliere, tanto meno filtrare: nasconderlo è la scelta onesta.
 */

import type { ProviderCandidate } from "../api/types";

/** Contenuto che un candidato dichiara di coprire, come lo chiede il selettore. */
export type CatalogMediaKind = "movie" | "tv";

export interface CatalogSourceOption {
  source: string;
  count: number;
}

export interface CatalogMediaOption {
  kind: CatalogMediaKind;
  count: number;
}

/** Fonti che hanno almeno un candidato, nell'ordine in cui il backend le manda. */
export function catalogSourceOptions(
  items: readonly ProviderCandidate[],
): CatalogSourceOption[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    counts.set(item.source_key, (counts.get(item.source_key) ?? 0) + 1);
  }
  return [...counts.entries()].map(([source, count]) => ({ source, count }));
}

/**
 * Contenuti che i candidi dichiarano di coprire. Un candidato con entrambi gli
 * identificativi conta in entrambe le opzioni: sceglierlo da "Film" o da
 * "Serie TV" porta alla stessa voce.
 */
export function catalogMediaOptions(
  items: readonly ProviderCandidate[],
): CatalogMediaOption[] {
  const options: CatalogMediaOption[] = [];
  const movie = items.filter((item) => item.tmdb_movie_id != null).length;
  const tv = items.filter((item) => item.tmdb_tv_id != null).length;
  if (movie > 0) options.push({ kind: "movie", count: movie });
  if (tv > 0) options.push({ kind: "tv", count: tv });
  return options;
}

/** Candidi della fonte scelta, ulteriormente ristretti al contenuto scelto. */
export function filterCatalogCandidates(
  items: readonly ProviderCandidate[],
  source: string,
  media: CatalogMediaKind | null,
): ProviderCandidate[] {
  return items.filter((item) => {
    if (item.source_key !== source) return false;
    if (media === null) return true;
    return media === "movie" ? item.tmdb_movie_id != null : item.tmdb_tv_id != null;
  });
}
