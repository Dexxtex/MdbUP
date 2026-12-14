import type { Preview } from "../../api/types";
import { formatNumber } from "../../lib/format";
import { InlineNotice } from "./feedback";

type PreviewCounts = Preview["counts"];

/**
 * Diff leggibile di un'anteprima: aggiunte, rimozioni, invariate, non risolte e
 * non mappate, con l'elenco (campione del backend) e il motivo di blocco. Non
 * nasconde nulla: i conteggi restano visibili anche senza elenco.
 */
export function DiffViewer({
  counts,
  sample,
  blocked,
  warnings,
}: {
  counts: PreviewCounts;
  sample?: Record<string, unknown> | null;
  blocked?: Preview["blocked"];
  warnings?: readonly string[];
}) {
  const lists: { key: string; label: string; tone: string; items: string[] }[] = [
    { key: "to_add", label: "Aggiunti", tone: "text-success", items: stringList(sample?.to_add) },
    {
      key: "to_remove",
      label: "Rimossi",
      tone: "text-danger",
      items: stringList(sample?.to_remove),
    },
    {
      key: "unresolved",
      label: "Non risolti",
      tone: "text-warning",
      items: listItems(sample?.unresolved),
    },
    {
      key: "unmapped_remote",
      label: "Remoti non mappati",
      tone: "text-ink-muted",
      items: stringList(sample?.unmapped_remote),
    },
  ];
  const unchanged = counts.unchanged;
  return (
    <div className="space-y-4" data-testid="diff-viewer">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <CountTile label="Da aggiungere" value={counts.to_add} tone="text-success" testId="diff-to-add" />
        <CountTile label="Da rimuovere" value={counts.to_remove} tone="text-danger" testId="diff-to-remove" />
        <CountTile label="Invariati" value={unchanged} tone="text-ink-muted" testId="diff-unchanged" />
        <CountTile
          label="Non risolti"
          value={counts.unresolved}
          tone={counts.unresolved > 0 ? "text-warning" : "text-ink-muted"}
          testId="diff-unresolved"
        />
        <CountTile
          label="Remoti non mappati"
          value={counts.unmapped_remote}
          tone={counts.unmapped_remote > 0 ? "text-warning" : "text-ink-muted"}
          testId="diff-unmapped"
        />
        <CountTile
          label="Duplicati remoti"
          value={counts.remote_duplicates ?? 0}
          tone="text-ink-muted"
          testId="diff-remote-duplicates"
        />
      </div>

      {blocked ? (
        <InlineNotice tone="warning">
          Anteprima bloccata: {blocked.reason}
          {blocked.observed != null && blocked.threshold != null
            ? ` (osservato ${formatNumber(blocked.observed)}, soglia ${formatNumber(
                blocked.threshold,
              )})`
            : ""}
        </InlineNotice>
      ) : null}

      {warnings && warnings.length > 0 ? (
        <p className="text-xs text-ink-muted">Avvisi: {warnings.join(", ")}</p>
      ) : null}

      <div className="space-y-3">
        {lists.map((list) => (
          <div key={list.key} data-testid={`diff-list-${list.key}`}>
            <p className={`mb-1 text-xs font-semibold uppercase tracking-wide ${list.tone}`}>
              {list.label} ({formatNumber(list.items.length)} mostrati)
            </p>
            {list.items.length === 0 ? (
              <p className="text-xs text-ink-faint">Nessuno.</p>
            ) : (
              <ul className="max-h-40 space-y-0.5 overflow-y-auto rounded-md border border-line bg-surface-muted/50 p-2 text-xs text-ink">
                {list.items.map((item, index) => (
                  <li
                    key={`${list.key}-${index}`}
                    className={`truncate rounded px-1.5 py-0.5 ${
                      list.key === "to_add"
                        ? "bg-success/10 text-success"
                        : list.key === "to_remove"
                          ? "bg-danger/10 text-danger"
                          : ""
                    }`}
                  >
                    <span aria-hidden="true" className="mr-1 font-semibold">
                      {list.key === "to_add" ? "+" : list.key === "to_remove" ? "−" : ""}
                    </span>
                    {typeof item === "string" ? item : JSON.stringify(item)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => (typeof entry === "string" ? entry : JSON.stringify(entry)));
}

function listItems(value: unknown): string[] {
  return stringList(value);
}

function CountTile({
  label,
  value,
  tone,
  testId,
}: {
  label: string;
  value: number;
  tone: string;
  testId?: string;
}) {
  const border =
    tone === "text-success"
      ? "border-success/30 bg-success-soft/50"
      : tone === "text-danger"
        ? "border-danger/30 bg-danger-soft/50"
        : "border-line bg-surface-inset";
  return (
    <div
      data-testid={testId}
      className={`rounded-xl border px-3 py-2.5 ${border}`}
    >
      <p className="flex items-baseline gap-2">
        <span className={`text-2xl font-semibold leading-none tabular-nums ${tone}`}>
          {tone === "text-success" && value > 0 ? "+" : ""}
          {formatNumber(value)}
        </span>
        <span className="text-[0.68rem] font-medium uppercase tracking-[0.1em] text-ink-muted">
          {label}
        </span>
      </p>
    </div>
  );
}
