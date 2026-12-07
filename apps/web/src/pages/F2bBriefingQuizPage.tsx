import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  CloudRainWind,
  HelpCircle,
  Pause,
  Play,
  ShieldAlert,
  ShieldCheck,
  Video,
  Wind,
} from "lucide-react";
import type { AccessStatus } from "@sapa/shared";
import { ApiError, CURRENT_USER_QUERY_KEY, apiFetch, useCurrentUser } from "../lib/api";
import { AppleButton, GlassCard, StatusPill } from "../ui/primitives";

interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation?: string;
}

interface WeatherSnapshot {
  id: string;
  source: string;
  windKnots: number;
  gustKnots: number;
  windDir: string;
  condition: string;
  waveMeters: number;
  visibilityKm: number;
  fetchedAt: string;
}

interface WeatherNote {
  id: string;
  templateKey: string;
  meaningText: string;
  precautions: string[];
  quizQuestion: QuizQuestion | null;
  publishedAt: string | null;
}

interface InductionModule {
  id: string;
  title: string;
  videoUrl: string;
  durationSec: number;
  sourceClusterNote: string | null;
  scheduledForDate: string | null;
  quiz: QuizQuestion[];
}

interface InductionStatusResponse {
  accessStatus: AccessStatus;
  active: boolean;
  expiresAt: string | null;
  session: {
    id: string;
    status: string;
    expiresAt: string | null;
  } | null;
  latestPpeCheck: {
    id: string;
    aiOutcome: string;
    gateDecision: string | null;
  } | null;
  weather: {
    snapshot: WeatherSnapshot | null;
    notes: WeatherNote[];
  };
  activeModules: InductionModule[];
}

interface F2bCompleteResponse {
  completed: boolean;
  alreadyCompleted: boolean;
  pointsAwarded: number;
  expiresAt: string | null;
  accessStatus: AccessStatus;
}

const FALLBACK_SIM_DURATION_SEC = 5;

function isNonCalmWeather(snapshot: WeatherSnapshot | null, notes: WeatherNote[]): boolean {
  if (snapshot) {
    if (
      snapshot.windKnots >= 15 ||
      snapshot.gustKnots >= 20 ||
      snapshot.waveMeters >= 1.0 ||
      snapshot.visibilityKm < 5 ||
      !/cerah|berawan/i.test(snapshot.condition)
    ) {
      return true;
    }
  }
  return notes.some((n) => n.templateKey !== "general_fallback");
}

/**
 * Screen 4 (F2b): Dark BMKG weather card + amber CATATAN CUACA K3, unskippable induction video,
 * 3-question quiz with inline explanation retry, and +10 points activation.
 */
