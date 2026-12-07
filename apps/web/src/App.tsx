import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { APP_NAME } from "@sapa/shared";
import { Award, ShieldCheck } from "lucide-react";
import { useCurrentUser, useSimPreset } from "./lib/api";
import { F1RegistrationPage } from "./pages/F1RegistrationPage";
import { F2aPpeCheckPage } from "./pages/F2aPpeCheckPage";
import { F2bBriefingQuizPage } from "./pages/F2bBriefingQuizPage";
import { LoginPage } from "./pages/LoginPage";
import { DashboardShell } from "./shells/DashboardShell";
import { WorkerShell } from "./shells/WorkerShell";
import { AppleButton, GlassCard, StatusPill } from "./ui/primitives";

function BerandaSummary() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useCurrentUser();

  const state = location.state as {
    justActivated?: boolean;
    pointsAwarded?: number;
    expiresAt?: string | null;
  } | null;

  const isActive = user?.accessStatus === "active";

  return (
    <div className="space-y-4">
      <GlassCard padding="lg" className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p
              className="text-xs font-semibold uppercase tracking-wider"
              style={{ color: "var(--tint-primary)" }}
            >
              {APP_NAME} · MyHSSE Pelindo
            </p>
            <h1 className="apple-display mt-1 text-xl font-bold">
              {user ? `Halo, ${user.name}` : "Beranda Pekerja"}
            </h1>
          </div>
          <StatusPill status={user?.accessStatus ?? "unverified"} />
        </div>

        {isActive || state?.justActivated ? (
          <div
            className="rounded-2xl p-4 space-y-2"
            style={{
              backgroundColor: "var(--k3-safe-soft)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div className="flex items-center gap-2" style={{ color: "var(--k3-safe)" }}>
              <ShieldCheck className="h-5 w-5" />
              <span className="text-sm font-bold">Akses aktif (maks. 24 jam)</span>
            </div>
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
              <Award className="h-4 w-4" style={{ color: "var(--tint-primary)" }} />
              <span>+{state?.pointsAwarded ?? 10} Induksi harian</span>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
              {user
                ? "Selesaikan verifikasi F1, cek APD F2a, dan induksi F2b untuk mengaktifkan akses kerja."
                : "Masuk dengan ID MyHSSE untuk memulai verifikasi akses."}
            </p>
            <div className="flex flex-wrap gap-2">
              {!user ? (
                <AppleButton size="sm" onClick={() => navigate("/login")}>
                  Masuk
                </AppleButton>
              ) : user.accessStatus === "unverified" ? (
                <AppleButton size="sm" onClick={() => navigate("/f1")}>
                  Mulai Registrasi F1
                </AppleButton>
              ) : (
                <AppleButton size="sm" onClick={() => navigate("/f2a")}>
                  Mulai Cek APD (F2a)
                </AppleButton>
              )}
            </div>
          </div>
        )}
      </GlassCard>
    </div>
  );
}

function WorkerPlaceholder({ title }: { title: string }) {
  const { user } = useCurrentUser();
  const { preset, outcome } = useSimPreset();

  return (
    <GlassCard>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p
            className="text-xs font-semibold uppercase tracking-wider"
            style={{ color: "var(--tint-primary)" }}
          >
            {APP_NAME} · MyHSSE Pelindo
          </p>
          <h2 className="apple-display mt-1 text-xl font-bold">{title}</h2>
        </div>
        <StatusPill status={user?.accessStatus ?? "unverified"} />
      </div>
      <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
        Preset AI F1/F2a aktif: <strong>{preset}</strong> ({outcome}).
      </p>
    </GlassCard>
  );
}

function DashboardPlaceholder() {
  const { user } = useCurrentUser();

  return (
    <GlassCard>
      <h2 className="apple-display text-xl font-bold">Operasional K3 Terminal</h2>
      <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
        Masuk sebagai {user ? `${user.name} (${user.role})` : "Tamu"} — siap untuk Task 7–10.
      </p>
    </GlassCard>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route element={<WorkerShell />}>
        <Route path="/f1" element={<F1RegistrationPage />} />
        <Route path="/f2a" element={<F2aPpeCheckPage />} />
        <Route path="/f2b" element={<F2bBriefingQuizPage />} />
        <Route path="/beranda" element={<BerandaSummary />} />
      </Route>

      <Route path="/worker" element={<WorkerShell />}>
        <Route index element={<BerandaSummary />} />
        <Route path="info" element={<F2bBriefingQuizPage />} />
        <Route path="lapor" element={<WorkerPlaceholder title="Lapor Bahaya" />} />
        <Route path="peringkat" element={<WorkerPlaceholder title="Peringkat & Poin" />} />
        <Route path="stop-work" element={<WorkerPlaceholder title="Stop Work Authority" />} />
      </Route>

      <Route path="/dashboard" element={<DashboardShell />}>
        <Route index element={<DashboardPlaceholder />} />
      </Route>

      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
