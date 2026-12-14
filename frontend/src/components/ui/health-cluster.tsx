import { useDashboard, useSession, useSources, useSystemStatus } from "../../hooks/queries";
import type { HealthState } from "../../api/types";
import { cn } from "../../lib/cn";
import { HEALTH_STATE_LABELS, deriveHealth } from "../../lib/health";

const dotStyles: Record<HealthState, string> = {
  ok: "bg-success shadow-[0_0_8px_rgb(16_185_129/0.8)]",
  degraded: "bg-warning shadow-[0_0_8px_rgb(245_158_11/0.8)]",
  error: "bg-danger shadow-[0_0_8px_rgb(239_68_68/0.8)]",
  unknown: "bg-ink-faint",
};

/** Indicatori della topbar: JustWatch, TMDb, TVDB, MDBList. */
const TOPBAR_KEYS = ["justwatch", "tmdb", "tvdb", "mdblist"] as const;

export function HealthCluster({ className }: { className?: string }) {
  const session = useSession();
  const dashboard = useDashboard();
  const systemStatus = useSystemStatus();
  const sources = useSources();

  const apiState: HealthState = session.isSuccess
    ? "ok"
    : session.isError
      ? "error"
      : "unknown";
  const items = deriveHealth({
    apiState,
    status: systemStatus.data ?? null,
    sources: dashboard.data?.sources,
    sourceRows: (sources.data ?? []).map((source) => ({
      key: source.key,
      status: source.status,
      status_message: source.status_message,
    })),
  });
  const visible = items.filter((item) =>
    (TOPBAR_KEYS as readonly string[]).includes(item.key),
  );

  return (
    <ul
      data-testid="health-cluster"
      aria-label="Stato dei servizi"
      className={cn("flex items-center gap-3.5", className)}
    >
      {visible.map((item) => (
        <li
          key={item.key}
          title={`${item.label}: ${HEALTH_STATE_LABELS[item.state]} — ${item.detail}`}
          className="flex items-center gap-1.5 text-[0.7rem] font-medium text-ink-muted"
        >
          <span
            aria-hidden="true"
            className={cn("h-1.5 w-1.5 rounded-full", dotStyles[item.state])}
          />
          <span className="hidden xl:inline">{item.label}</span>
          <span className="sr-only">
            {item.label}: {HEALTH_STATE_LABELS[item.state]}
          </span>
        </li>
      ))}
    </ul>
  );
}
