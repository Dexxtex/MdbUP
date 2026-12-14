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
      className="rounded-xl border border-line bg-surface p-4 shadow-card"
    >
      <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-ink-muted">
        {icon ? <span className="text-ink-faint">{icon}</span> : null}
        {label}
      </p>
      <p className={cn("mt-1.5 text-2xl font-semibold tabular-nums tracking-tight", tones[tone])}>
        {value}
      </p>
      {hint ? <p className="mt-1 text-xs text-ink-muted">{hint}</p> : null}
      {footer ? <div className="mt-2">{footer}</div> : null}
    </section>
  );
}
