import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useCountry } from "../app/country-context";
import { countryName } from "../lib/countries";
import { useCatalogChanges, useDashboard, useProviders } from "../hooks/queries";
import type {
  CatalogChangeDirection,
  CatalogChangeItem,
  CatalogChangeWindow,
  EpisodeEventType,
  MediaType,
} from "../api/types";
import { CatalogChangeDirectionBadge, EpisodeEventBadge } from "../components/ui/badges";
import { DataTable, type Column } from "../components/ui/data-table";
import { EmptyState, ErrorState, StaleBanner, TableSkeleton } from "../components/ui/feedback";
import { Button, Input, PageHeader, Select, ToggleChip } from "../components/ui/primitives";
import { StatCard } from "../components/ui/stat-card";
import { Timestamp } from "../components/ui/time";
import {
  CATALOG_CHANGE_DIRECTIONS,
  CATALOG_CHANGE_WINDOWS,
  catalogChangeSourceLabel,
  catalogChangeWindowLabel,
} from "../lib/catalog-changes";
import { formatNumber } from "../lib/format";
import { IconArrowRight, IconRefresh, IconSearch } from "../components/ui/icons";

function shortId(value: string | null): string {
  return value ? value.slice(0, 8) : "—";
}

function PosterThumb({ title }: { title: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex h-11 w-8 shrink-0 items-center justify-center rounded border border-line bg-surface-muted text-xs font-semibold text-ink-muted"
    >
      {title.slice(0, 1).toUpperCase()}
    </span>
  );
}

