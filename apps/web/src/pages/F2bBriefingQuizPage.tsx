import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  CloudRainWind,
  HelpCircle,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  Video,
  Wind,
} from "lucide-react";
import type { AccessStatus } from "@sapa/shared";
import {
  ApiError,
  CURRENT_USER_QUERY_KEY,
  DEFAULT_INDUCTION_YOUTUBE_URL,
  IS_DEMO_SIM_ENABLED,
  apiFetch,
  getYouTubeEmbedUrl,
  useCurrentUser,
  type WeatherInfoK3Response,
} from "../lib/api";
import { AppleButton, GlassCard, StatusLabel } from "../ui/primitives";
import { VerdictCard } from "../components/VerdictCard";

interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation?: string;
}

interface InductionModule {
  id: string;
  title: string;
  videoUrl: string;
  durationSec: number;
  sourceClusterNote: string | null;
  scheduledForDate: string | null;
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
  weather: Pick<WeatherInfoK3Response, "snapshot" | "activeNote">;
  activeModules: InductionModule[];
  f2bQuiz: QuizQuestion[];
}

interface F2bCompleteResponse {
  completed: boolean;
  alreadyCompleted: boolean;
  pointsAwarded: number;
  expiresAt: string | null;
  accessStatus: AccessStatus;
}

function withVideoPosterFrame(url: string): string {
  return url.includes("#") ? url : `${url}#t=0.1`;
}

