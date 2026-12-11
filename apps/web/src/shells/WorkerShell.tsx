import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { APP_NAME, type AccessStatus } from "@sapa/shared";
import {
  AlertTriangle,
  Award,
  BookOpen,
  FileWarning,
  Home,
  LayoutDashboard,
  Lock,
  SlidersHorizontal,
  WifiOff,
} from "lucide-react";
import {
  getLastOfficerMyhsseId,
  IS_DEMO_SIM_ENABLED,
  useCurrentUser,
  useDemoSwitch,
  useLogout,
  useSimState,
  useZones,
  type PublicUser,
} from "../lib/api";
import { isEmbedded } from "../lib/demoIdentity";
import { useOfflineQueueSync } from "../lib/offlineQueue";
import { MotionLockOverlay } from "../components/MotionLockOverlay";
import { SimulatorSheet } from "../components/SimulatorSheet";
import { AppleButton, StatusLabel, ThemeToggle } from "../ui/primitives";

const BLOCKED_PATH = "/worker/blocked";
const STOP_WORK_PATH = "/worker/stop-work";

export interface WorkerTabItem {
  id: "beranda" | "info-k3" | "lapor" | "peringkat" | "stop-work";
  label: string;
  to: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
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
    to: STOP_WORK_PATH,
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
  const { user: fetchedUser } = useCurrentUser(3_000);
  const activeUser = userProp !== undefined ? userProp : fetchedUser;
  const accessStatus: AccessStatus = activeUser?.accessStatus ?? "unverified";
  const isBlocked = accessStatus === "blocked";
  const { pathname } = useLocation();
  const workerPath = pathname.toLowerCase().replace(/\/+$/, "");
  const navigate = useNavigate();
  const logout = useLogout();
  const demoSwitch = useDemoSwitch();
  const { isOnline, pendingCount } = useOfflineQueueSync();
  const { zoneId, isMoving, headsetConnected } = useSimState();
  const { data: zones } = useZones(Boolean(activeUser));
  const currentZone = zones?.find((zone) => zone.id === zoneId);
  const showHeadsetWarning = Boolean(activeUser && headsetConnected && currentZone?.isToolZone);
  const motionLocked = Boolean(activeUser && isMoving && workerPath !== STOP_WORK_PATH);

