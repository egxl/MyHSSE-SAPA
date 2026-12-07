import { useState, type ReactNode } from "react";
import { Outlet } from "react-router-dom";
import { APP_NAME } from "@sapa/shared";
import { Check, RotateCcw, ShieldCheck, SlidersHorizontal } from "lucide-react";
import {
  IS_DEMO_SIM_ENABLED,
  useCurrentUser,
  useDemoReset,
  useDemoSwitch,
} from "../lib/api";
import { DEMO_ACCOUNTS, SimulatorSheet } from "../components/SimulatorSheet";
import { AppleButton, StatusPill, ThemeToggle } from "../ui/primitives";

export interface DashboardShellProps {
  children?: ReactNode;
  onSwitchAccount?: (myhsseId: string) => void;
}

/**
 * Desktop & tablet operations shell for Gate Officers, Tim HSSE, and Safety Committee.
 */
export function DashboardShell({ children, onSwitchAccount }: DashboardShellProps) {
  const { user } = useCurrentUser();
  const demoSwitch = useDemoSwitch();
  const demoReset = useDemoReset();
  const [simOpen, setSimOpen] = useState(false);
  const [justReset, setJustReset] = useState(false);

  const handleResetDemo = () => {
    demoReset.mutate(undefined, {
      onSuccess: () => {
        setJustReset(true);
        window.setTimeout(() => setJustReset(false), 2500);
      },
    });
  };

  return (
    <div
      className="min-h-dvh flex flex-col"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)" }}
    >
      <header
        className="apple-chrome sticky top-0 z-30 border-b"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: "var(--tint-primary)",
                color: "var(--text-on-tint)",
              }}
            >
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h1 className="apple-display truncate text-sm font-bold sm:text-base">
                {APP_NAME} · Dashboard K3 | Terminal Petikemas
              </h1>
              {user ? (
                <div className="mt-0.5 flex items-center gap-2 text-xs">
                  <span style={{ color: "var(--text-secondary)" }}>
                    {user.name} ({user.myhsseId})
                  </span>
                  <StatusPill status={user.accessStatus} size="sm" />
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {IS_DEMO_SIM_ENABLED ? (
              <>
                <div
                  role="group"
                  aria-label="Demo role switcher"
                  className="inline-flex items-center rounded-xl p-1 gap-1"
                  style={{
                    backgroundColor: "var(--bg-surface-secondary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  {DEMO_ACCOUNTS.map((account) => {
                    const isActive = user?.myhsseId === account.myhsseId;
                    return (
                      <button
                        key={account.myhsseId}
                        type="button"
                        disabled={demoSwitch.isPending}
                        onClick={() =>
                          demoSwitch.mutate(
                            { myhsseId: account.myhsseId },
                            {
                              onSuccess: () => onSwitchAccount?.(account.myhsseId),
                            },
                          )
                        }
                        className="apple-pressable rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer disabled:opacity-60"
                        style={{
                          backgroundColor: isActive
                            ? "var(--tint-primary)"
                            : "transparent",
                          color: isActive
                            ? "var(--text-on-tint)"
                            : "var(--text-secondary)",
                        }}
                      >
                        {account.roleLabel}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setSimOpen(true)}
                  aria-label="Buka simulator preset AI"
                  title="Preset AI & Simulator"
                  className="apple-pressable inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold cursor-pointer"
                  style={{
                    backgroundColor: "var(--tint-primary-soft)",
                    color: "var(--tint-primary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Simulator</span>
                </button>

                <AppleButton
                  variant="secondary"
                  size="sm"
                  loading={demoReset.isPending}
                  onClick={handleResetDemo}
                >
                  {justReset ? (
                    <>
                      <Check className="h-3.5 w-3.5" style={{ color: "var(--k3-safe)" }} />
                      <span>Direset</span>
                    </>
                  ) : (
                    <>
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Reset Demo</span>
                    </>
                  )}
                </AppleButton>
              </>
            ) : null}

            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {children ?? <Outlet />}
      </main>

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
