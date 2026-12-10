import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import * as Tabs from "@radix-ui/react-tabs";
import { Building2, Trophy } from "lucide-react";
import { Link } from "react-router-dom";
import { useCurrentUser, usePointsLeaderboard, type PointsLeaderboardResponse } from "../lib/api";
import {
  AppleButton,
  EASE_OUT,
  EmptyState,
  GlassCard,
  SEGMENTED_LIST_CLASS,
  SEGMENTED_TRIGGER_CLASS,
  TierLabel,
  tierColor,
} from "../ui/primitives";

const number = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });

type RankRow = PointsLeaderboardResponse["individual"][number];

const LIST_LIMIT = 10;
// Podium order left to right: 2nd, 1st, 3rd.
const PODIUM_SLOTS = [
  { rank: 2, height: "h-16" },
  { rank: 1, height: "h-24" },
  { rank: 3, height: "h-12" },
] as const;

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");
}

function Podium({ rows, userId }: { rows: RankRow[]; userId: string }) {
  return (
    <ol aria-label="Tiga besar" className="grid grid-cols-3 items-end gap-2 px-1">
      {PODIUM_SLOTS.map(({ rank, height }) => {
        const row = rows[rank - 1];
        if (!row) return <li key={rank} aria-hidden="true" />;
        const color = tierColor(row.tier);
        return (
          <li key={row.userId} value={rank} className="flex min-w-0 flex-col items-center gap-1.5 text-center">
            <span
              aria-hidden="true"
              className={`grid place-items-center rounded-full type-headline ${rank === 1 ? "h-16 w-16" : "h-12 w-12"}`}
              style={{
                color,
                backgroundColor: `color-mix(in srgb, ${color} 18%, var(--bg-surface))`,
                boxShadow: `0 0 0 2px ${color}`,
              }}
            >
              {initials(row.name)}
            </span>
            <p className={`w-full truncate type-footnote ${row.userId === userId ? "font-bold text-[var(--tint-primary)]" : "font-semibold"}`}>
              {row.name}
            </p>
            <p className="type-caption apple-tabular text-[var(--text-secondary)]">{number.format(row.points90d)} poin</p>
            <div
              className={`grid w-full place-items-center rounded-t-lg ${height}`}
              style={{
                backgroundColor: `color-mix(in srgb, ${color} 22%, var(--bg-surface))`,
                boxShadow: "var(--card-highlight)",
              }}
            >
              <span className="type-title-2 apple-tabular" style={{ color }}>
                <span className="sr-only">Peringkat </span>{rank}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function IndividualRow({ row, rank, isMe, flashKey = 0 }: { row: RankRow; rank: number; isMe: boolean; flashKey?: number }) {
  return (
    <motion.li
      layout="position"
      transition={{ layout: { type: "spring", duration: 0.45, bounce: 0.15 } }}
      value={rank}
      className="relative flex items-start gap-3 px-4 py-3"
      style={isMe ? { backgroundColor: "color-mix(in srgb, var(--tint-primary) 12%, transparent)" } : undefined}
    >
      {isMe && flashKey > 0 && (
        // The user's own row glows for a second after their rank changes.
        <motion.span
          key={flashKey}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{ backgroundColor: "color-mix(in srgb, var(--tint-primary) 28%, transparent)" }}
          initial={{ opacity: 1 }}
          animate={{ opacity: 0 }}
          transition={{ duration: 1, delay: 0.3, ease: EASE_OUT }}
        />
      )}
      <span className="w-7 shrink-0 text-right type-headline apple-tabular text-[var(--text-secondary)]">
        {rank}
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
    </motion.li>
  );
}

function IndividualRankings({ rows, userId }: {
  rows: PointsLeaderboardResponse["individual"];
  userId: string;
}) {
  const [showAll, setShowAll] = useState(false);
  const myRank = rows.findIndex((row) => row.userId === userId);
  const previousRank = useRef(myRank);
  const [flashKey, setFlashKey] = useState(0);
  useEffect(() => {
    if (previousRank.current >= 0 && myRank >= 0 && myRank !== previousRank.current) setFlashKey((key) => key + 1);
    previousRank.current = myRank;
  }, [myRank]);

  if (rows.length === 0) {
    return (
      <GlassCard padding="none">
        <EmptyState icon={Trophy} title="Belum ada peringkat" description="Selesaikan induksi dan laporkan bahaya untuk mengumpulkan poin." />
      </GlassCard>
    );
  }

  const listed = showAll ? rows : rows.slice(0, LIST_LIMIT);
  const myIndex = rows.findIndex((row) => row.userId === userId);
  const pinMe = !showAll && myIndex >= LIST_LIMIT;

  return (
    <div className="space-y-4">
      <Podium rows={rows} userId={userId} />
      <GlassCard inset>
        <ol className="grouped-rows">
          {listed.map((row, index) => (
            <IndividualRow key={row.userId} row={row} rank={index + 1} isMe={row.userId === userId} flashKey={flashKey} />
          ))}
        </ol>
      </GlassCard>
      {pinMe && (
        <GlassCard inset>
          <ol aria-label="Posisi Anda">
            <IndividualRow row={rows[myIndex]} rank={myIndex + 1} isMe flashKey={flashKey} />
          </ol>
        </GlassCard>
      )}
      {rows.length > LIST_LIMIT && (
        <AppleButton variant="ghost" size="sm" className="w-full" onClick={() => setShowAll((value) => !value)}>
          {showAll ? `Tampilkan ${LIST_LIMIT} teratas` : `Tampilkan semua (${number.format(rows.length)})`}
        </AppleButton>
      )}
    </div>
  );
}

function CompanyRankings({ rows }: { rows: PointsLeaderboardResponse["companies"] }) {
  if (rows.length === 0) {
    return (
      <GlassCard padding="none">
        <EmptyState icon={Building2} title="Belum ada peringkat perusahaan" description="Skor CSMS muncul setelah pekerja mulai mengumpulkan poin." />
      </GlassCard>
    );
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