  const [simOpen, setSimOpen] = useState(false);
  const [lockedNotice, setLockedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (showHeadsetWarning) navigator.vibrate?.([220, 100, 220]);
  }, [showHeadsetWarning]);

  if (isBlocked && workerPath !== BLOCKED_PATH && workerPath !== STOP_WORK_PATH) {
    return <Navigate to={BLOCKED_PATH} replace />;
  }

  const headsetBanner = showHeadsetWarning && (
    <div
      role="alert"
      className="flex items-center justify-center gap-2 rounded-xl bg-[var(--k3-danger-soft)] px-4 py-3 type-subhead font-semibold text-[var(--k3-danger)]"
    >
      <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
      Lepas headset sekarang
    </div>
  );

  return (
    <div
      className="canvas-glow min-h-dvh flex flex-col"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)" }}
    >
      <header
        inert={motionLocked}
        className="apple-chrome sticky top-0 z-30 border-b-[0.5px]"
        style={{ borderColor: "var(--separator)" }}
      >
        <div className="mx-auto flex h-14 max-w-lg items-center justify-between gap-2 px-4">
          <div className="min-w-0">
            <span className="type-headline block leading-none">{APP_NAME}</span>
            {activeUser ? (
              <span
                className="type-caption block truncate mt-0.5"
                style={{ color: "var(--text-secondary)" }}
              >
                {activeUser.name}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <StatusLabel status={accessStatus} compact />
            <ThemeToggle />
            {IS_DEMO_SIM_ENABLED && !isEmbedded() ? (
              <>
                <button
                  type="button"
                  disabled={demoSwitch.isPending}
                  onClick={() => {
                    if (activeUser && activeUser.role !== "worker") {
                      navigate("/dashboard");
                      return;
                    }
                    demoSwitch.mutate(
                      { myhsseId: getLastOfficerMyhsseId() },
                      {
                        onSuccess: () => navigate("/dashboard"),
                      },
                    );
                  }}
                  aria-label="Buka Dashboard K3"
                  title="Buka Dashboard K3"
                  className="apple-pressable inline-flex h-9 items-center gap-1.5 rounded-full px-3 type-footnote font-semibold cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: "var(--fill)",
                    color: "var(--text-primary)",
                  }}
                >
                  <LayoutDashboard className="h-3.5 w-3.5" style={{ color: "var(--tint-primary)" }} />
                  <span>Dashboard</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSimOpen(true)}
                  aria-label="Buka simulator demo"
                  title="Simulator Demo"
                  className="apple-pressable inline-flex h-9 w-9 items-center justify-center rounded-full cursor-pointer"
                  style={{
                    backgroundColor: "var(--fill)",
                    color: "var(--tint-primary)",
                  }}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                </button>
              </>
            ) : null}
          </div>
        </div>
      </header>

      <main inert={motionLocked} className="mx-auto w-full max-w-lg flex-1 px-4 pt-4 pb-28">
        {!motionLocked && showHeadsetWarning && <div className="mb-3">{headsetBanner}</div>}
        {isBlocked && logout.isError && (
          <p role="alert" className="mb-3 type-subhead text-[var(--k3-danger)]">
            Gagal keluar. Periksa koneksi dan coba lagi.
          </p>
        )}
        {(!isOnline || pendingCount > 0) && (
          <div role="status" className="mb-3 mt-1 flex items-center gap-1.5 type-footnote font-semibold text-[var(--k3-warn)]">
            {!isOnline && <WifiOff aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />}
            <span>
              {!isOnline && "Offline"}
              {!isOnline && pendingCount > 0 && " · "}
              {pendingCount > 0 && `${pendingCount} dalam antrean`}
            </span>
          </div>
        )}
        {children ?? <Outlet />}
      </main>

      {lockedNotice && !motionLocked ? (
        <div
          role="status"
          className="fixed inset-x-0 bottom-20 z-30 mx-auto max-w-md px-4"
        >
          <div
            className="apple-material flex items-center justify-between gap-2 rounded-2xl px-4 py-3 type-footnote"
            style={{ color: "var(--text-primary)" }}
          >
            <span className="flex items-center gap-2">
              <Lock className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--k3-warn)" }} />
              <span>{lockedNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => setLockedNotice(null)}
              className="type-footnote font-semibold cursor-pointer"
              style={{ color: "var(--tint-primary)" }}
            >
              Tutup
            </button>
          </div>
        </div>
      ) : null}

      <nav
        inert={motionLocked}
        aria-label="Navigasi Pekerja SAPA"
        className="apple-chrome fixed inset-x-0 bottom-0 z-30 border-t-[0.5px]"
        style={{
          borderColor: "var(--separator)",
          paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))",
        }}
      >
        {isBlocked ? (
          <div className="mx-auto grid max-w-lg grid-cols-3 items-center gap-1 px-2 pt-1.5 text-center">
            <NavLink to={BLOCKED_PATH} end className="apple-pressable rounded-xl px-1 py-3 type-subhead font-semibold text-[var(--tint-primary)]">
              Blokir &amp; banding
            </NavLink>
            <NavLink to={STOP_WORK_PATH} end className="apple-pressable rounded-xl px-1 py-3 type-subhead font-semibold text-[var(--k3-danger)]">
              Stop Work
            </NavLink>
            <AppleButton
              variant="ghost"
              size="sm"
              loading={logout.isPending}
              onClick={() => logout.mutate(undefined, { onSuccess: () => navigate("/login", { replace: true }) })}
            >
              Keluar
            </AppleButton>
          </div>
        ) : (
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
                  aria-label={`${tab.label} (terkunci)`}
                  title={reason}
                  onClick={() => setLockedNotice(reason)}
                  className="relative flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 px-1 text-[0.625rem] font-medium opacity-45 cursor-not-allowed"
                  style={{ color: "var(--text-tertiary)" }}
                >
                  <span className="relative">
                    <Icon className="h-6 w-6" strokeWidth={1.8} />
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
                className="apple-pressable flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 px-1 text-[0.625rem] font-medium transition-colors"
                style={({ isActive }) => ({
                  color: isActive ? "var(--tint-primary)" : "var(--text-tertiary)",
                  backgroundColor: "transparent",
                })}
              >
                {({ isActive }) => (
                  <>
                    <Icon className="h-6 w-6" strokeWidth={isActive ? 2.4 : 1.8} />
                    <span className="truncate max-w-full">{tab.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </div>
        )}
      </nav>

      <MotionLockOverlay locked={motionLocked} onOpenSimulator={() => setSimOpen(true)}>
        {headsetBanner}
      </MotionLockOverlay>

      {IS_DEMO_SIM_ENABLED && !isEmbedded() ? (
        <SimulatorSheet
          open={simOpen}
          onOpenChange={setSimOpen}
          onSwitchSuccess={onSwitchAccount}
        />
      ) : null}
    </div>
  );
}
