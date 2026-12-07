import * as Tabs from "@radix-ui/react-tabs";
import { Link } from "react-router-dom";
import { useCurrentUser, usePointsLeaderboard, type PointsLeaderboardResponse } from "../lib/api";
import { AppleButton, GlassCard, TierBadge } from "../ui/primitives";

const number = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });
const tabClass = "apple-pressable min-h-11 rounded-xl px-3 py-2 text-sm font-semibold text-[var(--text-secondary)] data-[state=active]:bg-[var(--tint-primary-soft)] data-[state=active]:text-[var(--tint-primary)] focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]";

function IndividualRankings({ rows, userId }: {
  rows: PointsLeaderboardResponse["individual"];
  userId: string;
}) {
  if (rows.length === 0) {
    return <GlassCard className="text-sm text-[var(--text-secondary)]">Belum ada peringkat individu.</GlassCard>;
  }

  return (
    <GlassCard padding="none">
      <ol className="divide-y divide-[var(--border-subtle)]">
        {rows.map((row, index) => (
          <li key={row.userId} className="flex items-start gap-3 px-3 py-3">
            <span className="w-8 shrink-0 text-right text-sm font-semibold tabular-nums text-[var(--text-secondary)]">{index + 1}</span>
            <div className="min-w-0 flex-1">
              <p className="break-words font-semibold">
                {row.name}{row.userId === userId && <span className="ml-2 text-xs text-[var(--tint-primary)]">Anda</span>}
              </p>
              <p className="break-words text-xs text-[var(--text-secondary)]">
                {row.workerType}{row.companyName && ` · ${row.companyName}`}
              </p>
            </div>
            <div className="shrink-0 space-y-1 text-right">
              <TierBadge tier={row.tier} />
              <p className="text-sm font-bold tabular-nums">{number.format(row.points90d)} poin</p>
            </div>
          </li>
        ))}
      </ol>
    </GlassCard>
  );
}

function CompanyRankings({ rows }: { rows: PointsLeaderboardResponse["companies"] }) {
  if (rows.length === 0) {
    return <GlassCard className="text-sm text-[var(--text-secondary)]">Belum ada peringkat perusahaan.</GlassCard>;
  }

  return (
    <div className="space-y-3">
      <GlassCard padding="none">
        <ol className="divide-y divide-[var(--border-subtle)]">
          {rows.map((row, index) => (
            <li key={row.companyId} className="flex items-start gap-3 px-3 py-3">
              <span className="w-8 shrink-0 text-right text-sm font-semibold tabular-nums text-[var(--text-secondary)]">{index + 1}</span>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="break-words font-semibold">{row.name}</p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {number.format(row.workerCount)} pekerja · {number.format(row.validReportsCount)} laporan valid
                </p>
                <p className={`text-xs font-semibold ${row.needsCsmsCoaching ? "text-[var(--k3-danger)]" : "text-[var(--text-secondary)]"}`}>
                  Induksi {number.format(row.inductionPct)}%{row.needsCsmsCoaching && " · Perlu pembinaan CSMS"}
                </p>
              </div>
              <div className="shrink-0 space-y-1 text-right">
                <TierBadge tier={row.tier} />
                <p className="text-sm font-bold tabular-nums">{number.format(row.avgPoints90d)} poin</p>
              </div>
            </li>
          ))}
        </ol>
      </GlassCard>
      <p className="text-xs text-[var(--text-secondary)]">
        Skor CSMS memakai rata-rata poin 90 hari pekerja. Persentase induksi dihitung untuk hari ini.
      </p>
    </div>
  );
}

export function PeringkatPage() {
  const { user, isPending } = useCurrentUser();
  const leaderboard = usePointsLeaderboard(Boolean(user));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="apple-display text-2xl font-bold">Peringkat</h1>
        <p className="text-sm text-[var(--text-secondary)]">90 hari terakhir</p>
      </div>
      {isPending && <p role="status" className="text-sm text-[var(--text-secondary)]">Memuat akun…</p>}
      {!isPending && !user && <Link to="/login" className="text-sm font-semibold text-[var(--tint-primary)] underline">Masuk untuk melihat peringkat</Link>}
      {user && leaderboard.isPending && <p role="status" className="text-sm text-[var(--text-secondary)]">Memuat peringkat…</p>}
      {user && leaderboard.isError && (
        <GlassCard className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p role="alert">Peringkat gagal diperbarui.</p>
          <AppleButton size="sm" variant="secondary" loading={leaderboard.isFetching} onClick={() => void leaderboard.refetch()}>Coba lagi</AppleButton>
        </GlassCard>
      )}
      {user && leaderboard.data && (
        <Tabs.Root defaultValue="individu">
          <Tabs.List aria-label="Jenis peringkat" className="mb-4 grid grid-cols-2 gap-1 rounded-2xl bg-[var(--bg-surface-secondary)] p-1">
            <Tabs.Trigger className={tabClass} value="individu">Individu</Tabs.Trigger>
            <Tabs.Trigger className={tabClass} value="perusahaan">Perusahaan</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="individu"><IndividualRankings rows={leaderboard.data.individual} userId={user.id} /></Tabs.Content>
          <Tabs.Content value="perusahaan"><CompanyRankings rows={leaderboard.data.companies} /></Tabs.Content>
        </Tabs.Root>
      )}
    </div>
  );
}
