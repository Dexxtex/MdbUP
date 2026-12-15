import {
  Suspense,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type RefObject,
  type SVGProps,
} from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useLogout } from "../hooks/mutations";
import { useDashboard, useSession, useSources, useSystemStatus } from "../hooks/queries";
import { Button } from "../components/ui/primitives";
import { HealthCluster } from "../components/ui/health-cluster";
import { CommandPalette } from "../components/ui/command-palette";
import { Kbd } from "../components/ui/kbd";
import { QuickSyncMenu } from "../components/ui/quick-sync-menu";
import { ThemeToggle } from "../components/ui/theme-toggle";
import {
  IconActivity,
  IconBuilding,
  IconChevronLeft,
  IconChevronRight,
  IconFilter,
  IconGrid,
  IconHelp,
  IconLayers,
  IconLink,
  IconLogoMark,
  IconLogout,
  IconMenu,
  IconRefresh,
  IconSearch,
  IconServer,
  IconSettings,
  IconX,
} from "../components/ui/icons";
import { useCountry } from "./country-context";
import { cn } from "../lib/cn";
import { withCountry } from "../lib/country-url";
import { countryName } from "../lib/countries";
import { formatDateTime } from "../lib/format";
import { deriveHealth } from "../lib/health";

const SIDEBAR_STORAGE_KEY = "mdbup-sidebar-collapsed";
const APP_VERSION_FALLBACK = "—";

interface NavItem {
  to: string;
  label: string;
  end: boolean;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  testId: string;
  /** Prefissi di percorso che tengono accesa la voce (es. binding sotto collezioni). */
  match?: readonly string[];
}

const navigation: NavItem[] = [
  { to: "/app", label: "Dashboard", end: true, icon: IconGrid, testId: "nav-dashboard" },
  {
    to: "/app/catalog-changes",
    label: "Cambi Catalogo",
    end: false,
    icon: IconRefresh,
    testId: "nav-catalog-changes",
  },
  {
    to: "/app/providers",
    label: "Provider",
    end: false,
    icon: IconBuilding,
    testId: "nav-providers",
  },
  {
    to: "/app/collections",
    label: "Collezioni & Binding",
    end: false,
    icon: IconLayers,
    testId: "nav-collections",
    match: ["/app/collections", "/app/bindings"],
  },
  {
    to: "/app/rules",
    label: "Regole & Filtri",
    end: false,
    icon: IconFilter,
    testId: "nav-rules",
  },
  {
    to: "/app/sources",
    label: "Sorgenti",
    end: false,
    icon: IconServer,
    testId: "nav-sources",
  },
  {
    to: "/app/runs",
    label: "Run & Jobs",
    end: false,
    icon: IconActivity,
    testId: "nav-runs",
  },
  {
    to: "/app/settings",
    label: "Impostazioni",
    end: false,
    icon: IconSettings,
    testId: "nav-settings",
  },
  {
    to: "/app/help",
    label: "Guida",
    end: false,
    icon: IconHelp,
    testId: "nav-help",
  },
];

function isNavItemActive(item: NavItem, pathname: string): boolean {
  if (item.end) return pathname === item.to;
  return (item.match ?? [item.to]).some((prefix) => pathname.startsWith(prefix));
}

/** Titolo della sezione mostrato nella topbar (breadcrumb CONTROL PLANE / …). */
function currentSection(pathname: string): string {
  return navigation.find((item) => isNavItemActive(item, pathname))?.label ?? "Dashboard";
}

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function storeCollapsed(value: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(value));
  } catch {
    // Preferenza non persistita: la sidebar resta usabile.
  }
}

function BrandMark({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#2563EB] to-[#3B82F6] text-white shadow-[0_8px_22px_-10px_rgb(37_99_235/0.9)]">
        <IconLogoMark width={20} height={20} />
      </span>
      <span className={cn("min-w-0", collapsed && "sr-only")}>
        <span className="block text-[1.02rem] font-semibold leading-tight tracking-tight text-ink">
          MdbUP
        </span>
        <span className="block text-[0.62rem] font-medium uppercase tracking-[0.16em] text-ink-faint">
          Control plane
        </span>
      </span>
    </span>
  );
}

function NavItems({
  collapsed,
  onNavigate,
  firstLinkRef,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
  firstLinkRef?: RefObject<HTMLAnchorElement>;
}) {
  const { country } = useCountry();
  const { pathname } = useLocation();
  return (
    <ul className="space-y-1">
      {navigation.map((item, index) => {
        const Icon = item.icon;
        const active = isNavItemActive(item, pathname);
        return (
          <li key={item.to}>
            <NavLink
              to={withCountry(item.to, country)}
              end={item.end}
              onClick={onNavigate}
              ref={index === 0 ? firstLinkRef : undefined}
              data-testid={item.testId}
              title={collapsed ? item.label : undefined}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex min-h-9 items-center gap-3 rounded-lg px-3 text-[0.82rem] font-medium transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                collapsed && "justify-center px-0",
                active
                  ? "bg-accent-soft text-accent-on-soft shadow-[inset_2px_0_0_0_rgb(59_130_246)]"
                  : "text-ink-muted hover:bg-surface-muted hover:text-ink",
              )}
            >
              <Icon className="shrink-0" />
              <span className={cn("truncate", collapsed && "sr-only")}>{item.label}</span>
            </NavLink>
          </li>
        );
      })}
    </ul>
  );
}

