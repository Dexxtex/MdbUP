import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import type { MediaType, SourceSearchItem, StaticItemInput } from "../api/types";
import { useAddStaticItemsAny } from "../hooks/mutations";
import {
  useCollections,
  useSourceSearch,
  useStaticItemsMany,
} from "../hooks/queries";
import { EmptyState, ErrorState, InlineNotice, Skeleton } from "../components/ui/feedback";
import { Button, Card, Input, PageHeader, SectionLabel } from "../components/ui/primitives";
import { Kbd } from "../components/ui/kbd";
import { TabPanel, Tabs } from "../components/ui/tabs";
import { StatusPill } from "../components/ui/status-pill";
import { useToast } from "../components/ui/toast";
import { IconSearch } from "../components/ui/icons";
import { formatNumber } from "../lib/format";

type SourceTabId = "tmdb-movie" | "tmdb-show" | "tvdb-show" | "jw-all";

const SOURCE_TABS: { id: SourceTabId; label: string }[] = [
  { id: "tmdb-movie", label: "TMDb · Film" },
  { id: "tmdb-show", label: "TMDb · Serie" },
  { id: "tvdb-show", label: "TVDB · Serie" },
  { id: "jw-all", label: "JustWatch · Tutti" },
];

function tabConfig(
  id: SourceTabId,
): { source: "tmdb" | "tvdb" | "justwatch"; mediaType: MediaType | null } {
  if (id === "tmdb-movie") return { source: "tmdb", mediaType: "MOVIE" };
  if (id === "tmdb-show") return { source: "tmdb", mediaType: "SHOW" };
  if (id === "jw-all") return { source: "justwatch", mediaType: null };
  return { source: "tvdb", mediaType: "SHOW" };
}

/** Tipo del risultato: quello dichiarato dal server, altrimenti quello del tab. */
function itemMediaType(item: SourceSearchItem, tab: SourceTabId): MediaType {
  return item.media_type ?? tabConfig(tab).mediaType ?? "MOVIE";
}

/** Chiavi di identità usate per "già presente" contro le collezioni statiche. */
function membershipKeys(item: {
  tmdb_id?: number | null;
  tvdb_id?: number | null;
  media_type?: string | null;
}): string[] {
  const type = item.media_type ?? "";
  const keys: string[] = [];
  if (item.tmdb_id != null) keys.push(`${type}:tmdb:${item.tmdb_id}`);
  if (item.tvdb_id != null) keys.push(`${type}:tvdb:${item.tvdb_id}`);
  return keys;
}

function searchMembershipKeys(item: SourceSearchItem, mediaType: MediaType): string[] {
  return membershipKeys({
    tmdb_id: item.tmdb_id,
    tvdb_id: item.tvdb_id,
    media_type: mediaType,
  });
}

/**
 * Esplora Sorgenti: ricerca titoli su TMDb e TVDB e aggiunta rapida alle
 * collezioni statiche. La ricerca non perde posizione né testo dopo un add.
 */
