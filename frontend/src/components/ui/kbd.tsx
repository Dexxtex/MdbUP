import type { ReactNode } from "react";

import { cn } from "../../lib/cn";

/** Suggerimento di scorciatoia tastiera, es. ⌘K o G D. */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex min-w-5 items-center justify-center rounded border border-line bg-surface-muted px-1.5 py-0.5 font-mono text-[0.65rem] font-medium text-ink-muted",
        className,
      )}
    >
      {children}
    </kbd>
  );
}
