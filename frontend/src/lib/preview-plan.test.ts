import { describe, expect, it } from "vitest";
import type { Preview, SnapshotItem } from "../api/types";
import {
  parsePreviewLabel,
  previewEntries,
  previewListItems,
  previewListTruncated,
  previewStateLabel,
  previewStateTone,
  snapshotKeyByLabel,
} from "./preview-plan";

function preview(overrides: Partial<Preview> = {}): Preview {
  return {
    id: "preview-1",
    state: "READY",
    counts: {
      to_add: 2,
      to_remove: 1,
      unchanged: 3,
      unresolved: 0,
      unmapped_remote: 0,
      remote_duplicates: 0,
    },
    blocked: null,
    sample: {},
    lists: {
      to_add: ["MOVIE:tmdb:603", "SHOW:tvdb:123"],
      to_remove: ["MOVIE:imdb:tt0133093"],
      truncated: { to_add: false, to_remove: true },
    },
    snapshot_id: "snapshot-1",
    warnings: [],
    ...overrides,
  };
}

function snapshotItem(overrides: Partial<SnapshotItem> = {}): SnapshotItem {
  return {
    position: 1,
    media_id: "media-1",
    media_type: "MOVIE",
    tmdb_id: 603,
    imdb_id: "tt0133093",
    title: "Matrix",
    release_year: 1999,
    resolution_status: "RESOLVED",
    resolution_error: null,
    source_item_id: "source-1",
    date_basis: "UNKNOWN",
    source_date_created: null,
    availability_status: "CURRENT",
    source_offer_types: ["FLATRATE"],
    ...overrides,
  };
}

describe("parsePreviewLabel", () => {
  it("scompone media, tipo id e valore anche con i due punti nel valore", () => {
    expect(parsePreviewLabel("MOVIE:tmdb:603")).toMatchObject({
      media: "Film",
      idType: "TMDb",
      value: "603",
    });
    expect(parsePreviewLabel("SHOW:tvdb:12:34")).toMatchObject({
      media: "Serie",
      idType: "TVDB",
      value: "12:34",
    });
    expect(parsePreviewLabel("PERSON:other:7")).toMatchObject({
      media: "PERSON",
      idType: "other",
      value: "7",
    });
  });
});

describe("previewEntries", () => {
  it("unisce aggiunte e rimozioni del piano", () => {
    const entries = previewEntries(preview());
    expect(entries).toHaveLength(3);
    expect(entries.filter((item) => item.direction === "add")).toHaveLength(2);
    expect(entries.find((item) => item.direction === "remove")?.entry.value).toBe("tt0133093");
  });

  it("non inventa un elenco per un piano fallito", () => {
    expect(previewEntries(preview({ state: "FAILED" }))).toEqual([]);
  });
});

describe("lists e troncamento", () => {
  it("legge solo stringhe e segnala il taglio per direzione", () => {
    const value = preview({
      lists: { to_add: ["MOVIE:tmdb:1", 2], truncated: { to_add: true, to_remove: false } },
    });
    expect(previewListItems(value, "to_add")).toEqual(["MOVIE:tmdb:1"]);
    expect(previewListItems(value, "missing")).toEqual([]);
    expect(previewListTruncated(value, "to_add")).toBe(true);
    expect(previewListTruncated(value, "to_remove")).toBe(false);
    expect(previewListTruncated(undefined, "to_add")).toBe(false);
  });
});

describe("snapshotKeyByLabel", () => {
  it("produce le chiavi per TMDb, IMDb e TVDB", () => {
    expect(snapshotKeyByLabel(snapshotItem())).toEqual([
      "MOVIE:tmdb:603",
      "MOVIE:imdb:tt0133093",
    ]);
    expect(
      snapshotKeyByLabel(snapshotItem({ media_type: "SHOW", tmdb_id: null, imdb_id: null, tvdb_id: 42 })),
    ).toEqual(["SHOW:tvdb:42"]);
  });

  it("usa i fallback media quando lo snapshot non lo espone", () => {
    expect(
      snapshotKeyByLabel(
        snapshotItem({
          media_type: undefined as never,
          tmdb_id: 1,
          imdb_id: "tt1",
          tvdb_id: 2,
        }),
      ),
    ).toEqual(["MOVIE:tmdb:1", "MOVIE:imdb:tt1", "SHOW:tvdb:2"]);
  });
});

describe("etichette di stato anteprima", () => {
  it("traduce gli stati macchina e assegna il tono", () => {
    expect(previewStateLabel("READY")).toBe("Pronto");
    expect(previewStateLabel("BLOCKED")).toBe("Bloccato");
    expect(previewStateLabel("FAILED")).toBe("Fallito");
    expect(previewStateLabel("RUNNING")).toBe("In corso");
    expect(previewStateLabel("loading")).toBe("In corso");
    expect(previewStateLabel(null)).toBe("Non valutato");
    expect(previewStateTone("READY")).toBe("success");
    expect(previewStateTone("BLOCKED")).toBe("warning");
    expect(previewStateTone("FAILED")).toBe("danger");
    expect(previewStateTone("RUNNING")).toBe("info");
    expect(previewStateTone("loading")).toBe("info");
    expect(previewStateTone(undefined)).toBe("neutral");
  });
});
