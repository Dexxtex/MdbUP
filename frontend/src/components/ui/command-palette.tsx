import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";

import type { Binding, Collection, Provider } from "../../api/types";
import { cn } from "../../lib/cn";
import { Kbd } from "./kbd";
import { IconArrowRight, IconSearch } from "./icons";

interface PaletteEntry {
  id: string;
  group: "Pagine" | "Azioni" | "Collezioni" | "Binding" | "Provider";
  label: string;
  hint?: string;
  /** Testo extra per la ricerca (slug, provider, target…). */
  keywords?: string;
  run: () => void;
}

/**
 * Palette dei comandi (⌘/Ctrl+K): navigazione, azioni rapide e entità già in
 * cache (collezioni, binding, provider). Nessuna chiamata di rete propria: se
 * una lista non è in cache, semplicemente non compare.
 */
export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listboxId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (!open) return;
    restoreFocusRef.current = document.activeElement as HTMLElement | null;
    setQuery("");
    setActive(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      window.clearTimeout(timer);
      restoreFocusRef.current?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onOpenChange(false);
        return;
      }
      if (event.key !== "Tab") return;
      const container = dialogRef.current;
      if (!container) return;
      const focusables = container.querySelectorAll<HTMLElement>(
        'input:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const entries = useMemo<PaletteEntry[]>(() => {
    if (!open) return [];
    const go = (to: string) => () => {
      onOpenChange(false);
      navigate(to);
    };
    const base: PaletteEntry[] = [
      { id: "page:dashboard", group: "Pagine", label: "Dashboard", run: go("/app") },
      { id: "page:collections", group: "Pagine", label: "Collezioni", run: go("/app/collections") },
      { id: "page:bindings", group: "Pagine", label: "Binding MDBList", run: go("/app/bindings") },
      { id: "page:rules", group: "Pagine", label: "Regole & Filtri", run: go("/app/rules") },
      { id: "page:sources", group: "Pagine", label: "Esplora Sorgenti", run: go("/app/sources") },
      { id: "page:providers", group: "Pagine", label: "Provider", run: go("/app/providers") },
      { id: "page:runs", group: "Pagine", label: "Storico Sync", run: go("/app/runs") },
      { id: "page:changes", group: "Pagine", label: "Cambi Catalogo", run: go("/app/catalog-changes") },
      { id: "page:settings", group: "Pagine", label: "Impostazioni", run: go("/app/settings") },
      { id: "page:help", group: "Pagine", label: "Guida", run: go("/app/help") },
      {
        id: "action:new-binding",
        group: "Azioni",
        label: "Nuovo binding MDBList",
        keywords: "crea wizard",
        run: go("/app/bindings/new"),
      },
      {
        id: "action:new-collection",
        group: "Azioni",
        label: "Nuova collezione",
        keywords: "crea provider tmdb justwatch",
        run: go("/app/collections/new"),
      },
      {
        id: "action:new-static",
        group: "Azioni",
        label: "Nuova collezione statica",
        keywords: "crea manuale lista",
        run: go("/app/collections/new?source=static"),
      },
      {
        id: "action:new-provider",
        group: "Azioni",
        label: "Aggiungi provider",
        run: go("/app/providers"),
      },
    ];

    const collections = new Map<string, Collection>();
    for (const query of queryClient.getQueryCache().findAll({ queryKey: ["collections"] })) {
      const data = query.state.data as { items?: Collection[] } | Collection[] | undefined;
      const items = Array.isArray(data) ? data : data?.items;
      for (const item of items ?? []) collections.set(item.id, item);
    }
    const collectionEntries: PaletteEntry[] = [...collections.values()].map((collection) => ({
      id: `collection:${collection.id}`,
      group: "Collezioni",
      label: collection.name,
      hint: `${collection.source_label ?? collection.source_key ?? ""} · ${
        collection.media_type === "MOVIE" ? "Film" : "Serie"
      }`,
      keywords: `${collection.slug} ${collection.provider_name ?? ""}`,
      run: go(`/app/collections/${collection.id}`),
    }));

    const bindings: Binding[] = [];
    for (const query of queryClient.getQueryCache().findAll({ queryKey: ["bindings"] })) {
      const data = query.state.data as Binding[] | undefined;
      if (Array.isArray(data)) bindings.push(...data);
    }
    const bindingEntries: PaletteEntry[] = bindings.map((binding) => ({
      id: `binding:${binding.id}`,
      group: "Binding",
      label: bindingCollectionName(binding),
      hint: `${binding.mode} · ${binding.enabled ? "attivo" : "in pausa"} → ${bindingTargetName(
        binding,
      )}`,
      keywords: `${binding.target?.name ?? ""} ${binding.collection?.provider_name ?? ""}`,
      run: go("/app/bindings"),
    }));

    const providers = new Map<string, Provider>();
    for (const query of queryClient.getQueryCache().findAll({ queryKey: ["providers"] })) {
      const data = query.state.data as Provider[] | undefined;
      if (Array.isArray(data)) {
        for (const provider of data) {
          if (provider && typeof provider === "object" && "id" in provider) {
            providers.set(provider.id, provider);
          }
        }
      }
    }
    const providerEntries: PaletteEntry[] = [...providers.values()].map((provider) => ({
      id: `provider:${provider.id}`,
      group: "Provider",
      label: provider.name,
      hint: provider.kind,
      keywords: provider.slug,
      run: go("/app/providers"),
    }));

    return [
      ...base.filter((entry) => entry.group === "Pagine"),
      ...base.filter((entry) => entry.group === "Azioni"),
      ...collectionEntries,
      ...bindingEntries,
      ...providerEntries,
    ];
  }, [open, queryClient, navigate, onOpenChange]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return entries.slice(0, 12);
    return entries
      .filter((entry) =>
        `${entry.label} ${entry.hint ?? ""} ${entry.keywords ?? ""}`
          .toLowerCase()
          .includes(needle),
      )
      .slice(0, 20);
  }, [entries, query]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  if (!open) return null;

  function choose(entry: PaletteEntry | undefined) {
    if (!entry) return;
    entry.run();
  }

  return (
    <div
      data-testid="command-palette"
      className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[12vh]"
    >
      <button
        type="button"
        aria-label="Chiudi la ricerca"
        tabIndex={-1}
        className="absolute inset-0 bg-black/60 backdrop-blur-[1px]"
        onClick={() => onOpenChange(false)}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Ricerca globale e comandi"
        className="relative z-10 w-full max-w-xl overflow-hidden rounded-xl border border-line bg-surface shadow-pop"
      >
        <div className="flex items-center gap-2 border-b border-line px-4">
          <span className="text-ink-faint">
            <IconSearch />
          </span>
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActive((current) => (visible.length ? (current + 1) % visible.length : 0));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setActive((current) =>
                  visible.length ? (current - 1 + visible.length) % visible.length : 0,
                );
              } else if (event.key === "Enter") {
                event.preventDefault();
                choose(visible[active]);
              } else if (event.key === "Escape") {
                event.preventDefault();
                onOpenChange(false);
              }
            }}
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-activedescendant={
              visible[active] ? `${listboxId}-option-${active}` : undefined
            }
            aria-autocomplete="list"
            aria-label="Cerca pagine, collezioni, binding o provider"
            placeholder="Vai a… / cerca collezione, binding, provider…"
            className="min-h-12 flex-1 bg-transparent text-sm text-ink placeholder:text-ink-faint focus:outline-none"
          />
          <Kbd>Esc</Kbd>
        </div>
        <ul
          id={listboxId}
          role="listbox"
          aria-label="Risultati"
          className="max-h-80 overflow-y-auto py-1"
        >
          {visible.length === 0 ? (
            <li className="px-4 py-6 text-center text-sm text-ink-muted">Nessun risultato.</li>
          ) : (
            visible.map((entry, index) => (
              <li
                key={entry.id}
                id={`${listboxId}-option-${index}`}
                role="option"
                aria-selected={index === active}
                onMouseEnter={() => setActive(index)}
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(entry);
                }}
                className={cn(
                  "flex cursor-pointer items-center gap-3 px-4 py-2 text-sm",
                  index === active ? "bg-surface-muted text-ink" : "text-ink",
                )}
              >
                <span className="w-20 shrink-0 text-[0.65rem] font-semibold uppercase tracking-wide text-ink-faint">
                  {entry.group}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{entry.label}</span>
                  {entry.hint ? (
                    <span className="block truncate text-xs text-ink-muted">{entry.hint}</span>
                  ) : null}
                </span>
                <span className="text-ink-faint">
                  <IconArrowRight />
                </span>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}

function bindingCollectionName(binding: Binding): string {
  return binding.collection?.name ?? binding.collection_id.slice(0, 8);
}

function bindingTargetName(binding: Binding): string {
  return binding.target?.name ?? binding.target_id.slice(0, 8);
}
