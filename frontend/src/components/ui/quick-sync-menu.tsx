import { useEffect, useRef, useState } from "react";

import { useStartRun } from "../../hooks/mutations";
import { useBindings } from "../../hooks/queries";
import { bindingCollectionName } from "../../lib/collections";
import { cn } from "../../lib/cn";
import { IconPlay, IconRefresh } from "./icons";
import { useToast } from "./toast";

/**
 * Pulsante rapido della topbar: elenca i binding attivi e avvia un dry-run a
 * un click, senza cambiare pagina. Il run completo resta nel pannello del
 * binding (Anteprima & Sync).
 */
export function QuickSyncMenu() {
  const [open, setOpen] = useState(false);
  // Il menu è chiuso per default: non serve scaricare i binding su ogni route.
  const bindings = useBindings({}, { enabled: open });
  const startRun = useStartRun();
  const toast = useToast();
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const enabled = (bindings.data ?? []).filter((binding) => binding.enabled);

  const runNow = (bindingId: string, name: string) => {
    startRun.mutate(
      { bindingId, dryRun: true },
      {
        onSuccess: () =>
          toast.notify({ tone: "success", title: `Dry-run avviato: ${name}` }),
        onError: (error) =>
          toast.notify({
            tone: "error",
            title: "Sync non avviata",
            description: error instanceof Error ? error.message : undefined,
          }),
      },
    );
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        data-testid="quick-sync"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        title="Sync rapida (dry-run)"
        className={cn(
          "inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-surface-elevated px-3 text-xs font-semibold text-ink hover:border-line-strong hover:bg-surface-muted",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        )}
      >
        <IconRefresh />
        <span className="hidden lg:inline">Sync</span>
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="Avvia dry-run su un binding"
          className="absolute right-0 z-40 mt-1 w-72 rounded-md border border-line bg-surface-elevated p-1 shadow-pop"
        >
          {bindings.isPending ? (
            <p className="px-3 py-2 text-xs text-ink-muted">Caricamento binding…</p>
          ) : enabled.length === 0 ? (
            <p className="px-3 py-2 text-xs text-ink-muted">
              Nessun binding attivo: abilita un binding per la sync rapida.
            </p>
          ) : (
            enabled.map((binding) => (
              <button
                key={binding.id}
                type="button"
                role="menuitem"
                data-testid={`quick-sync-${binding.id}`}
                disabled={startRun.isPending}
                onClick={() => runNow(binding.id, bindingCollectionName(binding))}
                className="flex min-h-9 w-full items-center gap-2 rounded px-3 py-1.5 text-left text-xs text-ink hover:bg-surface-muted disabled:opacity-50"
              >
                <span className="text-accent">
                  <IconPlay />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {bindingCollectionName(binding)}
                  </span>
                  <span className="block truncate text-ink-muted">
                    {binding.target?.name ?? binding.target_id.slice(0, 8)} · dry-run
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