export default function SourcesPage() {
  const [searchParams] = useSearchParams();
  const preselect = searchParams.get("collection");
  const [tab, setTab] = useState<SourceTabId>("tmdb-movie");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const searchRef = useRef<HTMLInputElement | null>(null);
  const toast = useToast();

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const collections = useCollections({});
  const staticCollections = useMemo(
    () =>
      (collections.data ?? [])
        .filter((collection) => collection.kind === "STATIC")
        .sort((a, b) => {
          if (preselect && a.id === preselect) return -1;
          if (preselect && b.id === preselect) return 1;
          return a.name.localeCompare(b.name);
        }),
    [collections.data, preselect],
  );
  const staticIds = useMemo(
    () => staticCollections.map((collection) => collection.id),
    [staticCollections],
  );
  const { source, mediaType } = tabConfig(tab);
  const search = useSourceSearch(source, debounced, mediaType ?? "");
  const results = search.data?.items ?? [];
  // La membership serve solo per mostrare i risultati di ricerca: non caricare
  // tutte le collezioni statiche all'apertura della pagina.
  const itemQueries = useStaticItemsMany(results.length > 0 ? staticIds : []);

  const membershipByCollection = useMemo(() => {
    const map = new Map<string, Set<string>>();
    staticIds.forEach((id, index) => {
      const items = (itemQueries[index]?.data?.items ?? []) as SnapshotLookup[];
      const keys = new Set<string>();
      for (const item of items) {
        for (const key of membershipKeys(item)) keys.add(key);
      }
      map.set(id, keys);
    });
    return map;
  }, [staticIds, itemQueries]);

  const addMutation = useAddStaticItemsAny();

  const onAdd = async (collectionId: string, collectionName: string, item: SourceSearchItem) => {
    const payload: StaticItemInput = {
      media_type: itemMediaType(item, tab),
      tmdb_id: item.tmdb_id ?? undefined,
      imdb_id: item.imdb_id ?? undefined,
      tvdb_id: item.tvdb_id ?? undefined,
      title: item.title,
      year: item.year ?? undefined,
      poster_url: item.poster_url ?? undefined,
    };
    try {
      const response = await addMutation.mutateAsync({ collectionId, items: [payload] });
      toast.notify({
        tone: response.skipped > 0 ? "info" : "success",
        title:
          response.skipped > 0
            ? `Già presente in ${collectionName}`
            : `Aggiunto a ${collectionName}`,
        description: item.title,
      });
    } catch (error) {
      toast.notify({
        tone: "error",
        title: "Aggiunta non riuscita",
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Sorgenti"
        title="Esplora Sorgenti"
        description="Cerca titoli su TMDb, TheTVDB e JustWatch e aggiungili alle collezioni statiche senza spostarti dalla ricerca."
        actions={
          <Link
            to="/app/collections/new?source=static"
            className="inline-flex min-h-10 items-center rounded-lg border border-line bg-surface-elevated px-4 text-sm font-semibold text-ink hover:bg-surface-muted"
          >
            Nuova collezione statica
          </Link>
        }
      />

      {collections.isSuccess && staticCollections.length === 0 ? (
        <Card>
          <EmptyState
            title="Nessuna collezione statica"
            description="Le destinazioni dell'aggiunta sono le collezioni statiche: creane una e torna qui a popolarla."
            action={
              <Link
                to="/app/collections/new?source=static"
                className="inline-flex min-h-11 items-center rounded-md bg-accent px-4 text-sm font-medium text-accent-contrast hover:bg-accent-strong"
              >
                Crea una collezione statica
              </Link>
            }
          />
        </Card>
      ) : null}

      <Card className="mb-5 overflow-hidden p-0" testId="source-search-card">
        <div className="border-b border-line bg-surface-elevated/40 px-5 py-4">
          <SectionLabel>Sorgenti titoli</SectionLabel>
          <p className="mt-1 text-sm text-ink-muted">
            La ricerca non salva nulla: l&apos;aggiunta avviene solo con il pulsante della
            collezione di destinazione.
          </p>
        </div>
        <div className="p-5">
        <Tabs
          tabs={SOURCE_TABS}
          value={tab}
          onChange={(id) => setTab(id as SourceTabId)}
          label="Sorgente della ricerca"
          testId="source-search-tabs"
          className="mb-4"
        />
        <TabPanel tabId={tab}>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint">
              <IconSearch />
            </span>
            <Input
              ref={searchRef}
              id="source-search"
              data-testid="source-search-input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={
                source === "tvdb"
                  ? "Cerca una serie su TVDB (es. Dark)…"
                  : source === "justwatch"
                    ? "Cerca un titolo su JustWatch (film e serie)…"
                    : "Cerca un titolo (es. Matrix)…"
              }
              aria-label="Cerca un titolo"
              className="pl-9 pr-16"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
              <Kbd>/</Kbd>
            </span>
          </div>
          <p className="mt-2 text-xs text-ink-muted">
            {debounced.length < 2
              ? "Scrivi almeno 2 caratteri. "
              : `${formatNumber(search.data?.total ?? 0)} risultati. `}
            {source === "tvdb"
              ? "TVDB fornisce identificativi e poster, non la disponibilità italiana."
              : source === "justwatch"
                ? "JustWatch cerca film e serie insieme; il titolo è aggiungibile solo alle collezioni dello stesso tipo."
                : "TMDb restituisce id TMDb e poster; l'anteprima non salva nulla finché non aggiungi."}
          </p>
        </TabPanel>
        </div>
      </Card>

      {search.isError ? (
        <div className="mb-4">
          <ErrorState error={search.error} onRetry={() => void search.refetch()} />
        </div>
      ) : null}

      {search.isFetching ? (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : null}

      {search.isSuccess && debounced.length >= 2 && results.length === 0 ? (
        <InlineNotice tone="info">
          Nessun risultato per “{debounced}” su {source === "tvdb" ? "TVDB" : "TMDb"}.
        </InlineNotice>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="source-results">
        {results.map((item) => {
          const key = `${item.source}:${item.tmdb_id ?? item.tvdb_id ?? item.title}`;
          return (
            <article
              key={key}
              data-testid={`source-result-${item.tmdb_id ?? item.tvdb_id ?? item.title}`}
              className="flex gap-3 rounded-xl border border-line bg-surface p-3 shadow-card transition-colors hover:border-line-strong"
            >
              <PosterThumb url={item.poster_url} title={item.title} />
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-sm font-semibold text-ink" title={item.title}>
                  {item.title}
                </h3>
                <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[0.68rem] text-ink-muted">
                  <span className="rounded border border-line bg-surface-inset px-1.5 py-0.5">
                    {item.year ?? "—"}
                  </span>
                  <span className="rounded border border-line bg-surface-inset px-1.5 py-0.5">
                    {itemMediaType(item, tab) === "MOVIE" ? "Film" : "Serie"}
                  </span>
                  <span className="rounded border border-accent/25 bg-accent-soft px-1.5 py-0.5 font-mono text-accent-on-soft">
                    {source === "tvdb"
                      ? `tvdb:${item.tvdb_id ?? "—"}`
                      : `tmdb:${item.tmdb_id ?? "—"}`}
                  </span>
                  {item.imdb_id ? (
                    <span className="rounded border border-line bg-surface-inset px-1.5 py-0.5 font-mono">
                      imdb:{item.imdb_id}
                    </span>
                  ) : null}
                </p>
                {item.overview ? (
                  <p className="mt-1 line-clamp-2 text-xs text-ink-muted">{item.overview}</p>
                ) : null}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {staticCollections.length === 0 ? (
                    <span className="text-xs text-ink-faint">Crea una collezione statica</span>
                  ) : (
                    staticCollections.map((collection) => {
                      const mediaType = itemMediaType(item, tab);
                      const compatible = collection.media_type === mediaType;
                      const membership = membershipByCollection.get(collection.id);
                      const present =
                        compatible &&
                        (membership
                          ? searchMembershipKeys(item, mediaType).some((key) => membership.has(key))
                          : false);
                      const target = preselect === collection.id;
                      if (!compatible) {
                        return (
                          <Button
                            key={collection.id}
                            size="sm"
                            variant="secondary"
                            disabled
                            data-testid={`add-${item.tmdb_id ?? item.tvdb_id}-${collection.id}`}
                            title={`${collection.name} è una collezione ${
                              collection.media_type === "MOVIE" ? "di film" : "di serie"
                            }: questo titolo è ${
                              mediaType === "MOVIE" ? "un film" : "una serie"
                            }.`}
                          >
                            + {collection.name} ({collection.media_type === "MOVIE" ? "Film" : "Serie"})
                          </Button>
                        );
                      }
                      return present ? (
                        <StatusPill
                          key={collection.id}
                          label={`Già in ${collection.name}`}
                          tone="success"
                        />
                      ) : (
                        <Button
                          key={collection.id}
                          size="sm"
                          variant={target ? "primary" : "secondary"}
                          data-testid={`add-${item.tmdb_id ?? item.tvdb_id}-${collection.id}`}
                          busy={
                            addMutation.isPending &&
                            addMutation.variables?.collectionId === collection.id
                          }
                          onClick={() => void onAdd(collection.id, collection.name, item)}
                        >
                          + {collection.name}
                        </Button>
                      );
                    })
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}

interface SnapshotLookup {
  tmdb_id?: number | null;
  tvdb_id?: number | null;
  media_type?: string | null;
}

function PosterThumb({ url, title }: { url?: string | null; title: string }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <div
        aria-hidden="true"
        className="flex h-24 w-16 shrink-0 items-center justify-center rounded-md border border-line bg-surface-muted text-xs text-ink-faint"
      >
        {title.slice(0, 1).toUpperCase()}
      </div>
    );
  }
  return (
    <img
      src={url}
      alt={`Poster di ${title}`}
      loading="lazy"
      onError={() => setFailed(true)}
      className="h-24 w-16 shrink-0 rounded-md border border-line object-cover"
    />
  );
}
