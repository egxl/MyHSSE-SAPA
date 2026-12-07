import { useState, type ComponentType, type ReactNode } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { APP_NAME, type AccessStatus } from "@sapa/shared";
import {
  AlertTriangle,
  Award,
  BookOpen,
  FileWarning,
  Home,
  Lock,
  SlidersHorizontal,
} from "lucide-react";
import { IS_DEMO_SIM_ENABLED, useCurrentUser, type PublicUser } from "../lib/api";
import { SimulatorSheet } from "../components/SimulatorSheet";
import { StatusPill, ThemeToggle } from "../ui/primitives";

export interface WorkerTabItem {
  id: "beranda" | "info-k3" | "lapor" | "peringkat" | "stop-work";
  label: string;
  to: string;
  icon: ComponentType<{ className?: string }>;
  requiresActiveAccess?: boolean;
}

const DEFAULT_WORKER_TABS: WorkerTabItem[] = [
  { id: "beranda", label: "Beranda", to: "/worker", icon: Home },
  { id: "info-k3", label: "Info K3", to: "/worker/info", icon: BookOpen },
  {
    id: "lapor",
    label: "Lapor",
    to: "/worker/lapor",
    icon: FileWarning,
    requiresActiveAccess: true,
  },
  {
    id: "peringkat",
    label: "Peringkat",
    to: "/worker/peringkat",
    icon: Award,
    requiresActiveAccess: true,
  },
  {
    id: "stop-work",
    label: "Stop Work",
    to: "/worker/stop-work",
    icon: AlertTriangle,
    requiresActiveAccess: true,
  },
];

export interface WorkerShellProps {
  children?: ReactNode;
  user?: PublicUser | null;
  tabs?: WorkerTabItem[];
  onSwitchAccount?: (myhsseId: string) => void;
}

function getLockedMessage(status: AccessStatus): string {
  if (status === "blocked") {
    return "Akses diblokir. Hubungi Tim HSSE untuk pemulihan akses.";
  }
  return "Selesaikan verifikasi & induksi K3 untuk membuka fitur ini.";
}

/**
 * Mobile-first worker shell with sticky translucent Apple HIG header and 5-tab bottom bar.
 */
export function WorkerShell({
  children,
  user: userProp,
  tabs = DEFAULT_WORKER_TABS,
  onSwitchAccount,
}: WorkerShellProps) {
  const { user: fetchedUser } = useCurrentUser();
  const activeUser = userProp !== undefined ? userProp : fetchedUser;
  const accessStatus: AccessStatus = activeUser?.accessStatus ?? "unverified";

  const [simOpen, setSimOpen] = useState(false);
  const [lockedNotice, setLockedNotice] = useState<string | null>(null);

  return (
    <div
      className="min-h-dvh flex flex-col"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)" }}
    >
      <header
        className="apple-chrome sticky top-0 z-30 border-b"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="mx-auto flex h-14 max-w-lg items-center justify-between gap-2 px-4">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold tracking-tight"
              style={{
                backgroundColor: "var(--tint-primary)",
                color: "var(--text-on-tint)",
              }}
            >
              S
            </span>
            <div className="min-w-0">
              <span className="apple-display block text-base font-bold leading-none">
                {APP_NAME}
              </span>
              {activeUser ? (
                <span
                  className="block truncate text-[0.6875rem] leading-tight mt-0.5"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {activeUser.name}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <StatusPill status={accessStatus} size="sm" />
            <ThemeToggle />
            {IS_DEMO_SIM_ENABLED ? (
              <button
                type="button"
                onClick={() => setSimOpen(true)}
                aria-label="Buka simulator demo"
                title="Simulator Demo"
                className="apple-pressable inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: "var(--tint-primary-soft)",
                  color: "var(--tint-primary)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sim</span>
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-lg flex-1 px-4 pt-4 pb-28">
        {children ?? <Outlet />}
      </main>

      {lockedNotice ? (
        <div
          role="status"
          className="fixed inset-x-0 bottom-20 z-30 mx-auto max-w-md px-4"
        >
          <div
            className="apple-glass flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs font-medium"
            style={{ color: "var(--k3-warn)" }}
          >
            <span className="flex items-center gap-2">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>{lockedNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => setLockedNotice(null)}
              className="text-xs font-bold underline cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      ) : null}

      <nav
        aria-label="Navigasi Pekerja SAPA"
        className="apple-chrome fixed inset-x-0 bottom-0 z-30 border-t"
        style={{
          borderColor: "var(--border-subtle)",
          paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))",
        }}
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-1 px-2 pt-1.5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isTabLocked = Boolean(
              tab.requiresActiveAccess && accessStatus !== "active",
            );

            if (isTabLocked) {
              const reason = getLockedMessage(accessStatus);
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-disabled="true"
                  title={reason}
                  onClick={() => setLockedNotice(reason)}
                  className="relative flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 px-1 text-[0.6875rem] font-medium opacity-45 cursor-not-allowed"
                  style={{ color: "var(--text-tertiary)" }}
                >
                  <span className="relative">
                    <Icon className="h-5 w-5" />
                    <Lock
                      aria-hidden="true"
                      className="absolute -right-1.5 -top-1 h-3 w-3 rounded-full p-0.5"
                      style={{
                        backgroundColor: "var(--bg-surface)",
                        color: "var(--k3-warn)",
                      }}
                    />
                  </span>
                  <span className="truncate max-w-full">{tab.label}</span>
                </button>
              );
            }

            return (
              <NavLink
                key={tab.id}
                to={tab.to}
                end={tab.id === "beranda"}
                className={({ isActive }) =>
                  [
                    "apple-pressable flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 px-1 text-[0.6875rem] font-semibold transition-colors",
                    isActive ? "" : "opacity-80",
                  ].join(" ")
                }
                style={({ isActive }) => ({
                  color: isActive ? "var(--tint-primary)" : "var(--text-secondary)",
                  backgroundColor: isActive ? "var(--tint-primary-soft)" : "transparent",
                })}
              >
                <Icon className="h-5 w-5" />
                <span className="truncate max-w-full">{tab.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      {IS_DEMO_SIM_ENABLED ? (
        <SimulatorSheet
          open={simOpen}
          onOpenChange={setSimOpen}
          onSwitchSuccess={onSwitchAccount}
        />
      ) : null}
    </div>
  );
}
