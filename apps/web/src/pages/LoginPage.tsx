import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { APP_NAME } from "@sapa/shared";
import { ChevronRight, LogIn, LogOut, ShieldCheck } from "lucide-react";
import hero640Avif from "../assets/sign-in-terminal-640.avif";
import hero1120Avif from "../assets/sign-in-terminal-1120.avif";
import hero640Webp from "../assets/sign-in-terminal-640.webp";
import hero1120Webp from "../assets/sign-in-terminal-1120.webp";
import {
  ApiError,
  getPostLoginRoute,
  IS_DEMO_SIM_ENABLED,
  useCurrentUser,
  useDemoSwitch,
  useLogin,
  useLogout,
  type PublicUser,
} from "../lib/api";
import { AppleButton, GlassCard, SectionHeader, StatusLabel, ThemeToggle } from "../ui/primitives";
import { QrShareCard } from "../components/QrShareCard";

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

export { getPostLoginRoute };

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
      className="min-h-dvh lg:grid lg:grid-cols-2"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)" }}
    >
      {/* Haris Illahi, Unsplash: https://unsplash.com/photos/ip0yX8W1veE */}
      <div className="relative h-[32svh] w-full overflow-hidden lg:h-dvh lg:sticky lg:top-0">
        <picture className="block h-full w-full">
          <source
            type="image/avif"
            srcSet={`${hero640Avif} 640w, ${hero1120Avif} 1120w`}
            sizes="(min-width: 1024px) 50vw, 100vw"
          />
          <source
            type="image/webp"
            srcSet={`${hero640Webp} 640w, ${hero1120Webp} 1120w`}
            sizes="(min-width: 1024px) 50vw, 100vw"
          />
          <img
            src={hero1120Webp}
            width={1120}
            height={630}
            alt=""
            fetchPriority="high"
            decoding="async"
            className="hero-photo h-full w-full object-cover object-[45%_55%]"
          />
        </picture>

        <div className="hidden lg:block lg:absolute lg:inset-x-6 lg:bottom-6 lg:max-w-md z-10">
          <QrShareCard className="shadow-xl ring-1 ring-black/5" />
        </div>
      </div>

      <div className="mx-auto w-full max-w-md px-4 py-6 lg:flex lg:flex-col lg:justify-center lg:px-10 lg:py-10">
        <div className="space-y-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="type-footnote font-semibold" style={{ color: "var(--tint-primary)" }}>
                {APP_NAME} · Safety &amp; Access Pelindo App
              </p>
              <h1 className="type-large-title mt-0.5">Masuk</h1>
            </div>
            <ThemeToggle />
          </div>

          {user ? (
            <GlassCard padding="md" className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="type-caption font-semibold" style={{ color: "var(--tint-primary)" }}>
                    Sesi Aktif
                  </p>
                  <p className="truncate type-headline">{user.name}</p>
                  <p className="type-footnote apple-tabular" style={{ color: "var(--text-secondary)" }}>
                    {user.myhsseId} · {user.workerType}
                  </p>
                </div>
                <StatusLabel status={user.accessStatus} />
              </div>
              <div className="flex gap-2">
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

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 px-4">
                <ShieldCheck className="h-4 w-4" style={{ color: "var(--tint-primary)" }} />
                <span className="type-footnote font-semibold" style={{ color: "var(--text-secondary)" }}>
                  Masuk dengan MyHSSE ID
                </span>
              </div>
              <GlassCard inset>
                <label className="flex h-12 items-center gap-3 px-4">
                  <span className="w-28 shrink-0 type-subhead" style={{ color: "var(--text-secondary)" }}>
                    ID MyHSSE
                  </span>
                  <input
                    id="login-myhsse-id"
                    type="text"
                    autoComplete="username"
                    value={myhsseId}
                    onChange={(e) => setMyhsseId(e.target.value)}
                    placeholder="MH-27-04812"
                    required
                    className="flex-1 bg-transparent type-body outline-none placeholder:text-[var(--text-tertiary)]"
                  />
                </label>
                <label className="flex h-12 items-center gap-3 px-4">
                  <span className="w-28 shrink-0 type-subhead" style={{ color: "var(--text-secondary)" }}>
                    PIN
                  </span>
                  <input
                    id="login-pin"
                    type="password"
                    inputMode="numeric"
                    autoComplete="current-password"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="6 digit PIN"
                    required
                    className="flex-1 bg-transparent type-body outline-none placeholder:text-[var(--text-tertiary)]"
                  />
                </label>
              </GlassCard>
              {IS_DEMO_SIM_ENABLED ? (
                <p className="mt-1.5 px-4 type-footnote" style={{ color: "var(--text-secondary)" }}>
                  PIN default demo: <code className="apple-tabular">123456</code>
                </p>
              ) : null}
            </div>

            {login.isError ? (
              <div
                role="alert"
                className="rounded-xl px-4 py-2.5 type-footnote font-medium"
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

          {IS_DEMO_SIM_ENABLED ? (
            <div>
              <SectionHeader>Masuk cepat demo</SectionHeader>
              <GlassCard inset>
                {DEMO_LOGIN_ACCOUNTS.map((account) => (
                  <button
                    key={account.myhsseId}
                    type="button"
                    disabled={demoSwitch.isPending}
                    onClick={() => handleDemoLogin(account.myhsseId)}
                    aria-label={`Masuk sebagai ${account.label} (${account.myhsseId}), ${account.note}`}
                    className="apple-pressable flex w-full items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer disabled:opacity-50"
                  >
                    <div className="min-w-0">
                      <p className="truncate type-body">{account.label}</p>
                      <p className="truncate type-footnote" style={{ color: "var(--text-secondary)" }}>
                        {account.note}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className="type-footnote apple-tabular"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {account.myhsseId}
                      </span>
                      <ChevronRight
                        aria-hidden="true"
                        className="h-4 w-4"
                        style={{ color: "var(--text-tertiary)" }}
                      />
                    </div>
                  </button>
                ))}
              </GlassCard>
              {demoSwitch.isError ? (
                <p className="mt-2 px-4 type-footnote font-medium" style={{ color: "var(--k3-danger)" }}>
                  {demoSwitch.error.message}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="lg:hidden">
            <QrShareCard />
          </div>
        </div>
      </div>
    </div>
  );
}