/** Timestamp del footer nel fuso dell'app (Europe/Rome), come il resto della UI. */
function lastUpdateLabel(timestamp: number | undefined): string {
  if (!timestamp) return "—";
  return formatDateTime(new Date(timestamp).toISOString());
}

function StatusDot({ state }: { state: "ok" | "degraded" | "error" | "unknown" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "h-1.5 w-1.5 rounded-full",
        state === "ok" && "bg-success shadow-[0_0_8px_rgb(16_185_129/0.8)]",
        state === "degraded" && "bg-warning",
        state === "error" && "bg-danger",
        state === "unknown" && "bg-ink-faint",
      )}
    />
  );
}

export function AppLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const session = useSession();
  const systemStatus = useSystemStatus();
  const sources = useSources();
  const dashboard = useDashboard();
  const { country } = useCountry();
  const logout = useLogout();
  const mainRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const firstDrawerLinkRef = useRef<HTMLAnchorElement>(null);
  const mobileDrawerRef = useRef<HTMLElement>(null);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((current) => !current);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    // Focus the main region for screen readers, but do not let the browser
    // scroll the focused element under the sticky header; reset to the top.
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    mainRef.current?.focus({ preventScroll: true });
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (mobileOpen) firstDrawerLinkRef.current?.focus();
  }, [mobileOpen]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
        menuButtonRef.current?.focus();
        return;
      }
      if (event.key !== "Tab") return;
      const container = mobileDrawerRef.current;
      if (!container) return;
      const focusables = container.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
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
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    storeCollapsed(next);
  };

  const onLogout = async () => {
    try {
      await logout.mutateAsync();
    } finally {
      navigate("/login", { replace: true });
    }
  };

  const pendingApprovals = systemStatus.data?.pending_approvals ?? 0;
  const section = currentSection(location.pathname);
  const version =
    typeof systemStatus.data?.version === "string" && systemStatus.data.version
      ? systemStatus.data.version
      : APP_VERSION_FALLBACK;
  const healthItems = deriveHealth({
    apiState: session.isSuccess ? "ok" : session.isError ? "error" : "unknown",
    status: systemStatus.data ?? null,
    sources: dashboard.data?.sources,
    sourceRows: (sources.data ?? []).map((source) => ({
      key: source.key,
      status: source.status,
      status_message: source.status_message,
    })),
  });
  const mdblistState = healthItems.find((item) => item.key === "mdblist")?.state ?? "unknown";
  const mdblistLabel =
    mdblistState === "ok"
      ? "MDBList v2 OK"
      : mdblistState === "error"
        ? "MDBList non disponibile"
        : mdblistState === "degraded"
          ? "MDBList degradato"
          : "MDBList da verificare";
  const lastUpdate = dashboard.dataUpdatedAt || undefined;

  return (
    <div className="min-h-screen bg-page">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-surface focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-accent focus:shadow-pop"
      >
        Vai al contenuto
      </a>

      <div className="flex min-h-screen">
        <aside
          className={cn(
            "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-line bg-sidebar lg:flex",
            collapsed ? "w-[4.75rem]" : "w-60",
          )}
        >
          <div
            className={cn(
              "flex h-16 items-center border-b border-line px-4",
              collapsed && "justify-center px-0",
            )}
          >
            <BrandMark collapsed={collapsed} />
            {!collapsed ? (
              <span className="ml-auto rounded border border-line bg-surface-inset px-1.5 py-0.5 text-[0.58rem] font-semibold tabular-nums text-ink-faint">
                v{version}
              </span>
            ) : null}
          </div>

          <nav
            aria-label="Navigazione principale"
            data-testid="app-nav"
            className="flex-1 overflow-y-auto p-3"
          >
            <NavItems collapsed={collapsed} />
          </nav>

          <div className="border-t border-line p-3">
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-pressed={collapsed}
              aria-label="Comprimi o espandi la barra laterale"
              title={collapsed ? "Espandi" : "Comprimi"}
              className={cn(
                "flex min-h-9 w-full items-center gap-2 rounded-lg px-3 text-xs font-medium text-ink-muted hover:bg-surface-muted hover:text-ink",
                collapsed && "justify-center px-0",
              )}
            >
              {collapsed ? <IconChevronRight /> : <IconChevronLeft />}
              <span className={cn(collapsed && "sr-only")}>
                {collapsed ? "Espandi" : "Comprimi"}
              </span>
            </button>
          </div>
        </aside>

        {mobileOpen ? (
          <div className="fixed inset-0 z-40 lg:hidden">
            <button
              type="button"
              aria-label="Chiudi il menu"
              className="absolute inset-0 bg-black/70 backdrop-blur-sm"
              onClick={() => setMobileOpen(false)}
            />
            <aside
              ref={mobileDrawerRef}
              id="app-nav-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Navigazione principale"
              className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-line bg-sidebar shadow-pop"
            >
              <div className="flex h-16 items-center justify-between border-b border-line px-4">
                <BrandMark />
                <button
                  type="button"
                  aria-label="Chiudi il menu"
                  className="rounded-md p-2 text-ink-muted hover:bg-surface-muted hover:text-ink"
                  onClick={() => {
                    setMobileOpen(false);
                    menuButtonRef.current?.focus();
                  }}
                >
                  <IconX />
                </button>
              </div>
              <nav aria-label="Navigazione principale" className="flex-1 overflow-y-auto p-3">
                <NavItems
                  collapsed={false}
                  firstLinkRef={firstDrawerLinkRef}
                  onNavigate={() => setMobileOpen(false)}
                />
              </nav>
              <div className="space-y-2 border-t border-line p-3">
                <p className="truncate text-xs text-ink-muted">{session.data?.user.email}</p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onClick={onLogout}
                  busy={logout.isPending}
                >
                  <IconLogout />
                  Esci
                </Button>
              </div>
            </aside>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-line bg-page/85 backdrop-blur">
            <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
              <button
                ref={menuButtonRef}
                type="button"
                aria-label="Apri il menu"
                aria-expanded={mobileOpen}
                aria-controls="app-nav-drawer"
                onClick={() => setMobileOpen(true)}
                className="rounded-lg border border-line bg-surface p-2 text-ink-muted hover:text-ink lg:hidden"
              >
                <IconMenu />
              </button>

              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 whitespace-nowrap text-[0.62rem] font-semibold uppercase tracking-[0.18em] text-ink-faint">
                  <span className="text-ink-muted">Control plane</span>
                  <span aria-hidden="true">/</span>
                </p>
                <p className="mt-0.5 truncate text-[0.98rem] font-semibold tracking-tight text-ink">
                  {section}
                </p>
              </div>

              <button
                type="button"
                data-testid="global-search-trigger"
                onClick={() => setPaletteOpen(true)}
                className="hidden h-9 min-w-56 items-center gap-2 rounded-lg border border-line bg-surface-inset px-3 text-xs text-ink-muted hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent md:inline-flex"
              >
                <IconSearch />
                <span className="flex-1 text-left">Cerca…</span>
                <Kbd>Ctrl K</Kbd>
              </button>

              <QuickSyncMenu />

              <HealthCluster className="hidden lg:flex" />

              <NavLink
                to="/app/runs?status=AWAITING_APPROVAL"
                data-testid="pending-approvals"
                title="Run in attesa di approvazione"
                className={cn(
                  "relative inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold tabular-nums",
                  pendingApprovals > 0
                    ? "border-warning/50 bg-warning-soft text-warning"
                    : "border-line bg-surface-elevated text-ink-muted hover:text-ink",
                )}
              >
                <IconActivity />
                <span>{pendingApprovals}</span>
                <span className="hidden xl:inline" aria-hidden="true">
                  {" "}
                  da approvare
                </span>
                <span className="sr-only"> run da approvare</span>
              </NavLink>

              <ThemeToggle />

              <div className="hidden items-center gap-2 border-l border-line pl-3 md:flex">
                <span className="max-w-[11rem] truncate text-xs text-ink-muted">
                  {session.data?.user.email}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onLogout}
                  busy={logout.isPending}
                  aria-label="Esci"
                >
                  <IconLogout />
                  <span className="hidden lg:inline">Esci</span>
                </Button>
              </div>
            </div>
          </header>

          <main
            id="main"
            ref={mainRef}
            tabIndex={-1}
            className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8"
          >
            <div aria-live="polite" className="sr-only">
              {section}
            </div>
            <Suspense
              fallback={
                <div className="py-10 text-center text-sm text-ink-muted">Caricamento…</div>
              }
            >
              <Outlet />
            </Suspense>
          </main>

          <footer className="border-t border-line">
            <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-[0.68rem] text-ink-faint sm:px-6 lg:px-8">
              <span className="font-medium text-ink-muted">MdbUP v{version}</span>
              <span aria-hidden="true">·</span>
              <span
                className="inline-flex items-center gap-1.5"
                title="Stato della API MDBList v2 dedotto dai controlli del sistema"
              >
                <StatusDot state={mdblistState} />
                {mdblistLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span
                title="Dati di disponibilità: TMDb (powered by JustWatch). This product uses the TMDB API but is not endorsed or certified by TMDB."
                className="inline-flex items-center gap-1.5"
              >
                <IconLink />
                TMDb &amp; JustWatch · {country ? countryName(country) : "Italia"}
              </span>
              <span aria-hidden="true">·</span>
              <span>Ultimo aggiornamento: {lastUpdateLabel(lastUpdate)}</span>
              <span className="ml-auto hidden text-[0.62rem] text-ink-faint xl:inline">
                This product uses the TMDB API but is not endorsed or certified by TMDB.
              </span>
            </div>
          </footer>
        </div>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}