/**
 * Screen 4 (F2b): BMKG weather card + CATATAN CUACA K3, unskippable induction video,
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
  const [videoCompleted, setVideoCompleted] = useState(false);
  /** Set when the quiz passes: the verdict card shows, then routes to Beranda. */
  const [activated, setActivated] = useState<{ pointsAwarded: number; expiresAt?: string | null } | null>(null);
  const maxWatchedRef = useRef(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [wrongIds, setWrongIds] = useState<Record<string, boolean>>({});
  const [quizFeedback, setQuizFeedback] = useState<string | null>(null);

  const statusQuery = useQuery({
    queryKey: ["induction", "status"],
    queryFn: () => apiFetch<InductionStatusResponse>("/api/induction/status"),
    enabled: Boolean(user),
  });

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (
        !event.origin.includes("youtube.com") &&
        !event.origin.includes("youtube-nocookie.com")
      ) {
        return;
      }
      if (typeof event.data !== "string") return;
      try {
        const parsed = JSON.parse(event.data) as {
          event?: string;
          info?: number | { playerState?: number };
        };
        const ended =
          (parsed.event === "onStateChange" && parsed.info === 0) ||
          (parsed.event === "infoDelivery" &&
            typeof parsed.info === "object" &&
            parsed.info !== null &&
            parsed.info.playerState === 0);
        if (ended) {
          setVideoCompleted(true);
        }
      } catch {
        // ignore non-JSON messages
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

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
      setActivated({ pointsAwarded: data.pointsAwarded || 10, expiresAt: data.expiresAt });
    },
    onError: (err) => {
      if (!(err instanceof ApiError)) return;
      if (err.code === "QUIZ_FAILED" || err.code === "INVALID_INPUT") {
        void statusQuery.refetch();
      }
      if (err.code === "QUIZ_FAILED") {
        setQuizFeedback("Masih ada jawaban yang kurang tepat. Periksa penjelasan lalu coba lagi.");
      }
    },
  });

  if (activated) {
    return (
      <VerdictCard
        tone="safe"
        title="Induksi selesai"
        detail={`Akses aktif. +${activated.pointsAwarded} poin K3.`}
        onDone={() => navigate("/worker", {
          replace: true,
          state: { justActivated: true, pointsAwarded: activated.pointsAwarded, expiresAt: activated.expiresAt },
        })}
      />
    );
  }

  if (userLoading || statusQuery.isLoading) {
    return (
      <GlassCard>
        <p className="type-subhead" style={{ color: "var(--text-secondary)" }}>
          Memuat materi induksi &amp; cuaca BMKG...
        </p>
      </GlassCard>
    );
  }

  if (!user) {
    return (
      <GlassCard className="space-y-3">
        <h2 className="type-title-3">Masuk Diperlukan</h2>
        <AppleButton onClick={() => navigate("/login")}>Ke Halaman Masuk</AppleButton>
      </GlassCard>
    );
  }

  if (user.accessStatus === "blocked") {
    return (
      <GlassCard
        padding="lg"
        className="space-y-2"
        style={{ backgroundColor: "var(--k3-danger-soft)" }}
      >
        <div className="flex items-center gap-2" style={{ color: "var(--k3-danger)" }}>
          <ShieldAlert className="h-5 w-5" />
          <h1 className="type-title-3">Akses Diblokir</h1>
        </div>
        <p className="type-footnote" style={{ color: "var(--text-primary)" }}>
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
          <h1 className="type-title-2">Akses tetap aktif (maks. 24 jam)</h1>
        </div>
        <p className="type-subhead" style={{ color: "var(--text-secondary)" }}>
          Induksi harian Anda sudah selesai dan akses aktif.
        </p>
        <AppleButton fullWidth onClick={() => navigate("/worker")}>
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
        <h2 className="type-title-3">Pemeriksaan APD Belum Selesai</h2>
        <p className="type-subhead" style={{ color: "var(--text-secondary)" }}>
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
  const advisoryNote = data?.weather.activeNote ?? null;

  const activeModule = data?.activeModules[0] ?? null;
  const quiz = data?.f2bQuiz ?? [];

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
  const youtubeEmbedUrl =
    getYouTubeEmbedUrl(activeModule?.videoUrl ?? "") ??
    (videoFallbackMode || !activeModule?.videoUrl
      ? getYouTubeEmbedUrl(DEFAULT_INDUCTION_YOUTUBE_URL)
      : null);

  return (
    <div className="space-y-5">
      <div>
        <p className="type-footnote font-semibold" style={{ color: "var(--tint-primary)" }}>
          Tahap F2b · Briefing &amp; Kuis K3
        </p>
        <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="type-large-title">Induksi Harian</h1>
          <StatusLabel status={user.accessStatus} />
        </div>
      </div>

      <GlassCard aria-label="Informasi Cuaca BMKG" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CloudRainWind className="h-5 w-5" style={{ color: "var(--tint-primary)" }} />
            <h2 className="type-headline">Cuaca Maritim BMKG</h2>
          </div>
          <span className="type-footnote font-semibold" style={{ color: "var(--tint-primary)" }}>
            {snapshot?.condition ?? "Data BMKG"}
          </span>
        </div>

        {snapshot ? (
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-[10px] bg-[var(--fill)] p-3">
              <span className="block type-caption" style={{ color: "var(--text-secondary)" }}>
                Angin / Gust
              </span>
              <span className="mt-1 flex items-center gap-1 type-title-3 apple-tabular">
                <Wind className="h-4 w-4 shrink-0" style={{ color: "var(--tint-primary)" }} />
                <span>{snapshot.windKnots} kt</span>
              </span>
              <span className="block type-caption apple-tabular" style={{ color: "var(--text-secondary)" }}>
                Gust {snapshot.gustKnots} kt · {snapshot.windDir}
              </span>
            </div>
            <div className="rounded-[10px] bg-[var(--fill)] p-3">
              <span className="block type-caption" style={{ color: "var(--text-secondary)" }}>
                Gelombang / Visibilitas
              </span>
              <span className="mt-1 block type-title-3 apple-tabular">
                {snapshot.waveMeters} m
              </span>
              <span className="block type-caption apple-tabular" style={{ color: "var(--text-secondary)" }}>
                Visibilitas {snapshot.visibilityKm} km
              </span>
            </div>
          </div>
        ) : null}

        {advisoryNote ? (
          <div
            className="rounded-xl p-3 space-y-1.5"
            style={{ backgroundColor: "var(--k3-warn-soft)" }}
          >
            <p className="type-footnote font-semibold" style={{ color: "var(--k3-warn)" }}>
              Catatan Cuaca K3
            </p>
            <p className="type-subhead leading-relaxed" style={{ color: "var(--text-primary)" }}>
              {advisoryNote.meaningText}
            </p>
            {advisoryNote.precautions.length > 0 ? (
              <ul className="list-disc space-y-1 pl-4 type-footnote" style={{ color: "var(--text-secondary)" }}>
                {advisoryNote.precautions.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        <p className="type-caption" style={{ color: "var(--text-secondary)" }}>
          Catatan: informasi cuaca bersifat himbauan keselamatan (advisory); keputusan operasional
          tetap berada di pengawas terminal.
        </p>

        <label className="flex items-start gap-2.5 rounded-[10px] bg-[var(--fill)] px-3 py-2.5 type-footnote cursor-pointer">
          <input
            type="checkbox"
            checked={weatherAck}
            onChange={(e) => setWeatherAck(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded accent-[var(--tint-primary)]"
          />
          <span>Saya telah membaca dan memahami informasi cuaca K3 sebelum bekerja.</span>
        </label>
      </GlassCard>

      <GlassCard className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <Video className="h-4 w-4" style={{ color: "var(--tint-primary)" }} />
              <h2 className="type-headline">
                {activeModule?.title ?? "Video Induksi Keselamatan"}
              </h2>
            </div>
            {activeModule?.sourceClusterNote ? (
              <p className="mt-0.5 type-footnote" style={{ color: "var(--text-secondary)" }}>
                Fokus hari ini: {activeModule.sourceClusterNote}
              </p>
            ) : null}
          </div>
          {videoCompleted ? (
            <span
              className="inline-flex shrink-0 items-center gap-1 type-footnote font-semibold"
              style={{ color: "var(--k3-safe)" }}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Selesai
            </span>
          ) : null}
        </div>

        {!youtubeEmbedUrl && activeModule?.videoUrl ? (
          <video
            ref={videoRef}
            src={withVideoPosterFrame(activeModule.videoUrl)}
            controls
            playsInline
            preload="metadata"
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
            className="aspect-video w-full rounded-xl bg-black object-contain"
          />
        ) : youtubeEmbedUrl ? (
          <div className="space-y-3">
            <iframe
              ref={iframeRef}
              src={youtubeEmbedUrl}
              title={activeModule?.title ?? "Video Induksi Keselamatan"}
              className="aspect-video w-full rounded-xl bg-black"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              onLoad={() => {
                iframeRef.current?.contentWindow?.postMessage(
                  JSON.stringify({ event: "listening" }),
                  "*",
                );
              }}
            />
            {videoCompleted ? (
              <p className="type-footnote font-semibold" style={{ color: "var(--k3-safe)" }}>
                Video induksi selesai ditonton. Silakan jawab kuis di bawah.
              </p>
            ) : IS_DEMO_SIM_ENABLED ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="type-footnote" style={{ color: "var(--text-secondary)" }}>
                  Tonton video induksi atau lewati untuk melanjutkan demo.
                </p>
                <AppleButton
                  variant="secondary"
                  size="sm"
                  onClick={() => setVideoCompleted(true)}
                >
                  <SkipForward className="h-4 w-4" />
                  <span>Lewati Video (Demo)</span>
                </AppleButton>
              </div>
            ) : (
              <p className="type-footnote" style={{ color: "var(--text-secondary)" }}>
                Tonton video hingga selesai untuk membuka pengaktifan akses.
              </p>
            )}
          </div>
        ) : null}
      </GlassCard>

      <GlassCard className="space-y-4">
        <div className="flex items-center gap-2">
          <HelpCircle className="h-4 w-4" style={{ color: "var(--tint-primary)" }} />
          <h2 className="type-headline">
            Kuis Singkat Induksi ({quiz.length} Pertanyaan)
          </h2>
        </div>

        <div className="space-y-4">
          {quiz.map((q, qIdx) => {
            const isWrong = Boolean(wrongIds[q.id]);
            return (
              <div
                key={q.id}
                className="rounded-xl p-3.5 space-y-2.5"
                style={{
                  backgroundColor: isWrong ? "var(--k3-danger-soft)" : "var(--fill)",
                }}
              >
                <p className="type-subhead font-semibold">
                  {qIdx + 1}. {q.question}
                </p>
                <div className="space-y-1.5">
                  {q.options.map((opt, optIdx) => {
                    const selected = answers[q.id] === optIdx;
                    return (
                      <label
                        key={optIdx}
                        className="flex items-start gap-2.5 rounded-[10px] px-3 py-2.5 type-footnote leading-relaxed cursor-pointer"
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          color: selected ? "var(--tint-primary)" : "var(--text-primary)",
                          fontWeight: selected ? 600 : 400,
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
                    className="rounded-xl px-3 py-2 type-footnote font-medium"
                    style={{
                      backgroundColor: "var(--bg-surface)",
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
          <p className="type-footnote font-semibold" style={{ color: "var(--k3-danger)" }}>
            {quizFeedback}
          </p>
        ) : null}

        {completeMutation.isError &&
        !(completeMutation.error instanceof ApiError && completeMutation.error.code === "QUIZ_FAILED") ? (
          <p className="type-footnote font-semibold" style={{ color: "var(--k3-danger)" }}>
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
          Selesaikan Induksi &amp; Aktifkan Akses (+10 Poin)
        </AppleButton>
      </GlassCard>
    </div>
  );
}
