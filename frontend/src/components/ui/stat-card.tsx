import type { ReactNode } from "react";

import { cn } from "../../lib/cn";

const tones = {
  neutral: "text-ink",
  accent: "text-accent",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
} as const;

export type StatTone = keyof typeof tones;

/** KPI compatto: etichetta, valore grande, nota e eventuale footer/azione. */
export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "neutral",
  footer,
  testId,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: StatTone;
  footer?: ReactNode;
  testId?: string;
}) {
  return (
    <section
      data-testid={testId}
      className="relative overflow-hidden rounded-xl border border-line bg-surface p-4 shadow-card sm:p-5"
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute inset-x-0 top-0 h-px opacity-70",
          tone === "success" && "bg-gradient-to-r from-transparent via-success to-transparent",
          tone === "danger" && "bg-gradient-to-r from-transparent via-danger to-transparent",
          tone === "warning" && "bg-gradient-to-r from-transparent via-warning to-transparent",
          tone === "accent" && "bg-gradient-to-r from-transparent via-accent to-transparent",
          tone === "neutral" && "bg-gradient-to-r from-transparent via-line-strong to-transparent",
        )}
      />
      <p className="flex items-center gap-1.5 text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-ink-faint">
        {icon ? <span className="text-ink-faint">{icon}</span> : null}
        {label}
      </p>
      <p
        className={cn(
          "mt-2 text-3xl font-semibold leading-none tabular-nums tracking-tight",
          tones[tone],
        )}
      >
        {value}
      </p>
      {hint ? <p className="mt-2 text-xs text-ink-muted">{hint}</p> : null}
      {footer ? <div className="mt-3">{footer}</div> : null}
    </section>
  );
}
