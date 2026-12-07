import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { APP_NAME } from "@sapa/shared";
import { KeyRound, LogIn, LogOut, ShieldCheck, UserCheck } from "lucide-react";
import terminalPhoto from "../assets/sign-in-terminal.webp";
import {
  ApiError,
  IS_DEMO_SIM_ENABLED,
  useCurrentUser,
  useDemoSwitch,
  useLogin,
  useLogout,
  type PublicUser,
} from "../lib/api";
import { AppleButton, GlassCard, StatusPill, ThemeToggle } from "../ui/primitives";

const DEMO_LOGIN_ACCOUNTS: Array<{
  myhsseId: string;
  label: string;
  note: string;
  role: PublicUser["role"];
}> = [
  { myhsseId: "MH-27-04812", label: "Joko S.", role: "worker", note: "Worker · Belum terverifikasi (F1)" },
  { myhsseId: "MH-27-05104", label: "Budi Santoso", role: "worker", note: "Worker · Siap cek APD (F2a)" },
  { myhsseId: "MH-27-06219", label: "Andi Wijaya", role: "worker", note: "Worker · Akses diblokir" },
  { myhsseId: "GATE-01", label: "Petugas Gate 1", role: "gate", note: "Gate · Antrean verifikasi" },
  { myhsseId: "HSSE-01", label: "Tim HSSE", role: "hsse", note: "HSSE · Dashboard K3" },
  { myhsseId: "SC-01", label: "Safety Committee CSMS", role: "safety_committee", note: "Dashboard K3 · Peninjauan banding" },
];

export function getPostLoginRoute(user: PublicUser): string {
  if (user.role !== "worker") {
    return "/dashboard";
  }
  if (user.accessStatus === "unverified") {
    return "/f1";
  }
  if (user.accessStatus === "active") {
    return "/worker";
  }
  return "/f2a";
}

function formatLoginError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "INVALID_CREDENTIALS") {
      return "ID MyHSSE atau PIN tidak sesuai.";
    }
    if (err.code === "INVALID_INPUT") {
      return "Masukkan ID MyHSSE dan PIN dengan lengkap.";
    }
    return err.message;
  }
  return "Gagal masuk. Periksa koneksi Anda.";
}

/**
 * Worker & officer login screen with MyHSSE ID + PIN and demo quick-switchers.
 */
