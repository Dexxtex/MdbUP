import type { Preview, SnapshotItem } from "../api/types";
import type { Tone } from "./status";

/** Chiave del piano (`MOVIE:tmdb:603`) scomposta per la UI. */
export interface PreviewEntry {
  label: string;
  media: string;
  idType: string;
  value: string;
}

export type PreviewDirection = "add" | "remove";

export interface PreviewPlanEntry {
  direction: PreviewDirection;
  entry: PreviewEntry;
}

export function parsePreviewLabel(label: string): PreviewEntry {
  const [mediaType = "", idType = "", ...rest] = label.split(":");
  const value = rest.join(":");
  return {
    label,
    media: mediaType === "SHOW" ? "Serie" : mediaType === "MOVIE" ? "Film" : mediaType,
    idType:
      idType === "tmdb" ? "TMDb" : idType === "imdb" ? "IMDb" : idType === "tvdb" ? "TVDB" : idType,
    value,
  };
}

export function previewListItems(preview: Preview | undefined, key: string): string[] {
  const lists = preview?.lists as Record<string, unknown> | undefined;
  const value = lists?.[key];
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

/** Il backend tronca `lists` a 500 titoli per direzione e segnala il taglio. */
export function previewListTruncated(preview: Preview | undefined, key: string): boolean {
  const lists = preview?.lists as Record<string, unknown> | undefined;
  const truncated = lists?.truncated;
  if (!truncated || typeof truncated !== "object") return false;
  return (truncated as Record<string, unknown>)[key] === true;
}

/** Chiavi con cui lo snapshot può rispondere alla stessa identità del piano. */
export function snapshotKeyByLabel(item: SnapshotItem): string[] {
  const keys: string[] = [];
  if (item.tmdb_id != null) keys.push(`${item.media_type ?? "MOVIE"}:tmdb:${item.tmdb_id}`);
  if (item.imdb_id) keys.push(`${item.media_type ?? "MOVIE"}:imdb:${item.imdb_id}`);
  if (item.tvdb_id != null) keys.push(`${item.media_type ?? "SHOW"}:tvdb:${item.tvdb_id}`);
  return keys;
}

/** Titoli aggiunti/rimossi del piano; un piano fallito non ha un elenco valido. */
export function previewEntries(preview: Preview | undefined): PreviewPlanEntry[] {
  if (!preview || preview.state === "FAILED") return [];
  return [
    ...previewListItems(preview, "to_add").map((label) => ({
      direction: "add" as const,
      entry: parsePreviewLabel(label),
    })),
    ...previewListItems(preview, "to_remove").map((label) => ({
      direction: "remove" as const,
      entry: parsePreviewLabel(label),
    })),
  ];
}

export type PreviewStateValue = Preview["state"] | "loading" | null | undefined;

export function previewStateLabel(state: PreviewStateValue): string {
  switch (state) {
    case "READY":
      return "Pronto";
    case "BLOCKED":
      return "Bloccato";
    case "FAILED":
      return "Fallito";
    case "RUNNING":
    case "loading":
      return "In corso";
    default:
      return "Non valutato";
  }
}

export function previewStateTone(state: PreviewStateValue): Tone {
  switch (state) {
    case "READY":
      return "success";
    case "BLOCKED":
      return "warning";
    case "FAILED":
      return "danger";
    case "RUNNING":
    case "loading":
      return "info";
    default:
      return "neutral";
  }
}
