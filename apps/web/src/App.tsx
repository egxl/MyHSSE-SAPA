import { Navigate, Route, Routes } from "react-router-dom";
import { APP_NAME } from "@sapa/shared";
import { useCurrentUser, useSimPreset } from "./lib/api";
import { DashboardShell } from "./shells/DashboardShell";
import { WorkerShell } from "./shells/WorkerShell";
import { AppleButton, GlassCard, StatusPill } from "./ui/primitives";

function WorkerPlaceholder({ title }: { title: string }) {
  const { user } = useCurrentUser();
  const { preset, outcome } = useSimPreset();

  return (
    <div className="space-y-4">
      <GlassCard>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--tint-primary)" }}>
              {APP_NAME} · MyHSSE Pelindo
            </p>
            <h2 className="apple-display mt-1 text-xl font-bold">{title}</h2>
          </div>
          <StatusPill status={user?.accessStatus ?? "unverified"} />
        </div>
        <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
          Preset AI F1/F2a aktif: <strong>{preset}</strong> ({outcome}).
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <AppleButton size="sm">Aksi Utama</AppleButton>
          <AppleButton variant="secondary" size="sm">
            Detail
          </AppleButton>
        </div>
      </GlassCard>
    </div>
  );
}

function DashboardPlaceholder() {
  const { user } = useCurrentUser();

  return (
    <GlassCard>
      <h2 className="apple-display text-xl font-bold">Operasional K3 Terminal</h2>
      <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
        Masuk sebagai {user ? `${user.name} (${user.role})` : "Tamu"} — siap untuk Task 6–10.
      </p>
    </GlassCard>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/worker" element={<WorkerShell />}>
        <Route index element={<WorkerPlaceholder title="Beranda Pekerja" />} />
        <Route path="info" element={<WorkerPlaceholder title="Info & Induksi K3" />} />
        <Route path="lapor" element={<WorkerPlaceholder title="Lapor Bahaya" />} />
        <Route path="peringkat" element={<WorkerPlaceholder title="Peringkat & Poin" />} />
        <Route path="stop-work" element={<WorkerPlaceholder title="Stop Work Authority" />} />
      </Route>

      <Route path="/dashboard" element={<DashboardShell />}>
        <Route index element={<DashboardPlaceholder />} />
      </Route>

      <Route path="*" element={<Navigate to="/worker" replace />} />
    </Routes>
  );
}
