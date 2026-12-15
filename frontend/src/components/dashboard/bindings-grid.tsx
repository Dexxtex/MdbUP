import { Link } from "react-router-dom";

import type { Binding, Run } from "../../api/types";
import { bindingCollectionName, bindingScheduleLabel, bindingTargetName } from "../../lib/collections";
import { formatNumber } from "../../lib/format";
import { Button, Card, SectionLabel } from "../ui/primitives";
import { RunStatusPill } from "../ui/status-pill";
import { Timestamp } from "../ui/time";

/**
 * Griglia collezioni/binding della dashboard: stato del binding, saldo
 * dell'ultimo run (+N / −N) e azioni rapide (sync, anteprima diff, regole).
 */
export function BindingsGrid({
  bindings,
  runs,
  pendingBindingId,
  onOpenDiff,
  onSyncNow,
}: {
  bindings: readonly Binding[];
  runs: readonly Run[];
  pendingBindingId?: string;
  onOpenDiff: (binding: Binding) => void;
  onSyncNow?: (binding: Binding) => void;
}) {
  if (bindings.length === 0) {
    return (
      <Card testId="dashboard-bindings">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <SectionLabel as="h2">Collezioni dinamiche &amp; binding MDBList</SectionLabel>
            <p className="mt-1 text-sm text-ink-muted">
              Nessun binding: collega una collezione a una lista MDBList per vederla qui con lo
              stato di sincronizzazione.
            </p>
          </div>
          <Link
            to="/app/bindings/new"
            className="inline-flex min-h-9 items-center rounded-lg cta-blue px-3 text-xs font-semibold"
          >
            Nuovo binding
          </Link>
        </div>
      </Card>
    );
  }

  const latestByBinding = new Map<string, Run>();
  for (const run of runs) {
    const current = latestByBinding.get(run.binding_id);
    if (!current || run.created_at > current.created_at) latestByBinding.set(run.binding_id, run);
  }

  return (
    <section data-testid="dashboard-bindings" aria-label="Collezioni e binding MDBList">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <SectionLabel as="h2">Collezioni dinamiche &amp; binding MDBList</SectionLabel>
          <p className="mt-1 text-sm text-ink-muted">
            Stato di ogni lista collegata e saldo dell&apos;ultimo run.
          </p>
        </div>
        <Link to="/app/bindings" className="text-xs font-semibold text-accent underline">
          Tutti i binding
        </Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {bindings.map((binding) => {
          const lastRun = latestByBinding.get(binding.id);
          const toAdd = lastRun?.to_add_count ?? lastRun?.summary?.to_add_count ?? null;
          const toRemove = lastRun?.to_remove_count ?? lastRun?.summary?.to_remove_count ?? null;
          return (
            <article
              key={binding.id}
              data-testid={`dashboard-binding-${binding.id}`}
              className="flex flex-col rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-line-strong"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold text-ink">
                    {bindingCollectionName(binding)}
                  </h3>
                  <p className="truncate text-xs text-ink-muted">
                    → {bindingTargetName(binding)}
                  </p>
                </div>
                <span
                  className={
                    binding.enabled
                      ? "inline-flex items-center gap-1 rounded-full border border-success/40 bg-success-soft px-2 py-0.5 text-[0.62rem] font-semibold text-success"
                      : "inline-flex items-center gap-1 rounded-full border border-line bg-surface-muted px-2 py-0.5 text-[0.62rem] font-semibold text-ink-muted"
                  }
                >
                  <span
                    aria-hidden="true"
                    className={
                      binding.enabled
                        ? "h-1.5 w-1.5 rounded-full bg-success"
                        : "h-1.5 w-1.5 rounded-full bg-ink-faint"
                    }
                  />
                  {binding.enabled ? "attivo" : "in pausa"}
                </span>
              </div>

              <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                <span className="rounded border border-line bg-surface-inset px-1.5 py-0.5 font-mono text-[0.62rem]">
                  {binding.mode}
                </span>
                <span>{bindingScheduleLabel(binding)}</span>
                {lastRun ? <RunStatusPill status={lastRun.status} /> : null}
              </p>

              <div className="mt-3 flex items-baseline gap-3 rounded-lg border border-line bg-surface-inset px-3 py-2">
                <span className="text-xs text-ink-faint">Ultimo diff</span>
                {toAdd != null || toRemove != null ? (
                  <span className="flex items-baseline gap-2 tabular-nums">
                    <span className="text-base font-semibold text-success">
                      +{formatNumber(toAdd ?? 0)}
                    </span>
                    <span className="text-base font-semibold text-danger">
                      −{formatNumber(toRemove ?? 0)}
                    </span>
                  </span>
                ) : (
                  <span className="text-xs text-ink-muted">nessun run</span>
                )}
                <span className="ml-auto text-[0.66rem] text-ink-faint">
                  {lastRun?.finished_at ?? lastRun?.created_at ? (
                    <Timestamp value={lastRun.finished_at ?? lastRun.created_at} className="text-[0.66rem]" />
                  ) : (
                    "Mai sincronizzato"
                  )}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  data-testid={`dashboard-diff-${binding.id}`}
                  onClick={() => onOpenDiff(binding)}
                >
                  Anteprima diff
                </Button>
                {onSyncNow ? (
                  <Button
                    size="sm"
                    data-testid={`dashboard-sync-${binding.id}`}
                    busy={pendingBindingId === binding.id}
                    disabled={!binding.enabled || pendingBindingId !== undefined}
                    title={
                      !binding.enabled
                        ? "Binding in pausa"
                        : pendingBindingId !== undefined && pendingBindingId !== binding.id
                          ? "Attendi la fine del dry-run in corso"
                          : "Avvia un dry-run per questo binding"
                    }
                    onClick={() => onSyncNow(binding)}
                  >
                    Sync Ora
                  </Button>
                ) : null}
                <Link
                  to={`/app/collections/${binding.collection_id}/edit`}
                  className="inline-flex min-h-9 items-center rounded-lg px-2.5 text-xs font-medium text-ink-muted hover:bg-surface-muted hover:text-ink"
                >
                  Modifica Regole
                </Link>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
