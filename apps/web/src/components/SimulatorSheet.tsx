import { useEffect, useRef } from "react";
import { Drawer } from "vaul";
import { useLocation, useNavigate } from "react-router-dom";
import { Check, LogIn, RotateCcw, Shield, UserCheck, X } from "lucide-react";
import type { UserRole } from "@sapa/shared";
import {
  getPostLoginRoute,
  IS_DEMO_SIM_ENABLED,
  useCurrentUser,
  useDemoReset,
  useDemoSwitch,
  useSimState,
  useZoneExit,
  useZonePing,
  useZones,
  type SimAiPreset,
} from "../lib/api";
import { AppleButton, AppleSelect, GlassCard, SectionHeader, StatusLabel } from "../ui/primitives";

export interface DemoAccountOption {
  label: string;
  subtitle: string;
  myhsseId: string;
  role: UserRole;
  roleLabel: string;
}

export const DEMO_ACCOUNTS: DemoAccountOption[] = [
  {
    label: "Joko S. (Worker)",
    subtitle: "TKBM · Koperasi TKBM 1",
    myhsseId: "MH-27-04812",
    role: "worker",
    roleLabel: "Worker",
  },
  {
    label: "Budi Santoso (Worker)",
    subtitle: "PBM · PBM A",
    myhsseId: "MH-27-05104",
    role: "worker",
    roleLabel: "Worker",
  },
  {
    label: "Andi Wijaya (Worker)",
    subtitle: "Sopir Truk · Angkutan B",
    myhsseId: "MH-27-06219",
    role: "worker",
    roleLabel: "Worker",
  },
  {
    label: "Petugas Gate",
    subtitle: "Verifikasi APD Gate 1",
    myhsseId: "GATE-01",
    role: "gate",
    roleLabel: "Gate",
  },
  {
    label: "Tim HSSE",
    subtitle: "Dashboard K3 Terminal",
    myhsseId: "HSSE-01",
    role: "hsse",
    roleLabel: "HSSE",
  },
  {
    myhsseId: "SC-01",
    label: "Safety Committee CSMS",
    subtitle: "Dashboard K3 · Peninjauan banding",
    role: "safety_committee",
    roleLabel: "Safety Committee",
  },
];

const AI_PRESET_OPTIONS: Array<{
  id: SimAiPreset;
  label: string;
  badge: string;
  description: string;
  toneVar: string;
}> = [
  {
    id: "lolos",
    label: "lolos",
    badge: "passed",
    description: "F1/F2a AI >= 0.75 · Semua APD lengkap",
    toneVar: "var(--k3-safe)",
  },
  {
    id: "ragu",
    label: "ragu",
    badge: "review",
    description: "F1/F2a AI 0.45–0.74 · Masuk antrean Petugas Gate",
    toneVar: "var(--k3-warn)",
  },
  {
    id: "tidak_lengkap",
    label: "tidak_lengkap",
    badge: "incomplete",
    description: "F1/F2a AI < 0.45 · Wajib foto ulang APD",
    toneVar: "var(--k3-danger)",
  },
];

export interface SimulatorSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSwitchSuccess?: (myhsseId: string) => void;
}

/**
 * Vaul bottom sheet for switching demo personas and setting F1/F2a AI outcome presets.
 */
