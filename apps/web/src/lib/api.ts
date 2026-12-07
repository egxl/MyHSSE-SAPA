import { useCallback, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AccessStatus,
  PpeAiOutcome,
  ReportCategory,
  ReportDecision,
  StopWorkHazardType,
  UserRole,
} from "@sapa/shared";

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

/**
 * Typed JSON fetch wrapper targeting same-origin `/api/*` endpoints with session cookies.
 */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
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
    throw new ApiError(response.status, code, message, parsed);
  }

  return parsed as T;
}

export const CURRENT_USER_QUERY_KEY = ["auth", "me"] as const;

/**
 * Fetches the authenticated user via `GET /api/auth/me`.
 * Returns `null` when unauthenticated (`401`) so shells can render pre-login state cleanly.
 */
export function useCurrentUser() {
  const query = useQuery({
    queryKey: CURRENT_USER_QUERY_KEY,
    queryFn: async (): Promise<PublicUser | null> => {
      try {
        const data = await apiFetch<{ user: PublicUser }>("/api/auth/me");
        return data.user;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          return null;
        }
        throw err;
      }
    },
    staleTime: 15_000,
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
    },
  });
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
