import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useCountry } from "../app/country-context";
import { countryName } from "../lib/countries";
import { isActiveRun, isPollingRun, useProviders, useRun, useRunOperations, useRuns } from "../hooks/queries";
import type { Operation, Run, RunStatus } from "../api/types";
import { DataTable, type Column } from "../components/ui/data-table";
import { Drawer } from "../components/ui/drawer";
import { EmptyState, ErrorState, StaleBanner, TableSkeleton } from "../components/ui/feedback";
import { Button, Card, Field, PageHeader, Select, SectionLabel } from "../components/ui/primitives";
import { OperationStatusPill, RunStatusPill } from "../components/ui/status-pill";
import { Timestamp } from "../components/ui/time";
import { formatDuration, formatNumber } from "../lib/format";
import { RUN_STATUS_LABELS } from "../lib/status";
import { IconRefresh } from "../components/ui/icons";

function columns(onOpenLog: (run: Run) => void): Column<Run>[] {
  return [
    {
      key: "id",
      header: "Run",
      render: (run) => (
        <Link to={`/app/runs/${run.id}`} className="font-mono text-xs text-accent underline">
          {run.id.slice(0, 8)}
        </Link>
      ),
    },
    {
      key: "collection",
      header: "Collezione · Lista",
      render: (run) => (
        <div className="min-w-40">
          <p className="text-sm font-medium text-ink">{run.collection_name ?? "—"}</p>
          <p className="text-[0.68rem] text-ink-muted">
            → {run.target_name ?? "—"}
            {run.provider_name ? ` · ${run.provider_name}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Esito",
      render: (run) => (
        <div className="space-y-1">
          <RunStatusPill status={run.status} />
          <p className="text-[0.66rem] text-ink-muted">
            {run.is_dry_run ? "Dry-run" : "Sync reale"} · {run.mode}
          </p>
        </div>
      ),
    },
    {
      key: "duration",
      header: "Durata",
      render: (run) => (
        <span className="tabular-nums text-xs text-ink">
          {formatDuration(run.started_at ?? run.created_at, run.finished_at)}
        </span>
      ),
    },
    {
      key: "diff",
      header: "Diff applicato",
      render: (run) => (
        <div className="tabular-nums text-xs">
          <p>
            <span className="font-semibold text-success">+{formatNumber(run.added_count)}</span>{" "}
            <span className="text-ink-faint">applicate</span>
          </p>
          <p>
            <span className="font-semibold text-danger">−{formatNumber(run.removed_count)}</span>{" "}
            <span className="text-ink-faint">applicate</span>
          </p>
          <p className="text-[0.66rem] text-ink-muted">
            piano +{formatNumber(run.to_add_count)} / −{formatNumber(run.to_remove_count)}
          </p>
        </div>
      ),
    },
    {
      key: "created",
      header: "Creato",
      render: (run) => <Timestamp value={run.created_at} className="text-xs" />,
    },
    {
      key: "actions",
      header: "Log",
      render: (run) => (
        <Button
          size="sm"
          variant="secondary"
          data-testid={`run-log-${run.id}`}
          onClick={() => onOpenLog(run)}
        >
          Dettagli
        </Button>
      ),
    },
  ];
}

const operationColumns: Column<Operation>[] = [
  { key: "action", header: "Azione", render: (operation) => operation.action },
  {
    key: "media",
    header: "Titolo",
    render: (operation) =>
      operation.media?.title ??
      operation.media_id?.slice(0, 8) ??
      operation.remote_id ??
      "—",
  },
  {
    key: "status",
    header: "Stato",
    render: (operation) => <OperationStatusPill status={operation.status} />,
  },
  {
    key: "attempt",
    header: "Tentativi",
    render: (operation) => <span className="tabular-nums">{operation.attempt}</span>,
  },
  {
    key: "updated",
    header: "Aggiornato",
    render: (operation) => <Timestamp value={operation.updated_at} className="text-xs" />,
  },
];

const STATUSES: RunStatus[] = [
  "PENDING",
  "PREFLIGHT",
  "PLANNING",
  "AWAITING_APPROVAL",
  "APPLYING",
  "VERIFYING",
  "SUCCEEDED",
  "PARTIAL",
  "FAILED",
  "BLOCKED",
  "CANCELLED",
];

export default function RunsPage() {
  const [searchParams] = useSearchParams();
  const statusParam = searchParams.get("status") ?? "";
  const [providerId, setProviderId] = useState("");
  const [status, setStatus] = useState(statusParam);
  const [mediaType, setMediaType] = useState("");
  const [selectedRun, setSelectedRun] = useState<Run | null>(null);
  useEffect(() => {
    setStatus(statusParam);
  }, [statusParam]);
  const { country } = useCountry();
  const providers = useProviders(country);
  const runs = useRuns({ providerId, status, mediaType });

  const detailRun = useRun(selectedRun?.id);
  const detailActive = isActiveRun(detailRun.data?.status);
  const operations = useRunOperations(selectedRun?.id, isPollingRun(detailRun.data?.status));
  const shownRun = detailRun.data ?? selectedRun;

  return (
    <>
      <PageHeader
        eyebrow="Cronologia"
        title="Run & Jobs"
        description="Storico delle esecuzioni con durata, esito e diff applicato alla lista MDBList; il log dettagliato si apre nel pannello."
        actions={
          <Button variant="secondary" onClick={() => void runs.refetch()} busy={runs.isFetching}>
            <IconRefresh />
            Aggiorna
          </Button>
        }
      />

      <Card className="mb-5">
        <div className="flex flex-wrap items-end gap-3">
          <Field id="run-provider" label={`Provider — ${countryName(country)}`} className="min-w-44 flex-1">
            <Select
              id="run-provider"
              value={providerId}
              onChange={(event) => setProviderId(event.target.value)}
              className="min-h-9 py-1.5 text-xs"
            >
              <option value="">Tutti</option>
              {(providers.data ?? []).map((provider) => (
                <option key={provider.id} value={provider.id}>
                  {provider.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="run-status" label="Stato" className="min-w-40">
            <Select
              id="run-status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="min-h-9 py-1.5 text-xs"
            >
              <option value="">Tutti</option>
              {STATUSES.map((value) => (
                <option key={value} value={value}>
                  {RUN_STATUS_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="run-media" label="Tipo media" className="min-w-32">
            <Select
              id="run-media"
              value={mediaType}
              onChange={(event) => setMediaType(event.target.value)}
              className="min-h-9 py-1.5 text-xs"
            >
              <option value="">Tutti</option>
              <option value="MOVIE">Film</option>
              <option value="SHOW">Serie TV</option>
            </Select>
          </Field>
          <Button
            variant="ghost"
            size="sm"
            className="mb-0.5"
            onClick={() => {
              setProviderId("");
              setStatus("");
              setMediaType("");
            }}
          >
            Reset filtri
          </Button>
        </div>
      </Card>

      {runs.isPending ? <TableSkeleton /> : null}
      {runs.isError ? (
        <ErrorState error={runs.error} onRetry={() => void runs.refetch()} />
      ) : null}
      {runs.isSuccess ? (
        <>
          <StaleBanner updatedAt={runs.dataUpdatedAt} />
          {runs.data.items.length === 0 ? (
            <EmptyState
              title="Nessun run"
              description="Modifica i filtri o avvia una sync da un binding."
            />
          ) : (
            <Card className="p-0">
              <DataTable
                caption="Cronologia dei run di sincronizzazione"
                columns={columns((run) => setSelectedRun(run))}
                rows={runs.data.items}
                rowKey={(run) => run.id}
              />
            </Card>
          )}
        </>
      ) : null}

      <Drawer
        open={selectedRun !== null}
        onClose={() => setSelectedRun(null)}
        title={shownRun ? `Run ${shownRun.id.slice(0, 8)}` : "Dettaglio run"}
        description={shownRun ? `${shownRun.collection_name ?? ""} → ${shownRun.target_name ?? ""}` : undefined}
        width="max-w-3xl"
        testId="run-log-drawer"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSelectedRun(null)}>
              Chiudi
            </Button>
            {shownRun ? (
              <Link
                to={`/app/runs/${shownRun.id}`}
                className="inline-flex min-h-10 items-center rounded-lg cta-blue px-4 text-sm font-semibold"
              >
                Apri il run
              </Link>
            ) : null}
          </>
        }
      >
        {detailRun.isPending && !detailRun.data ? <TableSkeleton rows={2} /> : null}
        {detailRun.isError ? (
          <ErrorState error={detailRun.error} onRetry={() => void detailRun.refetch()} />
        ) : null}
        {shownRun ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <RunStatusPill status={shownRun.status} />
              <span className="rounded border border-line bg-surface-inset px-1.5 py-0.5 text-[0.66rem] text-ink-muted">
                {shownRun.mode} · {shownRun.is_dry_run ? "dry-run" : "sync reale"}
              </span>
              <span className="text-xs text-ink-muted">
                durata {formatDuration(shownRun.started_at ?? shownRun.created_at, shownRun.finished_at)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg border border-success/30 bg-success-soft/40 px-2.5 py-2">
                <SectionLabel className="text-success/90">Aggiunte</SectionLabel>
                <p className="mt-1 text-xl font-semibold tabular-nums text-success">
                  +{formatNumber(shownRun.added_count)}
                </p>
              </div>
              <div className="rounded-lg border border-danger/30 bg-danger-soft/40 px-2.5 py-2">
                <SectionLabel className="text-danger">Rimosse</SectionLabel>
                <p className="mt-1 text-xl font-semibold tabular-nums text-danger">
                  −{formatNumber(shownRun.removed_count)}
                </p>
              </div>
              <div className="rounded-lg border border-line bg-surface-inset px-2.5 py-2">
                <SectionLabel>Pianificate</SectionLabel>
                <p className="mt-1 text-xl font-semibold tabular-nums text-ink">
                  {formatNumber(shownRun.counters.planned ?? 0)}
                </p>
              </div>
              <div className="rounded-lg border border-line bg-surface-inset px-2.5 py-2">
                <SectionLabel>Fallite</SectionLabel>
                <p className="mt-1 text-xl font-semibold tabular-nums text-danger">
                  {formatNumber(shownRun.counters.failed ?? 0)}
                </p>
              </div>
            </div>

            {shownRun.error_message ? (
              <p className="rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-ink">
                {shownRun.error_code ? `${shownRun.error_code}: ` : ""}
                {shownRun.error_message}
              </p>
            ) : null}

            <div>
              <SectionLabel as="h3" className="mb-2">
                Log operazioni
              </SectionLabel>
              {operations.isPending ? <TableSkeleton rows={3} /> : null}
              {operations.isError ? (
                <ErrorState error={operations.error} onRetry={() => void operations.refetch()} />
              ) : null}
              {operations.isSuccess && operations.data.length > 0 ? (
                <div className="overflow-hidden rounded-lg border border-line">
                  <DataTable
                    caption="Operazioni del run selezionato"
                    columns={operationColumns}
                    rows={operations.data}
                    rowKey={(operation) => operation.id}
                  />
                </div>
              ) : null}
              {operations.isSuccess && operations.data.length === 0 ? (
                <p className="rounded-lg border border-line bg-surface-inset px-3 py-2 text-xs text-ink-muted">
                  {detailActive ? "In attesa di operazioni…" : "Nessuna operazione registrata."}
                </p>
              ) : null}
            </div>

            <p className="text-[0.68rem] text-ink-faint">
              Il log si aggiorna ogni 2 secondi mentre il run è attivo. Apri il run per soglie,
              campione del piano e riepilogo completo.
            </p>
          </div>
        ) : null}
      </Drawer>
    </>
  );
}
