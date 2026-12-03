/**
 * Il catalogo dei provider come cascata di tre scelte: fonte → contenuto → voce.
 *
 * Tutto è derivato dai candidi, non dai nomi delle fonti: le opzioni di fonte
 * sono i `source_key` presenti tra i candidi (il backend li ordina già tmdb,
 * justwatch, tvdb), e il contenuto segue il `content_scope` che il backend
 * misura per fonte: TMDb lo dichiara dagli ID, JustWatch lo osserva
 * campionando i titoli popolari del paese. ``unknown`` resta visibile in
 * entrambe le scelte: un provider non misurato non deve sparire dietro un
 * filtro che non lo ha mai smentito.
 */

import type { ProviderCandidate } from "../api/types";

/** Contenuto che il selettore chiede: film o serie. */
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

/** Il candidato copre quel contenuto, per lo scope misurato dalla fonte. */
export function candidateCoversMedia(
  candidate: ProviderCandidate,
  kind: CatalogMediaKind,
): boolean {
  const scope = candidate.content_scope;
  if (scope == null || scope === "unknown" || scope === "both") return true;
  return scope === kind;
}

/**
 * Contenuti offerti dalla scelta: un'opzione esiste quando almeno un candidato
 * la copre. Un candidato "both" (o non misurato) conta in entrambe: sceglierlo
 * da "Film" o da "Serie TV" porta alla stessa voce.
 */
export function catalogMediaOptions(
  items: readonly ProviderCandidate[],
): CatalogMediaOption[] {
  const options: CatalogMediaOption[] = [];
  const movie = items.filter((item) => candidateCoversMedia(item, "movie")).length;
  const tv = items.filter((item) => candidateCoversMedia(item, "tv")).length;
  if (movie > 0) options.push({ kind: "movie", count: movie });
  if (tv > 0) options.push({ kind: "tv", count: tv });
  return options;
}

/** Candidi della fonte scelta, ristretti al contenuto e al tipo di abbonamento. */
export function filterCatalogCandidates(
  items: readonly ProviderCandidate[],
  source: string,
  media: CatalogMediaKind | null,
  payment: string | null = null,
): ProviderCandidate[] {
  return items.filter(
    (item) =>
      item.source_key === source &&
      (media === null || candidateCoversMedia(item, media)) &&
      (payment === null || candidateCoversPayment(item, payment)),
  );
}

export interface CatalogPaymentOption {
  code: string;
  count: number;
}

/**
 * Il candidato ha offerte osservate di quel tipo di pagamento. Un candidato
 * senza offerte osservate (TMDb non le dichiara, JustWatch non l'ha misurato)
 * resta visibile con ogni filtro: non è smentito, quindi non si nasconde.
 */
export function candidateCoversPayment(
  candidate: ProviderCandidate,
  code: string,
): boolean {
  const types = candidate.observed_offer_types ?? [];
  if (types.length === 0) return true;
  return types.includes(code);
}

/** Tipi di pagamento osservati tra i candidi, nell'ordine di prima comparsa. */
export function catalogPaymentOptions(
  items: readonly ProviderCandidate[],
): CatalogPaymentOption[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    for (const code of item.observed_offer_types ?? []) {
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
  }
  return [...counts.entries()].map(([code, count]) => ({ code, count }));
}
