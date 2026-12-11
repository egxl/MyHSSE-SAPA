import { useCallback, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AccessStatus,
  AppealDecision,
  CalibrationConfig,
  PpeAiOutcome,
  ReportCategory,
  ReportDecision,
  SanctionLevel,
  SanctionSeverity,
  StopWorkHazardType,
  TierName,
  UserRole,
  WeatherTemplateKey,
} from "@sapa/shared";
import { getDemoAs } from "./demoIdentity";
import { broadcastChanged, shouldBroadcast } from "./demoSync";

/**
 * Enables the demo simulator UI in local Vite dev or when `VITE_ENABLE_DEMO_SIM="true"`.
 */
export const IS_DEMO_SIM_ENABLED =
  import.meta.env.VITE_ENABLE_DEMO_SIM === "true" || import.meta.env.DEV;

export interface PublicUser {
  id: string;
  myhsseId: string;
  name: string;
  role: UserRole;
  workerType: string;
  companyId: string | null;
  photoUrl: string | null;
  uuPdpConsentAt: string | null;
  faceVerifiedAt: string | null;
  faceFailCount: number;
  accessStatus: AccessStatus;
  createdAt: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message?: string, details?: unknown) {
    super(message ?? code);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const DEMO_KEY_STORAGE_KEY = "sapa-demo-key";
export const DEMO_KEY_REQUIRED_EVENT = "sapa:demo-key-required";

export function getDemoKey(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = window.localStorage.getItem(DEMO_KEY_STORAGE_KEY);
    return stored && stored.trim() ? stored.trim() : null;
  } catch {
    return null;
  }
}

export function setDemoKey(key: string): void {
  if (typeof window === "undefined") return;
  const trimmed = key.trim();
  if (trimmed) window.localStorage.setItem(DEMO_KEY_STORAGE_KEY, trimmed);
  else window.localStorage.removeItem(DEMO_KEY_STORAGE_KEY);
}

/**
 * Typed JSON fetch wrapper targeting same-origin `/api/*` endpoints with session cookies.
 * Adds the presenter key (`X-Demo-Key`) when one is saved, and the per-iframe identity override
 * (`X-Demo-As`) when this page runs as a demo pane.
 */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const demoKey = getDemoKey();
  if (demoKey && !headers.has("X-Demo-Key")) {
    headers.set("X-Demo-Key", demoKey);
  }
  const demoAs = getDemoAs();
  if (demoAs && !headers.has("X-Demo-As")) {
    headers.set("X-Demo-As", demoAs);
  }
  const hasBody = init.body !== undefined && init.body !== null;
  const isFormData = typeof FormData !== "undefined" && init.body instanceof FormData;

  if (hasBody && !isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const errRecord =
      parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
    const code =
      errRecord && typeof errRecord.error === "string"
        ? errRecord.error
        : `HTTP_${response.status}`;
    const message =
      errRecord && typeof errRecord.message === "string" ? errRecord.message : code;
    if (code === "DEMO_KEY_REQUIRED" && typeof window !== "undefined") {
      window.dispatchEvent(new Event(DEMO_KEY_REQUIRED_EVENT));
    }
    throw new ApiError(response.status, code, message, parsed);
  }

  const changed = shouldBroadcast(path, init.method, true);
  if (changed) broadcastChanged({ reset: changed.reset });

  return parsed as T;
}

export const CURRENT_USER_QUERY_KEY = ["auth", "me"] as const;

const LAST_WORKER_STORAGE_KEY = "sapa-sim-last-worker";
export const DEFAULT_WORKER_MYHSSE_ID = "MH-27-04812";
const LAST_OFFICER_STORAGE_KEY = "sapa-sim-last-officer";
export const DEFAULT_OFFICER_MYHSSE_ID = "GATE-01";
export const DEFAULT_INDUCTION_YOUTUBE_URL = "https://www.youtube.com/watch?v=YEbokogcmRw";

export function getLastWorkerMyhsseId(): string {
  if (typeof window === "undefined") {
    return DEFAULT_WORKER_MYHSSE_ID;
  }
  const stored = window.localStorage.getItem(LAST_WORKER_STORAGE_KEY);
  return stored && stored.trim().length > 0 ? stored : DEFAULT_WORKER_MYHSSE_ID;
}

export function setLastWorkerMyhsseId(myhsseId: string): void {
  if (typeof window === "undefined") {
    return;
  }
  const trimmed = myhsseId.trim();
  if (trimmed.length > 0) {
    window.localStorage.setItem(LAST_WORKER_STORAGE_KEY, trimmed);
  }
}

