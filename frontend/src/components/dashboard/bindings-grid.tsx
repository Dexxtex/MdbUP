import { Link } from "react-router-dom";

import type { Binding, Run } from "../../api/types";
import { bindingCollectionName, bindingTargetName } from "../../lib/collections";
import { formatNumber } from "../../lib/format";
import { Button, Card } from "../ui/primitives";
import { RunStatusPill } from "../ui/status-pill";
import { Timestamp } from "../ui/time";

/**
 * Griglia collezioni/binding della dashboard: stato del binding, saldo
 * dell'ultimo run (+N / −N) e azioni rapide a un click (anteprima diff, apri).
 */
export function BindingsGrid({
  bindings,
  runs,
  onOpenDiff,
}: {
  bindings: readonly Binding[];
  runs: readonly Run[];
  onOpenDiff: (binding: Binding) => void;
}) {
  if (bindings.length === 0) {
    return (
      <Card testId="dashboard-bindings">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-ink">Collezioni &amp; binding MDBList</h2>
            <p className="text-sm text-ink-muted">
              Nessun binding: collega una collezione a una lista MDBList per vederla qui con lo
              stato di sincronizzazione.
            </p>
          </div>
          <Link
            to="/app/bindings/new"
            className="inline-flex min-h-11 items-center rounded-md bg-accent px-4 text-sm font-medium text-accent-contrast hover:bg-accent-strong"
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
          <h2 className="text-lg font-semibold text-ink">Collezioni &amp; binding MDBList</h2>
          <p className="text-sm text-ink-muted">
            Stato di ogni lista collegata e saldo dell&apos;ultimo run.
          </p>
        </div>
        <Link to="/app/bindings" className="text-sm font-medium text-accent underline">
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
              className="flex flex-col rounded-xl border border-line bg-surface p-4 shadow-card"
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
                      ? "rounded-full border border-success/40 bg-success-soft px-2 py-0.5 text-[0.65rem] font-medium text-success"
                      : "rounded-full border border-line bg-surface-muted px-2 py-0.5 text-[0.65rem] font-medium text-ink-muted"
                  }
                >
                  {binding.enabled ? "attivo" : "in pausa"}
                </span>
              </div>

              <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                <span className="rounded border border-line bg-surface-muted px-1.5 py-0.5 font-mono text-[0.65rem]">
                  {binding.mode}
                </span>
                {lastRun ? <RunStatusPill status={lastRun.status} /> : null}
                {toAdd != null || toRemove != null ? (
                  <span className="tabular-nums">
                    <span className="font-semibold text-success">+{formatNumber(toAdd ?? 0)}</span>{" "}
                    <span className="font-semibold text-danger">−{formatNumber(toRemove ?? 0)}</span>
                  </span>
                ) : (
                  <span>nessun run</span>
                )}
              </p>
              <p className="mt-1 text-xs text-ink-faint">
                {lastRun?.finished_at ?? lastRun?.created_at ? (
                  <>
                    Ultimo sync:{" "}
                    <Timestamp value={lastRun.finished_at ?? lastRun.created_at} className="text-xs" />
                  </>
                ) : (
                  "Mai sincronizzato"
                )}
              </p>

              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  data-testid={`dashboard-diff-${binding.id}`}
                  onClick={() => onOpenDiff(binding)}
                >
                  Anteprima diff
                </Button>
                <Link
                  to={`/app/collections/${binding.collection_id}`}
                  className="inline-flex min-h-9 items-center rounded-md border border-line bg-surface-elevated px-3 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-muted"
                >
                  Apri collezione
                </Link>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