export function SimulatorSheet({
  open,
  onOpenChange,
  onSwitchSuccess,
}: SimulatorSheetProps) {
  const { user } = useCurrentUser();
  const location = useLocation();
  const navigate = useNavigate();
  const demoSwitch = useDemoSwitch();
  const demoReset = useDemoReset();
  const {
    preset, setPreset, zoneId, setZoneId, isMoving, setIsMoving,
    headsetConnected, setHeadsetConnected, resetSimState,
  } = useSimState();
  const { data: zones } = useZones(IS_DEMO_SIM_ENABLED && Boolean(user));
  const { mutate: ping } = useZonePing();
  const zoneExit = useZoneExit();
  const lastPing = useRef<string | null>(null);
  const isActive = user?.accessStatus === "active";
  const inToolZone = zones?.some((zone) => zone.id === zoneId && zone.isToolZone) ?? false;
  const openedInOperatingZone = inToolZone && location.pathname !== "/worker/stop-work";

  useEffect(() => {
    if (!IS_DEMO_SIM_ENABLED || !isActive || !zones) {
      lastPing.current = null;
      return;
    }
    const key = JSON.stringify([user.id, zoneId, isMoving, headsetConnected, openedInOperatingZone]);
    if (lastPing.current === key) return;
    lastPing.current = key;
    ping({ zoneId, headsetConnected, openedInOperatingZone });
  }, [user, isActive, zones, zoneId, isMoving, headsetConnected, openedInOperatingZone, ping]);

  if (!IS_DEMO_SIM_ENABLED) {
    return null;
  }

  const handleSelectAccount = (myhsseId: string) => {
    demoSwitch.mutate(
      { myhsseId },
      {
        onSuccess: (data) => {
          onOpenChange(false);
          if (onSwitchSuccess) {
            onSwitchSuccess(myhsseId);
            return;
          }
          const targetRoute = getPostLoginRoute(data.user);
          if (location.pathname !== targetRoute) {
            navigate(targetRoute);
          }
        },
      },
    );
  };

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Drawer.Content
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] max-w-lg flex-col rounded-t-2xl pt-3 outline-none"
          style={{ backgroundColor: "var(--bg-elevated)" }}
        >
          <div
            aria-hidden="true"
            className="mx-auto mb-3 h-1.5 w-9 shrink-0 rounded-full"
            style={{ backgroundColor: "var(--fill-strong)" }}
          />

          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">

          <div className="flex items-start justify-between gap-3">
            <div>
              <Drawer.Title
                className="type-title-3"
                style={{ color: "var(--text-primary)" }}
              >
                Simulator Demo SAPA
              </Drawer.Title>
              <Drawer.Description
                className="mt-0.5 type-footnote"
                style={{ color: "var(--text-secondary)" }}
              >
                Ganti akun, atur hasil AI, atau simulasikan kondisi kerja.
              </Drawer.Description>
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Tutup simulator"
              className="apple-pressable inline-flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
              style={{
                backgroundColor: "var(--fill)",
                color: "var(--text-secondary)",
              }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {user ? (
            <div
              className="mt-4 flex items-center justify-between gap-3 rounded-xl px-4 py-3"
              style={{ backgroundColor: "var(--fill)" }}
            >
              <div className="min-w-0">
                <p
                  className="truncate type-subhead font-semibold"
                  style={{ color: "var(--text-primary)" }}
                >
                  {user.name}
                </p>
                <p className="type-footnote apple-tabular" style={{ color: "var(--text-secondary)" }}>
                  {user.myhsseId} · {user.workerType}
                </p>
              </div>
              <StatusLabel status={user.accessStatus} />
            </div>
          ) : null}

          <section className="mt-5 space-y-3">
            <SectionHeader as="h3">Ganti Akun Demo</SectionHeader>
            {[
              { title: "Aplikasi Pekerja (Mobile)", accounts: DEMO_ACCOUNTS.filter((a) => a.role === "worker") },
              { title: "Dashboard K3 (Petugas & HSSE)", accounts: DEMO_ACCOUNTS.filter((a) => a.role !== "worker") },
            ].map((group) => (
              <div key={group.title} className="space-y-1.5">
                <p className="px-1 type-caption font-semibold uppercase tracking-wide" style={{ color: "var(--text-secondary)" }}>
                  {group.title}
                </p>
                <GlassCard inset style={{ backgroundColor: "var(--fill)" }}>
                  {group.accounts.map((account) => {
                    const isActiveAccount = user?.myhsseId === account.myhsseId;
                    return (
                      <button
                        key={account.myhsseId}
                        type="button"
                        disabled={demoSwitch.isPending || zoneExit.isPending}
                        onClick={() => handleSelectAccount(account.myhsseId)}
                        className="apple-pressable flex w-full items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer disabled:opacity-60"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                            style={{
                              backgroundColor: isActiveAccount ? "var(--tint-primary)" : "var(--bg-surface)",
                              color: isActiveAccount ? "var(--text-on-tint)" : "var(--text-secondary)",
                            }}
                          >
                            {account.myhsseId === "HSSE-01" ? (
                              <Shield className="h-4 w-4" />
                            ) : (
                              <UserCheck className="h-4 w-4" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate type-subhead font-semibold" style={{ color: "var(--text-primary)" }}>
                              {account.label}
                            </p>
                            <p className="truncate type-footnote" style={{ color: "var(--text-secondary)" }}>
                              {account.subtitle} · {account.myhsseId}
                            </p>
                          </div>
                        </div>
                        {isActiveAccount ? (
                          <Check className="h-4 w-4 shrink-0" style={{ color: "var(--tint-primary)" }} />
                        ) : (
                          <span className="type-footnote shrink-0" style={{ color: "var(--text-secondary)" }}>
                            {account.roleLabel}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </GlassCard>
              </div>
            ))}
            {demoSwitch.isError ? (
              <p className="mt-2 type-footnote font-medium" style={{ color: "var(--k3-danger)" }}>
                Gagal beralih akun: {demoSwitch.error.message}
              </p>
            ) : null}
          </section>

          <section className="mt-5">
            <SectionHeader as="h3">Preset Outcome AI (F1 / F2a)</SectionHeader>
            <div className="grid grid-cols-3 gap-2">
              {AI_PRESET_OPTIONS.map((option) => {
                const selected = preset === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setPreset(option.id)}
                    className="apple-pressable flex flex-col items-start rounded-xl p-3 text-left cursor-pointer"
                    style={{
                      backgroundColor: selected ? "var(--segmented-thumb)" : "var(--fill)",
                      boxShadow: selected ? "var(--segmented-thumb-shadow)" : "none",
                    }}
                  >
                    <span
                      className="type-footnote font-bold"
                      style={{ color: selected ? option.toneVar : "var(--text-primary)" }}
                    >
                      {option.label}
                    </span>
                    <span className="mt-0.5 type-caption" style={{ color: "var(--text-secondary)" }}>
                      {option.badge}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 px-1 type-footnote" style={{ color: "var(--text-secondary)" }}>
              {AI_PRESET_OPTIONS.find((item) => item.id === preset)?.description}
            </p>
          </section>

          <section className="mt-5 space-y-2.5">
            <AppleSelect
              label="Zona GPS"
              placement="top"
              value={zoneId}
              options={[
                ...(!zones?.some((zone) => zone.id === zoneId)
                  ? [{ value: zoneId, label: zoneId }]
                  : []),
                ...(zones?.map((zone) => ({ value: zone.id, label: zone.name })) ?? []),
              ]}
              onChange={setZoneId}
              disabled={!zones?.length || zoneExit.isPending}
            />
            <label className="flex min-h-11 items-center justify-between gap-3 rounded-[10px] bg-[var(--fill)] px-3.5 type-subhead font-medium">
              Sedang berjalan/berkendara
              <input
                type="checkbox"
                role="switch"
                className="h-5 w-5 accent-[var(--tint-primary)]"
                checked={isMoving}
                disabled={zoneExit.isPending}
                onChange={(event) => setIsMoving(event.target.checked)}
              />
            </label>
            <label className="flex min-h-11 items-center justify-between gap-3 rounded-[10px] bg-[var(--fill)] px-3.5 type-subhead font-medium">
              Headset tersambung
              <input
                type="checkbox"
                role="switch"
                className="h-5 w-5 accent-[var(--tint-primary)]"
                checked={headsetConnected}
                disabled={zoneExit.isPending}
                onChange={(event) => setHeadsetConnected(event.target.checked)}
              />
            </label>
            <AppleButton
              variant="secondary"
              fullWidth
              disabled={!isActive || demoSwitch.isPending || demoReset.isPending}
              loading={zoneExit.isPending}
              onClick={() => zoneExit.mutate()}
            >
              Keluar Gate (Akhiri Shift)
            </AppleButton>
            {zoneExit.data && (
              <p role="status" className="type-subhead text-[var(--k3-safe)]">
                {zoneExit.data.alreadyExited
                  ? "Shift sudah berakhir."
                  : `Shift berakhir. Misi Fokus: +${zoneExit.data.pointsAwarded} poin.`}
              </p>
            )}
            {zoneExit.isError && (
              <p role="alert" className="type-subhead text-[var(--k3-danger)]">
                Gagal mengakhiri shift. Coba lagi.
              </p>
            )}
          </section>

          <div className="mt-5 flex items-center justify-between gap-2 pt-2">
            <div className="flex items-center gap-2">
              <AppleButton
                variant="secondary"
                size="sm"
                loading={demoReset.isPending}
                disabled={zoneExit.isPending}
                onClick={() => demoReset.mutate(undefined, {
                  onSuccess: () => {
                    resetSimState();
                    zoneExit.reset();
                  },
                })}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Demo</span>
              </AppleButton>
              <AppleButton
                variant="ghost"
                size="sm"
                onClick={() => {
                  onOpenChange(false);
                  navigate("/login");
                }}
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Halaman Masuk</span>
              </AppleButton>
            </div>

            <AppleButton variant="primary" size="sm" onClick={() => onOpenChange(false)}>
              Selesai
            </AppleButton>
          </div>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