export function getLastOfficerMyhsseId(): string {
  if (typeof window === "undefined") {
    return DEFAULT_OFFICER_MYHSSE_ID;
  }
  const stored = window.localStorage.getItem(LAST_OFFICER_STORAGE_KEY);
  return stored && stored.trim().length > 0 ? stored : DEFAULT_OFFICER_MYHSSE_ID;
}

export function setLastOfficerMyhsseId(myhsseId: string): void {
  if (typeof window === "undefined") {
    return;
  }
  const trimmed = myhsseId.trim();
  if (trimmed.length > 0) {
    window.localStorage.setItem(LAST_OFFICER_STORAGE_KEY, trimmed);
  }
}

export function getYouTubeEmbedUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
  let videoId: string | null = null;

  if (host === "youtu.be") {
    videoId = parsed.pathname.split("/").filter(Boolean)[0] ?? null;
  } else if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
    if (parsed.pathname === "/watch") {
      videoId = parsed.searchParams.get("v");
    } else if (parsed.pathname.startsWith("/embed/") || parsed.pathname.startsWith("/shorts/")) {
      videoId = parsed.pathname.split("/")[2] ?? null;
    }
  }

  if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
    return null;
  }

  return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1&enablejsapi=1`;
}

export function getPostLoginRoute(user: PublicUser): string {
  if (user.role !== "worker") {
    return "/dashboard";
  }
  if (user.accessStatus === "blocked") {
    return "/worker/blocked";
  }
  if (user.accessStatus === "unverified") {
    return "/f1";
  }
  if (user.accessStatus === "active") {
    return "/worker";
  }
  return "/f2a";
}

/**
 * Fetches the authenticated user via `GET /api/auth/me`.
 * Returns `null` when unauthenticated (`401`) so shells can render pre-login state cleanly.
 */
export function useCurrentUser(refetchInterval: number | false = false) {
  const query = useQuery({
    queryKey: CURRENT_USER_QUERY_KEY,
    queryFn: async (): Promise<PublicUser | null> => {
      try {
        const data = await apiFetch<{ user: PublicUser }>("/api/auth/me");
        if (data.user.role === "worker") {
          setLastWorkerMyhsseId(data.user.myhsseId);
        } else {
          setLastOfficerMyhsseId(data.user.myhsseId);
        }
        return data.user;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          return null;
        }
        throw err;
      }
    },
    staleTime: 15_000,
    refetchInterval: (query) => query.state.data ? refetchInterval : false,
    retry: false,
  });

  return {
    ...query,
    user: query.data ?? null,
  };
}

export interface LoginPayload {
  myhsseId: string;
  pin: string;
}

/**
 * Authenticates a user via `POST /api/auth/login`.
 */
export function useLogin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: LoginPayload) =>
      apiFetch<{ user: PublicUser }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (data) => {
      if (data.user.role === "worker") {
        setLastWorkerMyhsseId(data.user.myhsseId);
      } else {
        setLastOfficerMyhsseId(data.user.myhsseId);
      }
      queryClient.setQueryData(CURRENT_USER_QUERY_KEY, data.user);
      void queryClient.invalidateQueries();
    },
  });
}

/**
 * Clears the active session cookie via `POST /api/auth/logout`.
 */
export function useLogout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () =>
      apiFetch<{ ok: boolean }>("/api/auth/logout", {
        method: "POST",
      }),
    onSuccess: () => {
      queryClient.setQueryData(CURRENT_USER_QUERY_KEY, null);
      void queryClient.invalidateQueries();
    },
  });
}

export interface DemoSwitchPayload {
  myhsseId?: string;
  role?: UserRole;
  userId?: string;
}

/**
 * Switches the active demo session cookie via `POST /api/auth/demo-switch`.
 */
export function useDemoSwitch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: DemoSwitchPayload) =>
      apiFetch<{ user: PublicUser }>("/api/auth/demo-switch", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (data) => {
      if (data.user.role === "worker") {
        setLastWorkerMyhsseId(data.user.myhsseId);
      } else {
        setLastOfficerMyhsseId(data.user.myhsseId);
      }
      queryClient.setQueryData(CURRENT_USER_QUERY_KEY, data.user);
      void queryClient.invalidateQueries();
    },
  });
}

/**
 * Resets demo D1 tables back to seed state via `POST /api/sim/reset`.
 */
export function useDemoReset() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () =>
      apiFetch<{ ok: boolean; reset: boolean }>("/api/sim/reset", {
        method: "POST",
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      window.dispatchEvent(new Event(DEMO_RESET_EVENT));
    },
  });
}

export const DEMO_RESET_EVENT = "sapa:demo-reset";

/**
 * Counter that increases after every successful demo reset, from any button that triggers it.
 * Use it as a React `key` to drop component-local state (success messages, drafts) on reset.
 */
export function useDemoGeneration(): number {
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    const bump = () => setGeneration((value) => value + 1);
    window.addEventListener(DEMO_RESET_EVENT, bump);
    return () => window.removeEventListener(DEMO_RESET_EVENT, bump);
  }, []);
  return generation;
}

export type SimAiPreset = "lolos" | "ragu" | "tidak_lengkap";

const SIM_PRESET_STORAGE_KEY = "sapa-sim-ai-preset";
const SIM_PRESET_EVENT = "sapa:sim-preset-change";

const PRESET_TO_OUTCOME: Record<SimAiPreset, PpeAiOutcome> = {
  lolos: "passed",
  ragu: "review",
  tidak_lengkap: "incomplete",
};

function readStoredSimPreset(): SimAiPreset {
  if (typeof window === "undefined") {
    return "lolos";
  }
  const stored = window.localStorage.getItem(SIM_PRESET_STORAGE_KEY);
  if (stored === "lolos" || stored === "ragu" || stored === "tidak_lengkap") {
    return stored;
  }
  return "lolos";
}

/**
 * Shared simulator AI outcome preset (`lolos`, `ragu`, `tidak_lengkap`) synced across tabs/sheets.
 */
export function useSimPreset() {
  const [preset, setPresetState] = useState<SimAiPreset>(() => readStoredSimPreset());

  useEffect(() => {
    const sync = () => setPresetState(readStoredSimPreset());
    window.addEventListener(SIM_PRESET_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(SIM_PRESET_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const setPreset = useCallback((next: SimAiPreset) => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(SIM_PRESET_STORAGE_KEY, next);
      window.dispatchEvent(new Event(SIM_PRESET_EVENT));
    }
    setPresetState(next);
  }, []);

  return {
    preset,
    outcome: PRESET_TO_OUTCOME[preset],
    setPreset,
  };
}

export interface ZoneItem {
  id: string;
  code: string;
  name: string;
  isToolZone: boolean;
}

export interface ZonePingResponse {
  recorded: boolean;
  zone: ZoneItem;
  recordedAt: string;
  headsetWarning: boolean;
  focusMissionFailedReason: string | null;
}

export interface ZoneExitResponse {
  exited: boolean;
  alreadyExited: boolean;
  sessionId: string;
  exitedAt: string | null;
  focusMissionPassed?: boolean;
  pointsAwarded: number;
  accessStatus: AccessStatus;
}

export interface ReportSummary {
  id: string;
  clientId: string;
  reporterId: string;
  isAnonymous: boolean;
  reportedTargetUserId: string | null;
  incidentTime: string;
  zoneId: string;
  category: ReportCategory;
  description: string;
  hasPhoto: boolean;
  mergedGroupId: string | null;
  status: "pending" | ReportDecision;
  isLateShift: boolean;
  sanctionSeverity: "light" | "medium" | "heavy" | null;
  safeWayTip: string | null;
  validatedBy: string | null;
  validatedAt: string | null;
}

export interface SubmitReportResponse {
  report: ReportSummary;
  deduplicated: boolean;
}

export interface StopWorkSummary {
  id: string;
  clientId: string;
  reporterId: string;
  zoneId: string;
  hazardType: StopWorkHazardType;
  gpsDetected: boolean;
  status: "active" | "cleared" | "validated" | "unvalidated";
  createdAt: string;
  clearedBy: string | null;
  clearedAt: string | null;
  validatedBy: string | null;
  validatedAt: string | null;
}

export interface SubmitStopWorkResponse {
  event: StopWorkSummary;
  deduplicated: boolean;
}

export interface PointsMeResponse {
  points90d: number;
  tier: TierName;
  nextTier: Exclude<TierName, "Bronze"> | null;
  pointsToNextTier: number;
  todayMissions: {
    inductionDone: boolean;
    focusMissionStatus: "passed" | "failed" | "pending";
    recentReports: {
      id: string;
      category: string;
      status: "pending" | ReportDecision;
      incidentTime: string;
    }[];
  };
}

export interface PointsLeaderboardResponse {
  individual: {
    userId: string;
    name: string;
    workerType: string;
    companyName: string | null;
    points90d: number;
    tier: TierName;
  }[];
  companies: {
    companyId: string;
    name: string;
    type: "PBM" | "vendor" | "koperasi_tkbm" | "angkutan";
    workerCount: number;
    inductionPct: number;
    avgPoints90d: number;
    validReportsCount: number;
    tier: TierName;
    needsCsmsCoaching: boolean;
  }[];
}

export interface WeatherInfoK3Response {
  snapshot: {
    id: string;
    source: "bmkg" | "fallback";
    windKnots: number;
    gustKnots: number;
    windDir: string;
    condition: string;
    waveMeters: number;
    visibilityKm: number;
    fetchedAt: string;
  } | null;
  suggestedTemplate: WeatherTemplateKey;
  activeNote: {
    id: string;
    templateKey: WeatherTemplateKey;
    meaningText: string;
    precautions: string[];
    quizQuestion: unknown;
    publishedAt: string | null;
  } | null;
  isGeneralFallback: boolean;
  violations7d: {
    id: string;
    zoneId: string;
    zoneName: string;
    category: string;
    incidentTime: string;
    safeWayTip: string | null;
    validatedAt: string | null;
  }[];
  dangerZones: {
    zoneId: string;
    zoneName: string;
    incidents30d: number;
    incidents90d: number;
    violations30d: number;
    nearMisses30d: number;
  }[];
}

export interface SanctionAppeal {
  id: string;
  sanctionId: string;
  userId: string;
  reason: string;
  witnessNote: string | null;
  deadlineAt: string;
  hsseDecision: AppealDecision | "pending";
  scDecision: Exclude<AppealDecision, "escalated"> | "pending";
  decidedAt: string | null;
  hasEvidencePhoto: boolean;
  isOverdue: boolean;
}

interface SanctionDetails {
  id: string;
  userId: string;
  reportId: string;
  severity: SanctionSeverity;
  level: SanctionLevel;
  blockDays: number | null;
  blockedUntil: string | null;
  status: "active" | "appealed" | "revoked" | "completed";
}

export interface MySanction extends SanctionDetails {
  report: {
    id: string;
    category: string;
    description: string;
    incidentTime: string;
    zoneId: string;
    validatedAt: string | null;
  };
  appeal: SanctionAppeal | null;
}

export interface DashboardAppeal extends SanctionAppeal {
  sanction: SanctionDetails;
  worker?: { name: string | null; myhsseId: string | null };
  report?: { category: ReportCategory | null; zoneName: string | null };
}

export interface DashboardInductionModule {
  id: string;
  title: string;
  videoUrl: string;
  durationSec: number;
  quizJson: string;
  status: "draft" | "approved" | "active";
  sourceClusterNote: string | null;
  scheduledForDate: string | null;
}

export interface DashboardOverviewResponse {
  kpis: {
    workersInArea: number;
    ppePassCount: number;
    ppePassPct: number;
    inductionPassedCount: number;
    inductionPct: number;
    pendingReports: number;
    activeStopWork: number;
    openAppeals: number;
    blockedUsers: number;
  };
  /** Daily series for the last 7 Jakarta days, oldest first; the last entry is today. */
  trends7d: {
    days: string[];
    ppePassPct: number[];
    inductionPct: number[];
    reports: number[];
    stopWork: number[];
  };
  heatmapZones: {
    zoneId: string;
    code: string;
    name: string;
    isToolZone: boolean;
    density: number;
    reports7d: number;
    incidents90d: number;
  }[];
  dangerZones: (WeatherInfoK3Response["dangerZones"][number] & {
    trend: "up" | "down" | "flat";
  })[];
  incidentChronologies90d: {
    id: string;
    zoneId: string;
    zoneName: string;
    occurredAt: string;
    summary: string;
    chronology: string;
  }[];
  inductionDrafts: {
    modules: DashboardInductionModule[];
    clusterSuggestion: {
      zoneId: string;
      zoneName: string;
      category: string;
      reportCount: number;
    } | null;
  };
}

export interface WeatherNotePayload {
  templateKey: WeatherTemplateKey;
  meaningText: string;
  precautions: string[];
  quizQuestion: {
    id: string;
    question: string;
    options: string[];
    correctIndex: number;
    explanation?: string;
  } | null;
}

export const DASHBOARD_POLL_MS = 2500;
export const DASHBOARD_OVERVIEW_QUERY_KEY = ["dashboard", "overview"] as const;
export const DASHBOARD_APPEALS_QUERY_KEY = ["sanctions", "appeals"] as const;
const WEATHER_INFO_QUERY_KEY = ["weather", "info-k3"] as const;
const POINTS_LEADERBOARD_QUERY_KEY = ["points", "leaderboard"] as const;

export function useDashboardOverview(userId: string | undefined) {
  return useQuery({
    queryKey: [...DASHBOARD_OVERVIEW_QUERY_KEY, userId],
    queryFn: ({ signal }) => apiFetch<DashboardOverviewResponse>("/api/dashboard/overview", { signal }),
    enabled: Boolean(userId),
    refetchInterval: DASHBOARD_POLL_MS,
  });
}

export function useDashboardCalibration(enabled: boolean) {
  return useQuery({
    queryKey: ["config", "calibration"],
    queryFn: ({ signal }) => apiFetch<{ calibration: CalibrationConfig }>("/api/config/calibration", { signal }),
    enabled,
    refetchInterval: DASHBOARD_POLL_MS,
  });
}

export function usePublishWeatherNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: WeatherNotePayload) =>
      apiFetch<{ note: NonNullable<WeatherInfoK3Response["activeNote"]> }>("/api/weather/notes", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: WEATHER_INFO_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: ["induction", "status"] }),
    ]),
  });
}

export function useDashboardAppeals(reviewerId: string) {
  return useQuery({
    queryKey: [...DASHBOARD_APPEALS_QUERY_KEY, "queue", reviewerId],
    queryFn: ({ signal }) => apiFetch<{ appeals: DashboardAppeal[] }>("/api/sanctions/appeals", { signal }),
    refetchInterval: DASHBOARD_POLL_MS,
  });
}

export function useDashboardAppealPhoto(reviewerId: string, appealId: string) {
  return useQuery({
    queryKey: [...DASHBOARD_APPEALS_QUERY_KEY, "photo", reviewerId, appealId],
    queryFn: ({ signal }) => apiFetch<{ evidencePhotoRef: string }>(
      `/api/sanctions/appeals/${encodeURIComponent(appealId)}/photo`, { signal },
    ),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

export function useDecideDashboardAppeal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: AppealDecision }) =>
      apiFetch<{ id: string; decision: AppealDecision; decidedAt: string | null }>(
        `/api/sanctions/appeals/${encodeURIComponent(id)}/decide`, {
          method: "POST",
          body: JSON.stringify({ decision }),
        },
      ),
    onSettled: async (_result, error) => {
      if (!error || (error instanceof ApiError && error.status === 409)) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: [...DASHBOARD_APPEALS_QUERY_KEY, "queue"] }),
          queryClient.invalidateQueries({ queryKey: DASHBOARD_OVERVIEW_QUERY_KEY }),
          queryClient.invalidateQueries({ queryKey: POINTS_LEADERBOARD_QUERY_KEY }),
        ]);
      }
    },
  });
}

export function useApproveDashboardInductionModule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<{ module: DashboardInductionModule }>(
      `/api/dashboard/induction-modules/${encodeURIComponent(id)}/approve`, { method: "POST" },
    ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: DASHBOARD_OVERVIEW_QUERY_KEY }),
  });
}

export interface SubmitAppealPayload {
  reason: string;
  evidencePhotoDataUrl?: string | null;
  witnessNote?: string | null;
}

export interface SubmitAppealResponse {
  id: string;
  sanctionId: string;
  deadlineAt: string;
}

export function useMyPoints(userId: string | undefined) {
  return useQuery({
    queryKey: ["points", "me", userId],
    queryFn: () => apiFetch<PointsMeResponse>("/api/points/me"),
    enabled: Boolean(userId),
    refetchInterval: 3_000,
  });
}

export function usePointsLeaderboard(enabled: boolean, refetchInterval: number | false = false) {
  return useQuery({
    queryKey: POINTS_LEADERBOARD_QUERY_KEY,
    queryFn: ({ signal }) => apiFetch<PointsLeaderboardResponse>("/api/points/leaderboard", { signal }),
    enabled,
    staleTime: 30_000,
    refetchInterval,
  });
}

export function useWeatherInfoK3(enabled: boolean, refetchInterval: number | false = false) {
  return useQuery({
    queryKey: WEATHER_INFO_QUERY_KEY,
    queryFn: ({ signal }) => apiFetch<WeatherInfoK3Response>("/api/weather/info-k3", { signal }),
    enabled,
    staleTime: 30_000,
    refetchInterval,
  });
}

export function useMySanctions(userId: string | undefined) {
  return useQuery({
    queryKey: ["sanctions", "my", userId],
    queryFn: () => apiFetch<{ sanctions: MySanction[] }>("/api/sanctions/my"),
    enabled: Boolean(userId),
    refetchInterval: 3_000,
  });
}

export function useSubmitAppeal() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ sanctionId, payload }: { sanctionId: string; payload: SubmitAppealPayload }) =>
      apiFetch<SubmitAppealResponse>(`/api/sanctions/${encodeURIComponent(sanctionId)}/appeal`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["sanctions", "my"] }),
  });
}

export interface ReportTarget {
  id: string;
  myhsseId: string;
  name: string;
  workerType: string;
  companyName: string | null;
}

/**
 * Workers the current user can name as the violator in a report (excludes themselves).
 */
export function useReportTargets() {
  return useQuery({
    queryKey: ["reports", "targets"],
    queryFn: async () => (await apiFetch<{ targets: ReportTarget[] }>("/api/reports/targets")).targets,
    staleTime: 5 * 60 * 1000,
  });
}

export function useZones(enabled = true) {
  return useQuery({
    queryKey: ["zones"],
    queryFn: async () => (await apiFetch<{ zones: ZoneItem[] }>("/api/zones")).zones,
    enabled,
    staleTime: Infinity,
  });
}

export function useZonePing() {
  return useMutation({
    scope: { id: "zone-presence" },
    networkMode: "always",
    mutationFn: (payload: {
      zoneId: string;
      openedInOperatingZone: boolean;
      headsetConnected: boolean;
    }) =>
      apiFetch<ZonePingResponse>("/api/zones/ping", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  });
}

export function useZoneExit() {
  const queryClient = useQueryClient();
  return useMutation({
    scope: { id: "zone-presence" },
    networkMode: "always",
    mutationFn: () => apiFetch<ZoneExitResponse>("/api/zones/exit", { method: "POST" }),
    onSuccess: ({ accessStatus }) => {
      queryClient.setQueryData<PublicUser | null>(CURRENT_USER_QUERY_KEY, (user) =>
        user ? { ...user, accessStatus } : user,
      );
      void queryClient.invalidateQueries({ queryKey: CURRENT_USER_QUERY_KEY });
    },
  });
}

interface SimState {
  zoneId: string;
  isMoving: boolean;
  headsetConnected: boolean;
}

const SIM_STATE_STORAGE_KEY = "sapa-sim-state";
const SIM_STATE_EVENT = "sapa:sim-state-change";
const DEFAULT_SIM_STATE: SimState = {
  zoneId: "zone-gate-1",
  isMoving: false,
  headsetConnected: false,
};

function readStoredSimState(): SimState {
  try {
    const stored: Partial<SimState> | null = JSON.parse(
      window.localStorage.getItem(SIM_STATE_STORAGE_KEY) ?? "null",
    );
    return {
      zoneId: typeof stored?.zoneId === "string" && stored.zoneId
        ? stored.zoneId
        : DEFAULT_SIM_STATE.zoneId,
      isMoving: stored?.isMoving === true,
      headsetConnected: stored?.headsetConnected === true,
    };
  } catch {
    return DEFAULT_SIM_STATE;
  }
}

export function useSimState() {
  const simPreset = useSimPreset();
  const { setPreset } = simPreset;
  const [state, setState] = useState(readStoredSimState);

  useEffect(() => {
    const sync = () => setState(readStoredSimState());
    window.addEventListener(SIM_STATE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(SIM_STATE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const update = useCallback((patch: Partial<SimState>) => {
    const next = { ...readStoredSimState(), ...patch };
    window.localStorage.setItem(SIM_STATE_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(SIM_STATE_EVENT));
  }, []);

  return {
    ...simPreset,
    ...state,
    setZoneId: (zoneId: string) => update({ zoneId }),
    setIsMoving: (isMoving: boolean) => update({ isMoving }),
    setHeadsetConnected: (headsetConnected: boolean) => update({ headsetConnected }),
    resetSimState: () => {
      update(DEFAULT_SIM_STATE);
      setPreset("lolos");
    },
  };
}