export function F2bBriefingQuizPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { user, isLoading: userLoading } = useCurrentUser();

  const routeSessionId =
    (location.state as { sessionId?: string } | null)?.sessionId ?? null;

  const [weatherAck, setWeatherAck] = useState(false);
  const [videoFallbackMode, setVideoFallbackMode] = useState(false);
  const [simPlaying, setSimPlaying] = useState(false);
  const [simElapsedSec, setSimElapsedSec] = useState(0);
  const [videoCompleted, setVideoCompleted] = useState(false);
  const maxWatchedRef = useRef(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [wrongIds, setWrongIds] = useState<Record<string, boolean>>({});
  const [quizFeedback, setQuizFeedback] = useState<string | null>(null);

  const statusQuery = useQuery({
    queryKey: ["induction", "status"],
    queryFn: () => apiFetch<InductionStatusResponse>("/api/induction/status"),
    enabled: Boolean(user),
  });

  useEffect(() => {
    if (!videoFallbackMode || !simPlaying || videoCompleted) {
      return;
    }
    const timer = window.setInterval(() => {
      setSimElapsedSec((prev) => {
        const next = prev + 1;
        if (next >= FALLBACK_SIM_DURATION_SEC) {
          setVideoCompleted(true);
          setSimPlaying(false);
          return FALLBACK_SIM_DURATION_SEC;
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [simPlaying, videoCompleted, videoFallbackMode]);

  const completeMutation = useMutation({
    mutationFn: (payload: {
      sessionId: string;
      weatherBriefingAck: boolean;
      videoCompleted: boolean;
      quizAnswers: Record<string, number>;
    }) =>
      apiFetch<F2bCompleteResponse>("/api/induction/f2b/complete", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: CURRENT_USER_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ["induction", "status"] });
      navigate("/beranda", {
        replace: true,
        state: {
          justActivated: true,
          pointsAwarded: data.pointsAwarded || 10,
          expiresAt: data.expiresAt,
        },
      });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === "QUIZ_FAILED") {
        setQuizFeedback("Masih ada jawaban yang kurang tepat. Periksa penjelasan lalu coba lagi.");
      }
    },
  });

  if (userLoading || statusQuery.isLoading) {
    return (
      <GlassCard>
        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
          Memuat materi induksi & cuaca BMKG...
        </p>
      </GlassCard>
    );
  }

  if (!user) {
    return (
      <GlassCard className="space-y-3">
        <h2 className="apple-display text-lg font-bold">Masuk Diperlukan</h2>
        <AppleButton onClick={() => navigate("/login")}>Ke Halaman Masuk</AppleButton>
      </GlassCard>
    );
  }

  if (user.accessStatus === "blocked") {
    return (
      <GlassCard
        padding="lg"
        className="space-y-2"
        style={{
          borderColor: "var(--k3-danger)",
          backgroundColor: "var(--k3-danger-soft)",
        }}
      >
        <div className="flex items-center gap-2" style={{ color: "var(--k3-danger)" }}>
          <ShieldAlert className="h-5 w-5" />
          <h1 className="apple-display text-lg font-bold">Akses Diblokir</h1>
        </div>
        <p className="text-xs" style={{ color: "var(--text-primary)" }}>
          Hubungi Tim HSSE untuk pemulihan akses sebelum mengikuti induksi.
        </p>
      </GlassCard>
    );
  }

  const data = statusQuery.data;
  if (data?.active) {
    return (
      <GlassCard padding="lg" className="space-y-3">
        <div className="flex items-center gap-2" style={{ color: "var(--k3-safe)" }}>
          <ShieldCheck className="h-6 w-6" />
          <h1 className="apple-display text-xl font-bold">Akses tetap aktif (maks. 24 jam)</h1>
        </div>
        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
          Induksi harian Anda sudah selesai dan akses aktif.
        </p>
        <AppleButton fullWidth onClick={() => navigate("/beranda")}>
          Buka Beranda
        </AppleButton>
      </GlassCard>
    );
  }

  const sessionId = data?.session?.status === "in_progress" ? data.session.id : routeSessionId;
  const ppePendingGate =
    data?.latestPpeCheck?.aiOutcome === "review" &&
    data.latestPpeCheck.gateDecision !== "approved";

  if (!sessionId || ppePendingGate) {
    return (
      <GlassCard padding="lg" className="space-y-3">
        <h2 className="apple-display text-lg font-bold">Pemeriksaan APD Belum Selesai</h2>
        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
          {ppePendingGate
            ? "Foto APD Anda masih menunggu verifikasi Petugas Gate."
            : "Selesaikan pemeriksaan APD (F2a) terlebih dahulu sebelum induksi F2b."}
        </p>
        <AppleButton fullWidth onClick={() => navigate("/f2a")}>
          Kembali ke Cek APD (F2a)
        </AppleButton>
      </GlassCard>
    );
  }

  const snapshot = data?.weather.snapshot ?? null;
  const weatherNotes = data?.weather.notes ?? [];
  const showAmberWeather = isNonCalmWeather(snapshot, weatherNotes);
  const advisoryNote =
    weatherNotes.find((n) => n.templateKey !== "general_fallback") ??
    weatherNotes[0] ??
    null;

  const activeModule = data?.activeModules[0] ?? null;
  const quiz = activeModule?.quiz ?? [];

  const handleSelectOption = (questionId: string, optionIndex: number) => {
    setAnswers((prev) => ({ ...prev, [questionId]: optionIndex }));
    setWrongIds((prev) => {
      if (!prev[questionId]) {
        return prev;
      }
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
    setQuizFeedback(null);
  };

  const handleSubmitQuiz = () => {
    if (!sessionId || !weatherAck || !videoCompleted || quiz.length === 0) {
      return;
    }

    const nextWrong: Record<string, boolean> = {};
    for (const q of quiz) {
      if (answers[q.id] !== q.correctIndex) {
        nextWrong[q.id] = true;
      }
    }

    if (Object.keys(nextWrong).length > 0) {
      setWrongIds(nextWrong);
      setQuizFeedback("Periksa jawaban yang ditandai dan baca penjelasannya sebelum mengirim ulang.");
      return;
    }

    completeMutation.mutate({
      sessionId,
      weatherBriefingAck: true,
      videoCompleted: true,
      quizAnswers: answers,
    });
  };

  const allAnswered = quiz.length > 0 && quiz.every((q) => typeof answers[q.id] === "number");
  const simProgressPct = Math.min(
    100,
    Math.round((simElapsedSec / FALLBACK_SIM_DURATION_SEC) * 100),
  );

  return (
    <div className="space-y-4">
      <GlassCard padding="md">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p
              className="text-xs font-semibold uppercase tracking-wider"
              style={{ color: "var(--tint-primary)" }}
            >
              Tahap F2b · Briefing & Kuis K3
            </p>
            <h1 className="apple-display mt-0.5 text-xl font-bold">Induksi Keselamatan Harian</h1>
          </div>
          <StatusPill status={user.accessStatus} size="sm" />
        </div>
      </GlassCard>

      {/* Dark BMKG Weather Card */}
      <section
        aria-label="Informasi Cuaca BMKG"
        className="rounded-2xl p-4 text-slate-100 shadow-md"
        style={{
          background: "linear-gradient(145deg, #0b1322 0%, #162238 100%)",
          border: "1px solid rgba(148, 163, 184, 0.22)",
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CloudRainWind className="h-5 w-5 text-sky-400" />
            <h2 className="apple-display text-base font-bold text-white">
              Cuaca Maritim BMKG
            </h2>
          </div>
          <span className="rounded-full bg-slate-800/90 px-2.5 py-0.5 text-[0.6875rem] font-semibold text-sky-300">
            {snapshot?.condition ?? "Data BMKG"}
          </span>
        </div>

        {snapshot ? (
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-xl bg-slate-900/70 px-3 py-2">
              <span className="block text-[0.6875rem] text-slate-400">Angin / Gust</span>
              <span className="mt-0.5 flex items-center gap-1 font-semibold text-white">
                <Wind className="h-3.5 w-3.5 text-sky-400" />
                {snapshot.windKnots} kt (gust {snapshot.gustKnots} kt · {snapshot.windDir})
              </span>
            </div>
            <div className="rounded-xl bg-slate-900/70 px-3 py-2">
              <span className="block text-[0.6875rem] text-slate-400">Gelombang / Visibilitas</span>
              <span className="mt-0.5 block font-semibold text-white">
                {snapshot.waveMeters} m · {snapshot.visibilityKm} km
              </span>
            </div>
          </div>
        ) : null}

        {showAmberWeather && advisoryNote ? (
          <div
            className="mt-3 rounded-xl p-3"
            style={{
              backgroundColor: "rgba(245, 158, 11, 0.16)",
              border: "1px solid rgba(251, 191, 36, 0.45)",
            }}
          >
            <p className="text-xs font-extrabold tracking-wider text-amber-300">
              CATATAN CUACA K3
            </p>
            <p className="mt-1 text-xs leading-relaxed text-amber-50">
              {advisoryNote.meaningText}
            </p>
            {advisoryNote.precautions.length > 0 ? (
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-amber-100">
                {advisoryNote.precautions.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        <p className="mt-2.5 text-[0.6875rem] text-slate-400">
          Catatan: informasi cuaca bersifat himbauan keselamatan (advisory); keputusan operasional
          tetap berada di pengawas terminal.
        </p>

        <label className="mt-3 flex items-start gap-2.5 rounded-xl bg-slate-900/75 px-3 py-2.5 text-xs text-slate-100 cursor-pointer">
          <input
            type="checkbox"
            checked={weatherAck}
            onChange={(e) => setWeatherAck(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded accent-sky-400"
          />
          <span>Saya telah membaca dan memahami informasi cuaca K3 sebelum bekerja.</span>
        </label>
      </section>

      {/* Unskippable Video Player */}
      <GlassCard className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <Video className="h-4 w-4" style={{ color: "var(--tint-primary)" }} />
              <h2 className="apple-display text-base font-bold">
                {activeModule?.title ?? "Video Induksi Keselamatan"}
              </h2>
            </div>
            {activeModule?.sourceClusterNote ? (
              <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                Fokus hari ini: {activeModule.sourceClusterNote}
              </p>
            ) : null}
          </div>
          {videoCompleted ? (
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold"
              style={{ backgroundColor: "var(--k3-safe-soft)", color: "var(--k3-safe)" }}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Selesai
            </span>
          ) : null}
        </div>

        {!videoFallbackMode && activeModule?.videoUrl ? (
          <video
            ref={videoRef}
            src={activeModule.videoUrl}
            controls
            playsInline
            onError={() => setVideoFallbackMode(true)}
            onTimeUpdate={(e) => {
              const current = e.currentTarget.currentTime;
              if (current > maxWatchedRef.current && current - maxWatchedRef.current < 2) {
                maxWatchedRef.current = current;
              }
            }}
            onSeeking={(e) => {
              if (e.currentTarget.currentTime > maxWatchedRef.current + 0.5) {
                e.currentTarget.currentTime = maxWatchedRef.current;
              }
            }}
            onEnded={() => setVideoCompleted(true)}
            className="h-48 w-full rounded-xl bg-slate-950 object-cover"
          />
        ) : (
          <div
            className="rounded-xl p-4 space-y-3"
            style={{
              backgroundColor: "var(--bg-surface-secondary)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">Briefing Video Terpandu (Tidak Dapat Dilewati)</span>
              <span style={{ color: "var(--text-secondary)" }}>
                {simElapsedSec}s / {FALLBACK_SIM_DURATION_SEC}s
              </span>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: "var(--bg-surface)" }}
            >
              <div
                className="h-full transition-all duration-300"
                style={{
                  width: `${simProgressPct}%`,
                  backgroundColor: videoCompleted ? "var(--k3-safe)" : "var(--tint-primary)",
                }}
              />
            </div>
            {!videoCompleted ? (
              <AppleButton
                variant={simPlaying ? "secondary" : "primary"}
                size="sm"
                onClick={() => setSimPlaying((p) => !p)}
              >
                {simPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                <span>{simPlaying ? "Jeda Video" : "Putar Video Induksi"}</span>
              </AppleButton>
            ) : (
              <p className="text-xs font-semibold" style={{ color: "var(--k3-safe)" }}>
                Video induksi selesai ditonton. Silakan jawab kuis di bawah.
              </p>
            )}
          </div>
        )}
      </GlassCard>

      {/* 3-Question Quiz */}
      <GlassCard className="space-y-4">
        <div className="flex items-center gap-2">
          <HelpCircle className="h-4 w-4" style={{ color: "var(--tint-primary)" }} />
          <h2 className="apple-display text-base font-bold">
            Kuis Singkat Induksi ({quiz.length} Pertanyaan)
          </h2>
        </div>

        <div className="space-y-4">
          {quiz.map((q, qIdx) => {
            const isWrong = Boolean(wrongIds[q.id]);
            return (
              <div
                key={q.id}
                className="rounded-2xl p-3.5 space-y-2.5"
                style={{
                  backgroundColor: "var(--bg-surface-secondary)",
                  border: isWrong
                    ? "1.5px solid var(--k3-danger)"
                    : "1px solid var(--border-subtle)",
                }}
              >
                <p className="text-sm font-semibold">
                  {qIdx + 1}. {q.question}
                </p>
                <div className="space-y-1.5">
                  {q.options.map((opt, optIdx) => {
                    const selected = answers[q.id] === optIdx;
                    return (
                      <label
                        key={optIdx}
                        className="flex items-start gap-2.5 rounded-xl px-3 py-2 text-xs leading-relaxed cursor-pointer"
                        style={{
                          backgroundColor: selected
                            ? "var(--tint-primary-soft)"
                            : "var(--bg-surface)",
                          border: selected
                            ? "1px solid var(--tint-primary)"
                            : "1px solid var(--border-subtle)",
                        }}
                      >
                        <input
                          type="radio"
                          name={`quiz-${q.id}`}
                          checked={selected}
                          onChange={() => handleSelectOption(q.id, optIdx)}
                          className="mt-0.5 accent-[var(--tint-primary)]"
                        />
                        <span>{opt}</span>
                      </label>
                    );
                  })}
                </div>
                {isWrong && q.explanation ? (
                  <p
                    role="alert"
                    className="rounded-xl px-3 py-2 text-xs font-medium"
                    style={{
                      backgroundColor: "var(--k3-danger-soft)",
                      color: "var(--k3-danger)",
                    }}
                  >
                    Belum tepat: {q.explanation}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>

        {quizFeedback ? (
          <p className="text-xs font-semibold" style={{ color: "var(--k3-danger)" }}>
            {quizFeedback}
          </p>
        ) : null}

        {completeMutation.isError &&
        !(completeMutation.error instanceof ApiError && completeMutation.error.code === "QUIZ_FAILED") ? (
          <p className="text-xs font-semibold" style={{ color: "var(--k3-danger)" }}>
            {completeMutation.error instanceof ApiError
              ? completeMutation.error.message
              : "Gagal menyelesaikan induksi F2b."}
          </p>
        ) : null}

        <AppleButton
          variant="primary"
          size="lg"
          fullWidth
          disabled={!weatherAck || !videoCompleted || !allAnswered}
          loading={completeMutation.isPending}
          onClick={handleSubmitQuiz}
        >
          Selesaikan Induksi & Aktifkan Akses (+10 Poin)
        </AppleButton>
      </GlassCard>
    </div>
  );
}