export function LoginPage() {
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const login = useLogin();
  const logout = useLogout();
  const demoSwitch = useDemoSwitch();

  const [myhsseId, setMyhsseId] = useState(IS_DEMO_SIM_ENABLED ? "MH-27-04812" : "");
  const [pin, setPin] = useState(IS_DEMO_SIM_ENABLED ? "123456" : "");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate(
      { myhsseId: myhsseId.trim(), pin },
      {
        onSuccess: (data) => {
          navigate(getPostLoginRoute(data.user), { replace: true });
        },
      },
    );
  };

  const handleDemoLogin = (targetId: string) => {
    demoSwitch.mutate(
      { myhsseId: targetId },
      {
        onSuccess: (data) => {
          navigate(getPostLoginRoute(data.user), { replace: true });
        },
      },
    );
  };

  return (
    <div
      className="min-h-dvh px-4 py-6 lg:grid lg:grid-cols-[minmax(0,28rem)_minmax(0,38.75rem)] lg:items-start lg:justify-center lg:gap-8 lg:px-8"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)" }}
    >
      <div className="mx-auto max-w-md space-y-4 lg:mx-0 lg:w-full">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img
              src="/pwa-192x192.png"
              alt="Logo SAPA"
              className="h-10 w-10 shrink-0 rounded-2xl object-cover shadow-sm"
            />
            <div>
              <h1 className="apple-display text-xl font-bold leading-none">{APP_NAME}</h1>
              <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                Safety & Access Pelindo App
              </p>
            </div>
          </div>
          <ThemeToggle />
        </div>

        {user ? (
          <GlassCard padding="md">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold" style={{ color: "var(--tint-primary)" }}>
                  Sesi Aktif
                </p>
                <p className="truncate text-base font-bold">{user.name}</p>
                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                  {user.myhsseId} · {user.workerType}
                </p>
              </div>
              <StatusPill status={user.accessStatus} size="sm" />
            </div>
            <div className="mt-3 flex gap-2">
              <AppleButton
                variant="primary"
                size="sm"
                fullWidth
                onClick={() => navigate(getPostLoginRoute(user))}
              >
                Lanjutkan
              </AppleButton>
              <AppleButton
                variant="secondary"
                size="sm"
                loading={logout.isPending}
                onClick={() => logout.mutate()}
              >
                <LogOut className="h-4 w-4" />
                <span>Keluar</span>
              </AppleButton>
            </div>
          </GlassCard>
        ) : null}

        <GlassCard padding="lg">
          <div className="mb-4 flex items-center gap-2">
            <ShieldCheck className="h-5 w-5" style={{ color: "var(--tint-primary)" }} />
            <h2 className="apple-display text-lg font-bold">Masuk dengan MyHSSE ID</h2>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label
                htmlFor="login-myhsse-id"
                className="mb-1 block text-xs font-semibold"
                style={{ color: "var(--text-secondary)" }}
              >
                ID MyHSSE
              </label>
              <input
                id="login-myhsse-id"
                type="text"
                autoComplete="username"
                value={myhsseId}
                onChange={(e) => setMyhsseId(e.target.value)}
                placeholder="Contoh: MH-27-04812"
                required
                className="w-full rounded-xl px-3.5 py-2.5 text-sm outline-none"
                style={{
                  backgroundColor: "var(--bg-surface-secondary)",
                  color: "var(--text-primary)",
                  border: "1px solid var(--border-subtle)",
                }}
              />
            </div>

            <div>
              <label
                htmlFor="login-pin"
                className="mb-1 block text-xs font-semibold"
                style={{ color: "var(--text-secondary)" }}
              >
                PIN Keamanan
              </label>
              <div className="relative">
                <input
                  id="login-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="current-password"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="6 digit PIN"
                  required
                  className="w-full rounded-xl px-3.5 py-2.5 pr-10 text-sm outline-none"
                  style={{
                    backgroundColor: "var(--bg-surface-secondary)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                />
                <KeyRound
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2"
                  style={{ color: "var(--text-tertiary)" }}
                />
              </div>
              {IS_DEMO_SIM_ENABLED ? (
                <p className="mt-1 text-[0.6875rem]" style={{ color: "var(--text-tertiary)" }}>
                  PIN default demo: <code>123456</code>
                </p>
              ) : null}
            </div>

            {login.isError ? (
              <div
                role="alert"
                className="rounded-xl px-3 py-2 text-xs font-medium"
                style={{
                  backgroundColor: "var(--k3-danger-soft)",
                  color: "var(--k3-danger)",
                }}
              >
                {formatLoginError(login.error)}
              </div>
            ) : null}

            <AppleButton
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              loading={login.isPending}
            >
              <LogIn className="h-4 w-4" />
              <span>Masuk</span>
            </AppleButton>
          </form>
        </GlassCard>

        {IS_DEMO_SIM_ENABLED ? (
          <GlassCard padding="md">
            <div className="mb-2.5 flex items-center gap-1.5">
              <UserCheck className="h-4 w-4" style={{ color: "var(--tint-primary)" }} />
              <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-tertiary)" }}>
                Masuk Cepat Demo
              </h3>
            </div>
            <div className="grid gap-2">
              {DEMO_LOGIN_ACCOUNTS.map((account) => (
                <button
                  key={account.myhsseId}
                  type="button"
                  disabled={demoSwitch.isPending}
                  onClick={() => handleDemoLogin(account.myhsseId)}
                  className="apple-pressable flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: "var(--bg-surface-secondary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{account.label}</p>
                    <p className="truncate text-xs" style={{ color: "var(--text-secondary)" }}>
                      {account.note}
                    </p>
                  </div>
                  <span
                    className="shrink-0 rounded-lg px-2 py-0.5 text-[0.6875rem] font-semibold"
                    style={{
                      backgroundColor: "var(--tint-primary-soft)",
                      color: "var(--tint-primary)",
                    }}
                  >
                    {account.myhsseId}
                  </span>
                </button>
              ))}
            </div>
            {demoSwitch.isError ? (
              <p className="mt-2 text-xs font-medium" style={{ color: "var(--k3-danger)" }}>
                {demoSwitch.error.message}
              </p>
            ) : null}
          </GlassCard>
        ) : null}
      </div>
      {/* Haris Illahi, Unsplash: https://unsplash.com/photos/ip0yX8W1veE */}
      <div
        aria-hidden="true"
        className="hidden h-[clamp(24rem,calc(100svh-3rem),42rem)] rounded-3xl bg-[var(--bg-surface-secondary)] bg-cover bg-center lg:block"
        style={{ backgroundImage: `url("${terminalPhoto}")` }}
      />
    </div>
  );
}
