import { Drawer } from "vaul";
import { Check, Cpu, RotateCcw, Shield, UserCheck, Users, X } from "lucide-react";
import {
  IS_DEMO_SIM_ENABLED,
  useCurrentUser,
  useDemoReset,
  useDemoSwitch,
  useSimPreset,
  type SimAiPreset,
} from "../lib/api";
import { AppleButton, StatusPill } from "../ui/primitives";

export interface DemoAccountOption {
  label: string;
  subtitle: string;
  myhsseId: string;
  roleLabel: string;
}

export const DEMO_ACCOUNTS: DemoAccountOption[] = [
  {
    label: "Joko S. (Worker)",
    subtitle: "TKBM · Koperasi TKBM 1",
    myhsseId: "MH-27-04812",
    roleLabel: "Worker",
  },
  {
    label: "Petugas Gate",
    subtitle: "Verifikasi APD Gate 1",
    myhsseId: "GATE-01",
    roleLabel: "Gate",
  },
  {
    label: "Tim HSSE",
    subtitle: "Dashboard K3 Terminal",
    myhsseId: "HSSE-01",
    roleLabel: "HSSE",
  },
];

const AI_PRESET_OPTIONS: Array<{
  id: SimAiPreset;
  label: string;
  badge: string;
  description: string;
  toneVar: string;
  softVar: string;
}> = [
  {
    id: "lolos",
    label: "lolos",
    badge: "passed",
    description: "F1/F2a AI >= 0.75 · Semua APD lengkap",
    toneVar: "var(--k3-safe)",
    softVar: "var(--k3-safe-soft)",
  },
  {
    id: "ragu",
    label: "ragu",
    badge: "review",
    description: "F1/F2a AI 0.45–0.74 · Masuk antrean Petugas Gate",
    toneVar: "var(--k3-warn)",
    softVar: "var(--k3-warn-soft)",
  },
  {
    id: "tidak_lengkap",
    label: "tidak_lengkap",
    badge: "incomplete",
    description: "F1/F2a AI < 0.45 · Wajib foto ulang APD",
    toneVar: "var(--k3-danger)",
    softVar: "var(--k3-danger-soft)",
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
  const demoSwitch = useDemoSwitch();
  const demoReset = useDemoReset();
  const { preset, setPreset } = useSimPreset();

  if (!IS_DEMO_SIM_ENABLED) {
    return null;
  }

  const handleSelectAccount = (myhsseId: string) => {
    demoSwitch.mutate(
      { myhsseId },
      {
        onSuccess: () => {
          onSwitchSuccess?.(myhsseId);
          onOpenChange(false);
        },
      },
    );
  };

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay
          className="fixed inset-0 z-50"
          style={{ backgroundColor: "rgba(15, 23, 42, 0.45)" }}
        />
        <Drawer.Content
          className="apple-glass fixed inset-x-0 bottom-0 z-50 mx-auto max-w-lg rounded-t-3xl px-5 pb-6 pt-3 outline-none"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderBottom: "none",
          }}
        >
          <div
            aria-hidden="true"
            className="mx-auto mb-4 h-1.5 w-10 rounded-full"
            style={{ backgroundColor: "var(--border-subtle)" }}
          />

          <div className="flex items-start justify-between gap-3">
            <div>
              <Drawer.Title
                className="apple-display text-lg font-bold"
                style={{ color: "var(--text-primary)" }}
              >
                Simulator Demo SAPA
              </Drawer.Title>
              <Drawer.Description
                className="mt-0.5 text-xs"
                style={{ color: "var(--text-secondary)" }}
              >
                Ganti akun demo & atur hasil preset AI kamera F1/F2a.
              </Drawer.Description>
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Tutup simulator"
              className="apple-pressable inline-flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
              style={{
                backgroundColor: "var(--bg-surface-secondary)",
                color: "var(--text-secondary)",
              }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {user ? (
            <div
              className="mt-4 flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5"
              style={{
                backgroundColor: "var(--bg-surface-secondary)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <div className="min-w-0">
                <p
                  className="truncate text-sm font-semibold"
                  style={{ color: "var(--text-primary)" }}
                >
                  {user.name}
                </p>
                <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                  {user.myhsseId} · {user.workerType}
                </p>
              </div>
              <StatusPill status={user.accessStatus} size="sm" />
            </div>
          ) : null}

          <section className="mt-5">
            <div className="mb-2 flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5" style={{ color: "var(--tint-primary)" }} />
              <h3
                className="text-xs font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-tertiary)" }}
              >
                Ganti Akun Demo
              </h3>
            </div>
            <div className="grid gap-2">
              {DEMO_ACCOUNTS.map((account) => {
                const isActive = user?.myhsseId === account.myhsseId;
                return (
                  <button
                    key={account.myhsseId}
                    type="button"
                    disabled={demoSwitch.isPending}
                    onClick={() => handleSelectAccount(account.myhsseId)}
                    className="apple-pressable flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left cursor-pointer disabled:opacity-60"
                    style={{
                      backgroundColor: isActive
                        ? "var(--tint-primary-soft)"
                        : "var(--bg-surface-secondary)",
                      border: isActive
                        ? "1px solid var(--tint-primary)"
                        : "1px solid var(--border-subtle)",
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                        style={{
                          backgroundColor: isActive
                            ? "var(--tint-primary)"
                            : "var(--bg-surface)",
                          color: isActive ? "var(--text-on-tint)" : "var(--text-secondary)",
                        }}
                      >
                        {account.myhsseId === "HSSE-01" ? (
                          <Shield className="h-4 w-4" />
                        ) : (
                          <UserCheck className="h-4 w-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p
                          className="truncate text-sm font-semibold"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {account.label}
                        </p>
                        <p
                          className="truncate text-xs"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {account.subtitle} · {account.myhsseId}
                        </p>
                      </div>
                    </div>
                    {isActive ? (
                      <Check
                        className="h-4 w-4 shrink-0"
                        style={{ color: "var(--tint-primary)" }}
                      />
                    ) : (
                      <span
                        className="text-xs font-medium shrink-0"
                        style={{ color: "var(--text-tertiary)" }}
                      >
                        {account.roleLabel}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {demoSwitch.isError ? (
              <p className="mt-2 text-xs font-medium" style={{ color: "var(--k3-danger)" }}>
                Gagal beralih akun: {demoSwitch.error.message}
              </p>
            ) : null}
          </section>

          <section className="mt-5">
            <div className="mb-2 flex items-center gap-1.5">
              <Cpu className="h-3.5 w-3.5" style={{ color: "var(--tint-primary)" }} />
              <h3
                className="text-xs font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-tertiary)" }}
              >
                Preset Outcome AI (F1 / F2a)
              </h3>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {AI_PRESET_OPTIONS.map((option) => {
                const selected = preset === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setPreset(option.id)}
                    className="apple-pressable flex flex-col items-start rounded-2xl p-3 text-left cursor-pointer"
                    style={{
                      backgroundColor: selected
                        ? option.softVar
                        : "var(--bg-surface-secondary)",
                      border: selected
                        ? `1.5px solid ${option.toneVar}`
                        : "1px solid var(--border-subtle)",
                    }}
                  >
                    <span
                      className="text-xs font-bold"
                      style={{ color: selected ? option.toneVar : "var(--text-primary)" }}
                    >
                      {option.label}
                    </span>
                    <span
                      className="mt-0.5 text-[0.6875rem] leading-snug"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {option.badge}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs" style={{ color: "var(--text-secondary)" }}>
              {AI_PRESET_OPTIONS.find((item) => item.id === preset)?.description}
            </p>
          </section>

          <div className="mt-5 flex items-center justify-between gap-2 pt-2">
            <AppleButton
              variant="secondary"
              size="sm"
              loading={demoReset.isPending}
              onClick={() => demoReset.mutate()}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Demo</span>
            </AppleButton>

            <AppleButton variant="primary" size="sm" onClick={() => onOpenChange(false)}>
              Selesai
            </AppleButton>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
