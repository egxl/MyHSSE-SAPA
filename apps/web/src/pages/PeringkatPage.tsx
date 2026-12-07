import * as Tabs from "@radix-ui/react-tabs";
import { Link } from "react-router-dom";
import { useCurrentUser, usePointsLeaderboard, type PointsLeaderboardResponse } from "../lib/api";
import { AppleButton, GlassCard, SEGMENTED_LIST_CLASS, SEGMENTED_TRIGGER_CLASS, TierLabel } from "../ui/primitives";

const number = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });

function IndividualRankings({ rows, userId }: {
  rows: PointsLeaderboardResponse["individual"];
  userId: string;
}) {
  if (rows.length === 0) {
    return <GlassCard className="type-subhead text-[var(--text-secondary)]">Belum ada peringkat individu.</GlassCard>;
  }

  return (
    <GlassCard inset>
      <ol className="grouped-rows">
        {rows.map((row, index) => {
          const isMe = row.userId === userId;
          return (
            <li key={row.userId} className="flex items-start gap-3 px-4 py-3">
              <span className="w-7 shrink-0 text-right type-headline apple-tabular text-[var(--text-secondary)]">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className={`break-words type-body ${isMe ? "font-semibold" : ""}`}>
                  {row.name}
                  {isMe && (
                    <span className="ml-2 type-footnote font-semibold text-[var(--tint-primary)]">
                      Anda
                    </span>
                  )}
                </p>
                <p className="break-words type-footnote text-[var(--text-secondary)]">
                  {row.workerType}{row.companyName && ` · ${row.companyName}`}
                </p>
              </div>
              <div className="shrink-0 space-y-0.5 text-right">
                <TierLabel tier={row.tier} />
                <p className="type-subhead font-semibold apple-tabular">{number.format(row.points90d)} poin</p>
              </div>
            </li>
          );
        })}
      </ol>
    </GlassCard>
  );
}

function CompanyRankings({ rows }: { rows: PointsLeaderboardResponse["companies"] }) {
  if (rows.length === 0) {
    return <GlassCard className="type-subhead text-[var(--text-secondary)]">Belum ada peringkat perusahaan.</GlassCard>;
  }

  return (
    <div className="space-y-3">
      <GlassCard inset>
        <ol className="grouped-rows">
          {rows.map((row, index) => (
            <li key={row.companyId} className="flex items-start gap-3 px-4 py-3">
              <span className="w-7 shrink-0 text-right type-headline apple-tabular text-[var(--text-secondary)]">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="break-words type-body font-semibold">{row.name}</p>
                <p className="type-footnote apple-tabular text-[var(--text-secondary)]">
                  {number.format(row.workerCount)} pekerja · {number.format(row.validReportsCount)} laporan valid
                </p>
                <p className={`type-footnote font-semibold apple-tabular ${row.needsCsmsCoaching ? "text-[var(--k3-danger)]" : "text-[var(--text-secondary)]"}`}>
                  Induksi {number.format(row.inductionPct)}%{row.needsCsmsCoaching && " · Perlu pembinaan CSMS"}
                </p>
              </div>
              <div className="shrink-0 space-y-0.5 text-right">
                <TierLabel tier={row.tier} />
                <p className="type-subhead font-semibold apple-tabular">{number.format(row.avgPoints90d)} poin</p>
              </div>
            </li>
          ))}
        </ol>
      </GlassCard>
      <p className="px-1 type-footnote text-[var(--text-secondary)]">
        Skor CSMS memakai rata-rata poin 90 hari pekerja. Persentase induksi dihitung untuk hari ini.
      </p>
    </div>
  );
}

export function PeringkatPage() {
  const { user, isPending } = useCurrentUser();
  const leaderboard = usePointsLeaderboard(Boolean(user));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="type-large-title">Peringkat</h1>
        <p className="type-subhead text-[var(--text-secondary)]">90 hari terakhir</p>
      </div>
      {isPending && <p role="status" className="type-subhead text-[var(--text-secondary)]">Memuat akun…</p>}
      {!isPending && !user && <Link to="/login" className="type-subhead font-semibold text-[var(--tint-primary)]">Masuk untuk melihat peringkat</Link>}
      {user && leaderboard.isPending && <p role="status" className="type-subhead text-[var(--text-secondary)]">Memuat peringkat…</p>}
      {user && leaderboard.isError && (
        <GlassCard className="flex flex-wrap items-center justify-between gap-2 type-subhead">
          <p role="alert">Peringkat gagal diperbarui.</p>
          <AppleButton size="sm" variant="secondary" loading={leaderboard.isFetching} onClick={() => void leaderboard.refetch()}>Coba lagi</AppleButton>
        </GlassCard>
      )}
      {user && leaderboard.data && (
        <Tabs.Root defaultValue="individu">
          <Tabs.List aria-label="Jenis peringkat" className={`${SEGMENTED_LIST_CLASS} mb-4 grid w-full grid-cols-2`}>
            <Tabs.Trigger className={SEGMENTED_TRIGGER_CLASS} value="individu">Individu</Tabs.Trigger>
            <Tabs.Trigger className={SEGMENTED_TRIGGER_CLASS} value="perusahaan">Perusahaan</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="individu"><IndividualRankings rows={leaderboard.data.individual} userId={user.id} /></Tabs.Content>
          <Tabs.Content value="perusahaan"><CompanyRankings rows={leaderboard.data.companies} /></Tabs.Content>
        </Tabs.Root>
      )}
    </div>
  );
}
