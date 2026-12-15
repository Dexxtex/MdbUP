import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import type { Binding, Preview } from "../../api/types";
import { useCreatePreview, useStartRun } from "../../hooks/mutations";
import { usePreview, useRun, useRunOperations, isActiveRun } from "../../hooks/queries";
import { bindingCollectionName, bindingTargetName } from "../../lib/collections";
import { formatNumber } from "../../lib/format";
import { DiffViewer } from "../ui/diff-viewer";
import { Drawer } from "../ui/drawer";
import { ErrorState, InlineNotice, Skeleton } from "../ui/feedback";
import { Button } from "../ui/primitives";
import { RunStatusPill } from "../ui/status-pill";

/**
 * Anteprima diff + avvio sync in un unico pannello: calcola il piano con
 * `POST /previews`, mostra conteggi ed elenco, poi avvia un dry-run o una sync
 * reale e segue il run con il log delle operazioni (polling 2s mentre attivo).
 */
export function DiffSyncDrawer({
  binding,
  open,
  onClose,
}: {
  binding: Binding | null;
  open: boolean;
  onClose: () => void;
}) {
  const createPreview = useCreatePreview();
  const startRun = useStartRun();
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const startedFor = useRef<string | null>(null);

  const preview = usePreview(open ? previewId ?? undefined : undefined);
  const run = useRun(open ? runId ?? undefined : undefined);
  const active = isActiveRun(run.data?.status);
  const operations = useRunOperations(open ? runId ?? undefined : undefined, open && active);

  // Ogni apertura (o cambio binding) ricalcola il piano: niente anteprima stantia.
  useEffect(() => {
    if (!open || !binding) return;
    const key = `${binding.id}:${binding.collection_id}:${binding.target_id}:${binding.mode}`;
    if (startedFor.current === key) return;
    startedFor.current = key;
    setPreviewId(null);
    setRunId(null);
    startRun.reset();
    createPreview
      .mutateAsync({
        collection_id: binding.collection_id,
        target_id: binding.target_id || undefined,
        mode: binding.mode,
        thresholds: {
          max_removal_pct: binding.max_removal_pct,
          max_removal_abs: binding.max_removal_abs,
        },
      })
      .then((accepted) => setPreviewId(accepted.preview_id))
      .catch(() => {
        // L'errore di creazione è esposto da `createPreview.error`.
      });
    // I mutanti sono stabili per istanza; il ricalcolo dipende dal binding.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, binding?.id]);

  useEffect(() => {
    if (!open) startedFor.current = null;
  }, [open]);

  if (!binding) return null;

  const previewData = preview.data;
  const previewRunning = Boolean(previewId) && (!previewData || previewData.state === "RUNNING");
  const canSync = binding.enabled;
  const runBusy = startRun.isPending;

  const onStart = (dryRun: boolean) => {
    startRun
      .mutateAsync({ bindingId: binding.id, dryRun })
      .then((accepted) => setRunId(accepted.run_id))
      .catch(() => {
        // Errore mostrato sotto (ErrorState).
      });
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Anteprima & Sync"
      description={`${bindingCollectionName(binding)} → ${bindingTargetName(binding)} · ${binding.mode} · ${
        canSync ? "binding attivo" : "binding in pausa"
      }`}
      testId="diff-sync-drawer"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Chiudi
          </Button>
          <Button
            variant="secondary"
            data-testid="diff-start-dry-run"
            busy={runBusy}
            onClick={() => onStart(true)}
          >
            Avvia dry-run
          </Button>
          <Button
            data-testid="diff-start-sync"
            busy={runBusy}
            disabled={!canSync}
            title={canSync ? undefined : "Il binding è in pausa: abilitalo per una sync reale."}
            onClick={() => onStart(false)}
          >
            Sincronizza ora
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <section aria-label="Anteprima del piano">
          {createPreview.isError ? <ErrorState error={createPreview.error} /> : null}
          {preview.isError ? (
            <ErrorState error={preview.error} onRetry={() => void preview.refetch()} />
          ) : null}
          {previewRunning ? (
            <div className="space-y-2" aria-busy="true" data-testid="diff-preview-running">
              <p className="text-xs text-ink-muted">Calcolo dell&apos;anteprima…</p>
              <Skeleton className="h-16 w-full" />
            </div>
          ) : null}
          {previewData && previewData.state !== "RUNNING" ? (
            <PreviewBody preview={previewData} />
          ) : null}
        </section>

        {startRun.isError ? <ErrorState error={startRun.error} /> : null}

        {run.data ? (
          <section aria-label="Esecuzione" className="space-y-3 border-t border-line pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-ink">
                {run.data.is_dry_run ? "Dry-run" : "Sync"} in esecuzione
              </h3>
              <RunStatusPill status={run.data.status} />
              <span className="text-xs text-ink-muted">
                +{formatNumber(run.data.to_add_count)} / −{formatNumber(run.data.to_remove_count)}
              </span>
              <Link
                to={`/app/runs/${run.data.id}`}
                className="ml-auto text-xs font-medium text-accent underline"
              >
                Apri il run
              </Link>
            </div>
            {run.data.error_message ? (
              <InlineNotice tone="warning">{run.data.error_message}</InlineNotice>
            ) : null}
            <ol
              data-testid="diff-run-log"
              className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-line bg-surface-muted/50 p-2 font-mono text-[0.7rem]"
            >
              {(operations.data ?? []).slice(-50).map((operation) => (
                <li key={operation.id} className="flex items-center gap-2">
                  <span className="text-ink-faint">{operation.action}</span>
                  <span className="min-w-0 flex-1 truncate text-ink">
                    {operation.media?.title ??
                      operation.media_id?.slice(0, 8) ??
                      operation.remote_id ??
                      "—"}
                  </span>
                  <span
                    className={
                      operation.status === "FAILED"
                        ? "text-danger"
                        : operation.status === "SUCCEEDED"
                          ? "text-success"
                          : "text-ink-muted"
                    }
                  >
                    {operation.status}
                  </span>
                </li>
              ))}
              {(operations.data ?? []).length === 0 ? (
                <li className="text-ink-faint">
                  {active ? "In attesa di operazioni…" : "Nessuna operazione registrata."}
                </li>
              ) : null}
            </ol>
          </section>
        ) : null}
      </div>
    </Drawer>
  );
}

function PreviewBody({ preview }: { preview: Preview }) {
  if (preview.state === "FAILED") {
    return (
      <InlineNotice tone="warning">
        Anteprima fallita: la fonte remota non ha risposto correttamente.
      </InlineNotice>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-muted">
        Stato anteprima: <span className="font-medium text-ink">{preview.state}</span>
        {preview.state === "BLOCKED" ? " — serve una revisione manuale prima della sync." : ""}
      </p>
      <DiffViewer
        counts={preview.counts}
        sample={
          preview.lists && Object.keys(preview.lists).length > 0
            ? preview.lists
            : preview.sample
        }
        blocked={preview.blocked}
        warnings={preview.warnings}
      />
    </div>
  );
}
