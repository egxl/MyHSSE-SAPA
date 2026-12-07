import { useState, type ReactNode } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import { APP_NAME, type UserRole } from "@sapa/shared";
import { Check, RotateCcw, SlidersHorizontal } from "lucide-react";
import {
  getLastWorkerMyhsseId,
  getPostLoginRoute,
  IS_DEMO_SIM_ENABLED,
  useCurrentUser,
  useDemoReset,
  useDemoSwitch,
} from "../lib/api";
import { SimulatorSheet } from "../components/SimulatorSheet";
import { AppleButton, SegmentedControl, StatusLabel, ThemeToggle } from "../ui/primitives";

const DEMO_ROLE_TABS: Array<{ value: UserRole; label: string; myhsseId?: string }> = [
  { value: "worker", label: "Worker" },
  { value: "gate", label: "Gate", myhsseId: "GATE-01" },
  { value: "hsse", label: "HSSE", myhsseId: "HSSE-01" },
  { value: "safety_committee", label: "Safety Committee", myhsseId: "SC-01" },
];

export interface DashboardShellProps {
  children?: ReactNode;
  onSwitchAccount?: (myhsseId: string) => void;
}

/**
 * Desktop & tablet operations shell for Gate Officers, Tim HSSE, and Safety Committee.
 */
export function DashboardShell({ children, onSwitchAccount }: DashboardShellProps) {
  const navigate = useNavigate();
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
        className="apple-chrome sticky top-0 z-30 border-b-[0.5px]"
        style={{ borderColor: "var(--separator)" }}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-2">
              <h1 className="type-headline truncate">{APP_NAME}</h1>
              <span className="type-footnote" style={{ color: "var(--text-secondary)" }}>
                Dashboard K3 · Terminal Petikemas
              </span>
            </div>
            {user ? (
              <div className="mt-0.5 flex flex-wrap items-center gap-2.5 type-footnote">
                <span style={{ color: "var(--text-secondary)" }}>
                  {user.name} ({user.myhsseId})
                </span>
                <StatusLabel status={user.accessStatus} />
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {IS_DEMO_SIM_ENABLED ? (
              <>
                <SegmentedControl
                  ariaLabel="Demo role switcher"
                  disabled={demoSwitch.isPending}
                  value={user?.role ?? ""}
                  items={DEMO_ROLE_TABS.map((tab) => ({
                    value: tab.value,
                    label: tab.label,
                  }))}
                  onChange={(role) => {
                    if (role === "worker") {
                      if (user?.role === "worker") {
                        if (onSwitchAccount) {
                          onSwitchAccount(user.myhsseId);
                        } else {
                          navigate(getPostLoginRoute(user));
                        }
                        return;
                      }
                      demoSwitch.mutate(
                        { myhsseId: getLastWorkerMyhsseId() },
                        {
                          onSuccess: (data) => {
                            if (onSwitchAccount) {
                              onSwitchAccount(data.user.myhsseId);
                            } else {
                              navigate(getPostLoginRoute(data.user));
                            }
                          },
                        },
                      );
                      return;
                    }
                    const target = DEMO_ROLE_TABS.find((tab) => tab.value === role);
                    if (!target?.myhsseId) return;
                    demoSwitch.mutate(
                      { myhsseId: target.myhsseId },
                      {
                        onSuccess: (data) => onSwitchAccount?.(data.user.myhsseId),
                      },
                    );
                  }}
                />

                <AppleButton
                  variant="secondary"
                  size="sm"
                  onClick={() => setSimOpen(true)}
                  aria-label="Buka simulator preset AI"
                  title="Preset AI & Simulator"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Simulator</span>
                </AppleButton>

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

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <div className="space-y-8">{children ?? <Outlet />}</div>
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