function changeColumns(country: string): Column<CatalogChangeItem>[] {
  return [
    {
      key: "title",
      header: "Titolo",
      className: "min-w-56",
      render: (item) => (
        <div className="flex items-start gap-2.5">
          <PosterThumb title={item.title || "?"} />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-ink" title={item.title}>
              {item.title || "Titolo non disponibile"}
              {item.year ? (
                <span className="ml-1.5 text-xs font-normal text-ink-muted">{item.year}</span>
              ) : null}
            </p>
            <p className="mt-0.5 text-[0.68rem] text-ink-muted">
              {item.media_type === "MOVIE" ? "Film" : "Serie"} ·{" "}
              {item.collection_name ?? item.collection_slug}
            </p>
            {item.episode_event_type ? (
              <span className="mt-1 inline-flex">
                <EpisodeEventBadge eventType={item.episode_event_type as EpisodeEventType} />
              </span>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      key: "direction",
      header: "Variazione",
      render: (item) => <CatalogChangeDirectionBadge direction={item.direction} />,
    },
    {
      key: "provider",
      header: "Provider",
      render: (item) => (
        <div className="min-w-32">
          <p className="text-sm font-medium text-ink">{item.provider_name}</p>
          <p className="text-[0.68rem] text-ink-muted">
            {catalogChangeSourceLabel(item)}
          </p>
        </div>
      ),
    },
    {
      key: "detected",
      header: "Rilevato",
      render: (item) => (
        <div className="text-xs">
          <Timestamp value={item.detected_at_rome ?? item.detected_at} className="text-xs" />
          <p className="mt-0.5 font-mono text-[0.62rem] text-ink-faint">
            snap {shortId(item.current_snapshot_id)}
          </p>
        </div>
      ),
    },
    {
      key: "ids",
      header: "ID risolti",
      render: (item) => (
        <div className="space-y-0.5">
          <p className="font-mono text-[0.66rem] text-ink-muted">
            media {shortId(item.media_id)}
          </p>
          <Link
            to={`/app/collections/${item.collection_id}`}
            className="inline-flex items-center gap-1 text-[0.66rem] font-medium text-accent hover:underline"
          >
            {item.collection_name ?? "collezione"}
            <IconArrowRight width={11} height={11} />
          </Link>
        </div>
      ),
    },
    {
      key: "action",
      header: "Azione",
      render: (item) => (
        <Link
          to={`/app/collections/new?provider=${item.provider_id}&media_type=${item.media_type}`}
          title={`Apri il builder per ${country} con provider e tipo già scelti`}
          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-line bg-surface-elevated px-2.5 text-[0.7rem] font-semibold text-ink hover:border-line-strong hover:bg-surface-muted"
        >
          + Collezione / Regola
        </Link>
      ),
    },
  ];
}

export default function CatalogChangesPage() {
  const [window, setWindow] = useState<CatalogChangeWindow>("24h");
  const [providerId, setProviderId] = useState("");
  const [mediaType, setMediaType] = useState<"" | MediaType>("");
  const [sourceKey, setSourceKey] = useState("");
  const [direction, setDirection] = useState<"" | CatalogChangeDirection>("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = globalThis.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => globalThis.clearTimeout(timer);
  }, [search]);
  const { country } = useCountry();
  const providers = useProviders(country);
  const dashboard = useDashboard();
  const changes = useCatalogChanges({
    window,
    providerId,
    mediaType,
    sourceKey,
    direction,
    search: debouncedSearch,
    page,
    pageSize: 50,
  });

  const data = changes.data;
  const counters = data?.counters;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  const hasFilters = Boolean(
    providerId || mediaType || sourceKey || direction || debouncedSearch || window !== "24h",
  );
  const dashboardData = dashboard.data;
  const onlineSources = (dashboardData?.sources ?? []).filter((source) => source.status === "OK");
  const lastHealthcheck = (dashboardData?.sources ?? [])
    .map((source) => source.last_healthcheck_at)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1);
  const lastChangeCheck = lastHealthcheck ?? data?.generated_at ?? null;

  const resetFilters = () => {
    setWindow("24h");
    setProviderId("");
    setMediaType("");
    setSourceKey("");
    setDirection("");
    setSearch("");
    setPage(1);
  };

  const columns = changeColumns(countryName(country));

  return (
    <>
      <PageHeader
        eyebrow="Feed catalogo"
        title="Cambi Catalogo"
        description={`Entrate e uscite rilevate confrontando gli snapshot consecutivi dei provider di ${countryName(
          country,
        )}.`}
        testId="catalog-changes-header"
        actions={
          <Button
            variant="secondary"
            onClick={() => void changes.refetch()}
            busy={changes.isFetching}
          >
            <IconRefresh />
            Aggiorna
          </Button>
        }
      />
      {data ? <StaleBanner updatedAt={changes.dataUpdatedAt} /> : null}

      <div data-testid="catalog-changes" className="space-y-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard
            label={`Nuovi ingressi · ${catalogChangeWindowLabel(window)}`}
            value={`+${formatNumber(counters?.added_window ?? 0)}`}
            hint={`${formatNumber(counters?.added_today ?? 0)} oggi`}
            icon={<IconArrowRight className="-rotate-45" />}
            tone="success"
            testId="catalog-counter-added-today"
          />
          <StatCard
            label={`Titoli rimossi · ${catalogChangeWindowLabel(window)}`}
            value={`−${formatNumber(counters?.removed_window ?? 0)}`}
            hint={`${formatNumber(counters?.removed_today ?? 0)} oggi`}
            icon={<IconArrowRight className="rotate-45" />}
            tone="danger"
            testId="catalog-counter-removed-today"
          />
          <StatCard
            label="Snapshot attivi"
            value={formatNumber(dashboardData?.counters.valid_snapshots ?? 0)}
            hint={
              lastChangeCheck ? (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${
                      onlineSources.length > 0 ? "bg-success" : "bg-ink-faint"
                    }`}
                  />
                  {onlineSources.length > 0 ? "ONLINE" : "NON VERIFICATO"} · ultimo controllo{" "}
                  <Timestamp value={lastChangeCheck} className="text-[0.66rem]" />
                </span>
              ) : (
                "Nessun controllo registrato"
              )
            }
            icon={<IconRefresh />}
            tone="accent"
            testId="catalog-counter-active-snapshots"
          />
        </div>

        <div className="rounded-xl border border-line bg-surface p-3 shadow-card" data-testid="catalog-filter-bar">
          <div className="flex flex-wrap items-end gap-2.5">
            <div className="min-w-0">
              <span className="section-label mb-1 block">Periodo</span>
              <div className="flex flex-wrap gap-1.5">
                {CATALOG_CHANGE_WINDOWS.map((option) => (
                  <ToggleChip
                    key={option.value}
                    testId={`catalog-window-${option.value}`}
                    pressed={window === option.value}
                    onClick={() => {
                      setWindow(option.value);
                      setPage(1);
                    }}
                  >
                    {option.label}
                  </ToggleChip>
                ))}
              </div>
            </div>

            <label htmlFor="catalog-provider" className="min-w-40 flex-1">
              <span className="section-label mb-1 block">Provider — {countryName(country)}</span>
              <Select
                id="catalog-provider"
                value={providerId}
                onChange={(event) => {
                  setProviderId(event.target.value);
                  setPage(1);
                }}
                className="min-h-9 py-1.5 text-xs"
              >
                <option value="">Tutti i provider</option>
                {(providers.data ?? []).map((provider) => (
                  <option key={provider.id} value={provider.id}>
                    {provider.name}
                  </option>
                ))}
              </Select>
            </label>

            <label htmlFor="catalog-media" className="min-w-28">
              <span className="section-label mb-1 block">Tipo</span>
              <Select
                id="catalog-media"
                value={mediaType}
                onChange={(event) => {
                  setMediaType(event.target.value as "" | MediaType);
                  setPage(1);
                }}
                className="min-h-9 py-1.5 text-xs"
              >
                <option value="">Film e serie</option>
                <option value="MOVIE">Film</option>
                <option value="SHOW">Serie</option>
              </Select>
            </label>

            <label htmlFor="catalog-source" className="min-w-32">
              <span className="section-label mb-1 block">Fonte</span>
              <Select
                id="catalog-source"
                value={sourceKey}
                onChange={(event) => {
                  setSourceKey(event.target.value);
                  setPage(1);
                }}
                className="min-h-9 py-1.5 text-xs"
              >
                <option value="">JustWatch e TMDb</option>
                <option value="justwatch">JustWatch</option>
                <option value="tmdb">TMDb</option>
              </Select>
            </label>

            <label htmlFor="catalog-direction" className="min-w-28">
              <span className="section-label mb-1 block">Direzione</span>
              <Select
                id="catalog-direction"
                value={direction}
                onChange={(event) => {
                  setDirection(event.target.value as "" | CatalogChangeDirection);
                  setPage(1);
                }}
                className="min-h-9 py-1.5 text-xs"
              >
                <option value="">Tutti</option>
                {CATALOG_CHANGE_DIRECTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </label>

            <label htmlFor="catalog-search" className="min-w-44 flex-[1.4]">
              <span className="section-label mb-1 block">Cerca titolo</span>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint">
                  <IconSearch width={14} height={14} />
                </span>
                <Input
                  id="catalog-search"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(1);
                  }}
                  placeholder="Titolo del film o della serie…"
                  className="min-h-9 py-1.5 pl-8 text-xs"
                />
              </div>
            </label>

            <Button
              variant="ghost"
              size="sm"
              onClick={resetFilters}
              disabled={!hasFilters}
              className="mb-0.5"
            >
              Reset filtri
            </Button>
          </div>
        </div>

        {changes.isPending ? <TableSkeleton rows={5} /> : null}
        {changes.isError ? (
          <ErrorState error={changes.error} onRetry={() => void changes.refetch()} />
        ) : null}

        {changes.isSuccess && data ? (
          <>
            {data.items.length === 0 ? (
              <EmptyState
                title="Nessun cambio nel periodo"
                description={
                  hasFilters
                    ? "Prova ad allargare il periodo o a rimuovere alcuni filtri."
                    : "Nessun titolo è entrato o uscito dai cataloghi osservati."
                }
                action={
                  hasFilters ? (
                    <Button variant="secondary" onClick={resetFilters}>
                      Azzera i filtri
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div
                data-testid="catalog-change-feed"
                className="overflow-hidden rounded-xl border border-line bg-surface shadow-card"
              >
                <DataTable
                  caption="Cambi catalogo rilevati"
                  columns={columns}
                  rows={data.items}
                  rowKey={(item) =>
                    `${item.media_id}-${item.collection_id}-${item.direction}-${item.detected_at}`
                  }
                />
              </div>
            )}

            {data.total > data.page_size ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-ink-muted">
                  {formatNumber(data.total)} cambi · pagina {data.page} di {totalPages}
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((current) => Math.max(1, current - 1))}
                  >
                    Precedente
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page >= totalPages}
                    onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                  >
                    Successiva
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </>
  );
}
