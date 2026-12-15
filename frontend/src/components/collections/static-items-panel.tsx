import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import type { Collection, SnapshotItem } from "../../api/types";
import {
  useRemoveStaticItems,
  useReorderStaticItems,
} from "../../hooks/mutations";
import { useBindings, useStaticItems } from "../../hooks/queries";
import { formatNumber } from "../../lib/format";
import { DiffSyncDrawer } from "../bindings/diff-sync-drawer";
import { BulkActionBar } from "../ui/bulk-action-bar";
import { EmptyState, ErrorState, StaleBanner, TableSkeleton } from "../ui/feedback";
import { Button, Card, Input } from "../ui/primitives";
import { IconArrowRight, IconSearch, IconTrash } from "../ui/icons";
import { useToast } from "../ui/toast";

/** Pillola ID: verde se risolto, ambra se mancante. */
function IdPill({ label, value }: { label: string; value: string | number | null | undefined }) {
  const missing = value == null || value === "";
  return (
    <span
      className={
        missing
          ? "inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning-soft px-2 py-0.5 font-mono text-[0.65rem] text-warning"
          : "inline-flex items-center gap-1 rounded-full border border-line bg-surface-muted px-2 py-0.5 font-mono text-[0.65rem] text-ink"
      }
      title={missing ? `${label} mancante` : `${label}: ${value}`}
    >
      {label} {missing ? "—" : value}
    </span>
  );
}

function Poster({ item }: { item: SnapshotItem }) {
  const [failed, setFailed] = useState(false);
  if (!item.poster_url || failed) {
    return (
      <div
        aria-hidden="true"
        className="flex h-14 w-10 shrink-0 items-center justify-center rounded border border-line bg-surface-muted text-[0.6rem] text-ink-faint"
      >
        {(item.title ?? "?").slice(0, 1).toUpperCase()}
      </div>
    );
  }
  return (
    <img
      src={item.poster_url}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
      className="h-14 w-10 shrink-0 rounded border border-line object-cover"
    />
  );
}

/**
 * Pannello della collezione statica: tabella titoli con ricerca, selezione
 * multipla, riordino (singolo e bulk) e rimozione ottimistica; header con il
 * collegamento al binding MDBList e al pannello Anteprima & Sync.
 */
