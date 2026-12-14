import type { ReactNode } from "react";

/** Barra azioni per la selezione multipla: appare solo con almeno un elemento. */
export function BulkActionBar({
  count,
  onClear,
  children,
  testId,
}: {
  count: number;
  onClear: () => void;
  children: ReactNode;
  testId?: string;
}) {
  if (count === 0) return null;
  return (
    <div
      data-testid={testId}
      role="region"
      aria-label="Azioni sulla selezione"
      className="sticky bottom-3 z-20 mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-accent/40 bg-surface-elevated px-3 py-2 shadow-pop"
    >
      <span className="text-xs font-medium text-ink">
        {count} {count === 1 ? "selezionato" : "selezionati"}
      </span>
      <div className="flex flex-1 flex-wrap items-center gap-2">{children}</div>
      <button
        type="button"
        onClick={onClear}
        className="text-xs font-medium text-ink-muted underline hover:text-ink"
      >
        Deseleziona
      </button>
    </div>
  );
}
