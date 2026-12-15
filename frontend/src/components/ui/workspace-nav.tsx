import { NavLink } from "react-router-dom";

import { cn } from "../../lib/cn";
import { IconArrowRight, IconLayers, IconLink } from "./icons";

/** Sotto-navigazione del workspace Collezioni & Binding. */
export function WorkspaceNav({ className }: { className?: string }) {
  const items = [
    {
      to: "/app/collections",
      label: "Collezioni dinamiche",
      description: "Regole e snapshot",
      icon: <IconLayers />,
      testId: "workspace-nav-collections",
    },
    {
      to: "/app/bindings",
      label: "Binding MDBList",
      description: "Target, soglie e sync",
      icon: <IconLink />,
      testId: "workspace-nav-bindings",
    },
  ];
  return (
    <nav
      aria-label="Workspace collezioni e binding"
      className={cn(
        "mb-5 flex flex-wrap gap-2 rounded-xl border border-line bg-surface-inset p-1.5",
        className,
      )}
    >
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={false}
          data-testid={item.testId}
          className={({ isActive }) =>
            cn(
              "group flex min-h-10 flex-1 items-center gap-2.5 rounded-lg px-3 text-left text-sm transition-colors sm:flex-none",
              isActive
                ? "border border-accent/30 bg-accent-soft text-accent-on-soft"
                : "border border-transparent text-ink-muted hover:bg-surface-muted hover:text-ink",
            )
          }
        >
          <span className="shrink-0">{item.icon}</span>
          <span className="min-w-0">
            <span className="block truncate font-semibold leading-tight">{item.label}</span>
            <span className="block truncate text-[0.64rem] font-normal text-ink-faint">
              {item.description}
            </span>
          </span>
          <span className="ml-auto opacity-60 transition-transform group-hover:translate-x-0.5">
            <IconArrowRight width={12} height={12} />
          </span>
        </NavLink>
      ))}
    </nav>
  );
}