export function StaticItemsPanel({ collection }: { collection: Collection }) {
  const itemsQuery = useStaticItems(collection.id);
  const remove = useRemoveStaticItems(collection.id);
  const reorder = useReorderStaticItems(collection.id);
  const bindings = useBindings({ collectionId: collection.id });
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [diffOpen, setDiffOpen] = useState(false);

  const binding = useMemo(
    () => (bindings.data ?? []).find((item) => item.collection_id === collection.id) ?? null,
    [bindings.data, collection.id],
  );

  const items = useMemo(() => itemsQuery.data?.items ?? [], [itemsQuery.data]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((item) => (item.title ?? "").toLowerCase().includes(needle));
  }, [items, query]);

  const ids = useMemo(
    () => items.map((item) => item.media_id ?? "").filter(Boolean),
    [items],
  );
  const indexById = useMemo(
    () => new Map(ids.map((mediaId, index) => [mediaId, index])),
    [ids],
  );

  const toggle = (mediaId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(mediaId)) next.delete(mediaId);
      else next.add(mediaId);
      return next;
    });
  };

  const onReorder = (nextIds: string[], message?: string) => {
    reorder.mutate(nextIds, {
      onSuccess: () => {
        if (message) toast.notify({ tone: "success", title: message });
      },
      onError: (error) =>
        toast.notify({
          tone: "error",
          title: "Riordino non riuscito",
          description: error instanceof Error ? error.message : undefined,
        }),
    });
  };

  const move = (mediaId: string, delta: -1 | 1) => {
    const index = indexById.get(mediaId) ?? -1;
    const target = index + delta;
    if (index < 0 || target < 0 || target >= ids.length) return;
    const next = [...ids];
    [next[index], next[target]] = [next[target], next[index]];
    onReorder(next);
  };

  const moveSelected = (delta: -1 | 1) => {
    const next = [...ids];
    const positions = delta < 0 ? [...next.keys()] : [...next.keys()].reverse();
    let changed = false;
    for (const index of positions) {
      const mediaId = next[index];
      if (!selected.has(mediaId)) continue;
      const target = index + delta;
      if (target < 0 || target >= next.length || selected.has(next[target])) continue;
      [next[index], next[target]] = [next[target], next[index]];
      changed = true;
    }
    if (changed) onReorder(next, "Ordine aggiornato");
  };

  const onRemove = () => {
    const mediaIds = [...selected];
    if (mediaIds.length === 0) return;
    remove.mutate(mediaIds, {
      onSuccess: (response) => {
        setSelected(new Set());
        toast.notify({
          tone: "success",
          title: `${formatNumber(response.removed)} ${response.removed === 1 ? "titolo rimosso" : "titoli rimossi"}`,
        });
      },
      onError: (error) =>
        toast.notify({
          tone: "error",
          title: "Rimozione non riuscita",
          description: error instanceof Error ? error.message : undefined,
        }),
    });
  };

  return (
    <>
      <StaleBanner updatedAt={itemsQuery.dataUpdatedAt} />

      <Card className="mb-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-ink">
              Titoli ({formatNumber(items.length)})
            </h2>
            <p className="text-sm text-ink-muted">
              Lista curata a mano: ogni modifica crea uno snapshot valido usato da anteprima e
              sync.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {binding ? (
              <Button
                variant="secondary"
                data-testid="static-open-diff"
                onClick={() => setDiffOpen(true)}
              >
                Anteprima &amp; Sync
              </Button>
            ) : (
              <Link
                to="/app/bindings/new"
                className="inline-flex min-h-10 items-center rounded-lg border border-line bg-surface-elevated px-4 text-sm font-semibold text-ink hover:bg-surface-muted"
              >
                Crea binding
              </Link>
            )}
            <Link
              to={`/app/sources?collection=${collection.id}`}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg cta-blue px-4 text-sm font-semibold"
              data-testid="static-add-titles"
            >
              Aggiungi titoli
              <IconArrowRight />
            </Link>
          </div>
        </div>

        {binding ? (
          <p className="mt-2 text-xs text-ink-muted">
            Binding MDBList:{" "}
            <span className="font-medium text-ink">
              {binding.target?.name ?? binding.target_id.slice(0, 8)}
            </span>{" "}
            · {binding.mode} · {binding.enabled ? "attivo" : "in pausa"}
          </p>
        ) : null}

        {itemsQuery.isError ? (
          <div className="mt-4">
            <ErrorState error={itemsQuery.error} onRetry={() => void itemsQuery.refetch()} />
          </div>
        ) : null}
        {itemsQuery.isPending ? <TableSkeleton rows={6} /> : null}

        {itemsQuery.isSuccess && items.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              title="Nessun titolo"
              description="Cerca film o serie in Esplora Sorgenti e aggiungili a questa collezione: l'anteprima e la sync diventano disponibili col primo titolo."
              action={
                <Link
                  to={`/app/sources?collection=${collection.id}`}
                  className="inline-flex min-h-10 items-center rounded-lg cta-blue px-4 text-sm font-semibold"
                >
                  Aggiungi titoli
                </Link>
              }
            />
          </div>
        ) : null}

        {itemsQuery.isSuccess && items.length > 0 ? (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <div className="relative min-w-[14rem] flex-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint">
                  <IconSearch />
                </span>
                <Input
                  id="static-items-search"
                  data-testid="static-items-search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Cerca nella collezione…"
                  aria-label="Cerca nella collezione"
                  className="pl-9"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-ink-muted">
                <input
                  type="checkbox"
                  aria-label="Seleziona tutti i titoli visibili"
                  data-testid="static-select-all"
                  checked={filtered.length > 0 && filtered.every((item) => selected.has(item.media_id ?? ""))}
                  onChange={(event) => {
                    setSelected((current) => {
                      const next = new Set(current);
                      for (const item of filtered) {
                        const id = item.media_id ?? "";
                        if (!id) continue;
                        if (event.target.checked) next.add(id);
                        else next.delete(id);
                      }
                      return next;
                    });
                  }}
                />
                Seleziona visibili
              </label>
              <span className="text-xs text-ink-muted">
                {formatNumber(filtered.length)} di {formatNumber(items.length)}
              </span>
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[42rem] border-collapse text-sm">
                <caption className="sr-only">Titoli della collezione statica</caption>
                <thead>
                  <tr className="border-b border-line text-left text-[0.65rem] uppercase tracking-wide text-ink-faint">
                    <th className="w-8 py-2" scope="col" />
                    <th className="w-8 py-2" scope="col">#</th>
                    <th className="w-12 py-2" scope="col">Poster</th>
                    <th className="py-2" scope="col">Titolo</th>
                    <th className="py-2" scope="col">ID</th>
                    <th className="w-20 py-2" scope="col">Ordine</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((item) => {
                    const mediaId = item.media_id ?? "";
                    const checked = selected.has(mediaId);
                    const index = indexById.get(mediaId) ?? -1;
                    return (
                      <tr
                        key={mediaId || item.source_item_id}
                        data-testid={`static-item-${item.tmdb_id ?? mediaId}`}
                        className="border-b border-line/60 align-middle"
                      >
                        <td className="py-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            aria-label={`Seleziona ${item.title ?? ""}`}
                            data-testid={`static-check-${mediaId}`}
                            onChange={() => toggle(mediaId)}
                          />
                        </td>
                        <td className="py-2 text-xs tabular-nums text-ink-faint">{index + 1}</td>
                        <td className="py-2">
                          <Poster item={item} />
                        </td>
                        <td className="py-2">
                          <p className="font-medium text-ink">{item.title ?? "—"}</p>
                          <p className="text-xs text-ink-muted">
                            {item.release_year ?? "—"} ·{" "}
                            {item.media_type === "SHOW" ? "Serie" : "Film"}
                          </p>
                        </td>
                        <td className="py-2">
                          <div className="flex flex-wrap gap-1">
                            <IdPill label="TMDb" value={item.tmdb_id} />
                            <IdPill label="IMDb" value={item.imdb_id} />
                            <IdPill label="TVDB" value={item.tvdb_id} />
                          </div>
                        </td>
                        <td className="py-2">
                          <div className="flex gap-1">
                            <button
                              type="button"
                              aria-label={`Sposta su ${item.title ?? ""}`}
                              data-testid={`static-up-${mediaId}`}
                              disabled={index <= 0 || reorder.isPending}
                              onClick={() => move(mediaId, -1)}
                              className="rounded border border-line bg-surface px-1.5 py-1 text-xs text-ink-muted hover:text-ink disabled:opacity-40"
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              aria-label={`Sposta giù ${item.title ?? ""}`}
                              data-testid={`static-down-${mediaId}`}
                              disabled={index < 0 || index >= ids.length - 1 || reorder.isPending}
                              onClick={() => move(mediaId, 1)}
                              className="rounded border border-line bg-surface px-1.5 py-1 text-xs text-ink-muted hover:text-ink disabled:opacity-40"
                            >
                              ↓
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <BulkActionBar
              count={selected.size}
              onClear={() => setSelected(new Set())}
              testId="static-bulk-bar"
            >
              <Button size="sm" variant="secondary" onClick={() => moveSelected(-1)}>
                Sposta su
              </Button>
              <Button size="sm" variant="secondary" onClick={() => moveSelected(1)}>
                Sposta giù
              </Button>
              <Button
                size="sm"
                variant="danger"
                data-testid="static-remove-selected"
                busy={remove.isPending}
                onClick={onRemove}
              >
                <IconTrash />
                Rimuovi
              </Button>
            </BulkActionBar>
          </>
        ) : null}
      </Card>

      <DiffSyncDrawer
        binding={binding}
        open={diffOpen && binding !== null}
        onClose={() => setDiffOpen(false)}
      />
    </>
  );
}
