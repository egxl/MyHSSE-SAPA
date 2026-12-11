import type { SimAiPreset } from "../lib/api";
import { ANDI, HSSE, JOKO, type ScenarioName } from "./scenarios";

/** Who performs an action: the worker pane's user or the dashboard pane's user. */
export type DemoActor = "worker" | "dashboard";

export type DemoAction =
  | { kind: "verifyFace" }
  | { kind: "ppeCheck"; preset: SimAiPreset }
  | { kind: "gateDecision"; decision: "approved" | "retake" }
  | { kind: "f2bComplete" }
  | { kind: "pingZone"; zoneId: string }
  | { kind: "report"; zoneId: string; category: "near_miss" | "phone_headset" | "ppe_incomplete" | "tool_lane_walk"; description: string }
  | { kind: "stopWork"; zoneId: string; hazardType: "blind_spot" | "unstable_load" | "severe_weather" | "other_life_threat" }
  | { kind: "appeal"; reason: string };

export interface DemoStep {
  id: string;
  chapter: string;
  title: string;
  talkingPoints: string[];
  /** Apply this scenario first when it differs from the one currently applied. */
  scenario?: ScenarioName;
  /** Worker pane target: optional identity switch and the path to show. */
  worker?: { as?: string; path: string };
  dashboard?: { as?: string; path: string };
  /** Zone the dashboard map centres on (adds ?focus= to the dashboard path). */
  focusZone?: string;
  /** Run in order, each as the pane user named by the action's `actor` (default: the pane that acts). */
  actions?: DemoAction[];
  /** How long autoplay stays on this step. Default 8 s. */
  durationMs?: number;
}

export const DEFAULT_STEP_DURATION_MS = 8000;

/**
 * Dashboard path for a step: the step's own path plus `focus` for its zone, and `orbit=1`
 * while autoplay runs so the map keeps a slow idle drift. Existing query params are kept.
 */
export function dashboardPathFor(step: DemoStep, options: { orbit?: boolean } = {}): string | null {
  if (!step.dashboard) return null;
  const [path, query = ""] = step.dashboard.path.split("?");
  const params = new URLSearchParams(query);
  if (step.focusZone && params.get("view") === "map") params.set("focus", step.focusZone);
  if (options.orbit && params.get("view") === "map") params.set("orbit", "1");
  const rest = params.toString();
  return rest ? `${path}?${rest}` : path;
}

export const DEMO_STEPS: DemoStep[] = [
  {
    id: "f1",
    chapter: "Onboarding",
    title: "Masuk & verifikasi wajah (F1)",
    talkingPoints: [
      "Pekerja masuk dengan ID MyHSSE; tidak perlu akun baru.",
      "Persetujuan UU PDP diminta sebelum kamera dipakai.",
      "Liveness gagal dua kali → dialihkan ke Petugas Gate.",
    ],
    scenario: "induction",
    worker: { as: JOKO, path: "/f1" },
    dashboard: { as: HSSE, path: "/dashboard" },
  },
  {
    id: "f2a",
    chapter: "Onboarding",
    title: "Cek APD oleh AI (F2a) — hasil ‘ragu’",
    talkingPoints: [
      "AI menilai helm, rompi, dan sepatu dari foto.",
      "Skor di zona abu-abu → tidak ditolak, diteruskan ke manusia.",
      "Item langsung muncul di antrean Gate pada dashboard.",
    ],
    actions: [{ kind: "verifyFace" }, { kind: "ppeCheck", preset: "ragu" }],
    worker: { path: "/f2a" },
    dashboard: { path: "/dashboard" },
  },
  {
    id: "gate",
    chapter: "Onboarding",
    title: "Gate menyetujui di dashboard",
    talkingPoints: [
      "Petugas Gate atau HSSE melihat skor AI dan memutuskan: setuju atau foto ulang.",
      "Pekerja melihat keputusan tanpa memuat ulang.",
    ],
    actions: [{ kind: "gateDecision", decision: "approved" }],
    worker: { path: "/f2a" },
    dashboard: { path: "/dashboard" },
  },
  {
    id: "f2b",
    chapter: "Onboarding",
    title: "Briefing cuaca & kuis (F2b)",
    talkingPoints: [
      "Briefing singkat memakai cuaca BMKG hari ini.",
      "Kuis tiga soal; lolos → akses aktif 24 jam dan +10 poin.",
    ],
    actions: [{ kind: "f2bComplete" }],
    worker: { path: "/f2b" },
    dashboard: { path: "/dashboard" },
  },
  {
    id: "beranda",
    chapter: "Di lapangan",
    title: "Poin & tier di Beranda",
    talkingPoints: [
      "Poin 90 hari menentukan tier: Bronze → Platinum.",
      "Akses aktif membuka Lapor, Peringkat, dan Stop Work.",
    ],
    worker: { path: "/worker" },
  },
  {
    id: "zone",
    chapter: "Di lapangan",
    title: "Ping zona — pekerja muncul di peta 3D",
    talkingPoints: [
      "Lokasi pekerja tercatat per zona, bukan titik GPS pribadi.",
      "Peta terminal di dashboard menghitung kepadatan secara langsung.",
    ],
    actions: [{ kind: "pingZone", zoneId: "zone-lapangan-c" }],
    worker: { path: "/worker" },
    dashboard: { path: "/dashboard?view=map" },
    focusZone: "zone-lapangan-c",
  },
  {
    id: "report",
    chapter: "Pelaporan",
    title: "Lapor bahaya (near miss)",
    talkingPoints: [
      "Pekerja melapor dalam hitungan detik; foto opsional.",
      "Laporan masuk antrean validasi HSSE; valid → poin, palsu → sanksi.",
    ],
    actions: [
      {
        kind: "report",
        zoneId: "zone-blok-c3",
        category: "near_miss",
        description: "Lashing bar tergeletak di jalur pejalan kaki dekat Blok C3.",
      },
    ],
    worker: { path: "/worker/lapor" },
    dashboard: { path: "/dashboard?view=map" },
    focusZone: "zone-blok-c3",
  },
  {
    id: "stop-work",
    chapter: "Pelaporan",
    title: "Stop Work — banner dashboard",
    talkingPoints: [
      "Satu tombol menghentikan pekerjaan di zona itu.",
      "Banner merah muncul di dashboard HSSE seketika.",
    ],
    actions: [{ kind: "stopWork", zoneId: "zone-blok-c3", hazardType: "unstable_load" }],
    worker: { path: "/worker/stop-work" },
    dashboard: { path: "/dashboard?view=map" },
    focusZone: "zone-blok-c3",
    durationMs: 10_000,
  },
  {
    id: "leaderboard",
    chapter: "Insentif & sanksi",
    title: "Peringkat & tier",
    talkingPoints: [
      "Papan peringkat individu dan perusahaan.",
      "Perusahaan dengan banyak pelanggaran ditandai untuk coaching CSMS.",
    ],
    worker: { path: "/worker/peringkat" },
    dashboard: { path: "/dashboard" },
  },
  {
    id: "appeal",
    chapter: "Insentif & sanksi",
    title: "Banding sanksi (Andi)",
    talkingPoints: [
      "Akses diblokir ada batas waktunya; pekerja boleh mengajukan banding.",
      "HSSE memutuskan, lalu Safety Committee CSMS jika dieskalasi.",
    ],
    actions: [
      {
        kind: "appeal",
        reason: "Headset terhubung otomatis saat melewati zona alat; langsung saya lepas begitu diingatkan.",
      },
    ],
    worker: { as: ANDI, path: "/worker/blocked" },
    dashboard: { path: "/dashboard" },
  },
];

// ---------------------------------------------------------------------------------------------
// Pure reducer
// ---------------------------------------------------------------------------------------------

export interface ScriptState {
  /** Current step. */
  index: number;
  /** Scenario currently applied on the server, or null when unknown (nothing applied yet / after a loop). */
  scenario: ScenarioName | null;
  autoplay: boolean;
  /** Autoplay started from `?autoplay=1`: resumes by itself after idle. */
  kiosk: boolean;
  /** Autoplay was paused by user input and may resume after idle (kiosk only). */
  resumable: boolean;
  /** Completed laps of the script. */
  loops: number;
  /** Increases whenever the current step must (re)run. */
  runId: number;
}

export type ScriptEvent =
  | { type: "next" }
  | { type: "prev" }
  | { type: "goto"; index: number }
  | { type: "chapter"; chapter: number }
  | { type: "restart" }
  | { type: "resetScenario" }
  | { type: "tick" }
  | { type: "setAutoplay"; on: boolean; kiosk?: boolean }
  | { type: "toggleAutoplay" }
  | { type: "userInput" }
  | { type: "idleResume" }
  | { type: "scenarioApplied"; scenario: ScenarioName };

export function initialScriptState(overrides: Partial<ScriptState> = {}): ScriptState {
  return { index: 0, scenario: null, autoplay: false, kiosk: false, resumable: false, loops: 0, runId: 0, ...overrides };
}

/** Chapter names in order of first appearance. */
export function chapterNames(steps: DemoStep[] = DEMO_STEPS): string[] {
  return [...new Set(steps.map((step) => step.chapter))];
}

/** Index of the first step of the n-th chapter (1-based), or -1. */
export function chapterStartIndex(chapter: number, steps: DemoStep[] = DEMO_STEPS): number {
  const name = chapterNames(steps)[chapter - 1];
  return name === undefined ? -1 : steps.findIndex((step) => step.chapter === name);
}

/** True when the step names a scenario that is not the one currently applied. */
export function scenarioChangeNeeded(state: ScriptState, step: DemoStep): ScenarioName | null {
  return step.scenario && step.scenario !== state.scenario ? step.scenario : null;
}

/** Autoplay: how long to wait before moving on, or null when autoplay is off. The first tick starts quickly. */
export function autoplayDelayMs(state: ScriptState, steps: DemoStep[] = DEMO_STEPS): number | null {
  if (!state.autoplay) return null;
  if (state.runId === 0) return 600;
  return steps[state.index]?.durationMs ?? DEFAULT_STEP_DURATION_MS;
}

/** Idle time after which a kiosk resumes autoplay that user input paused. */
export const KIOSK_IDLE_RESUME_MS = 60_000;
/** Idle time after which the mouse cursor hides. */
export const CURSOR_HIDE_MS = 3_000;

function runAt(state: ScriptState, index: number, extra: Partial<ScriptState> = {}): ScriptState {
  return { ...state, ...extra, index, runId: state.runId + 1 };
}

export function scriptReducer(state: ScriptState, event: ScriptEvent, steps: DemoStep[] = DEMO_STEPS): ScriptState {
  const last = steps.length - 1;
  switch (event.type) {
    case "next":
    case "tick": {
      // First press runs the opening step instead of skipping it.
      if (state.runId === 0) return runAt(state, state.index);
      if (state.index < last) return runAt(state, state.index + 1);
      // End of the script: autoplay laps back to the start with a fresh database, otherwise stay.
      if (state.autoplay) return runAt(state, 0, { loops: state.loops + 1, scenario: null });
      return state;
    }
    case "prev":
      return state.index > 0 ? runAt(state, state.index - 1) : state;
    case "goto":
      return event.index >= 0 && event.index <= last ? runAt(state, event.index) : state;
    case "chapter": {
      const start = chapterStartIndex(event.chapter, steps);
      return start >= 0 ? runAt(state, start) : state;
    }
    case "restart":
      return runAt(state, 0, { scenario: null });
    case "resetScenario":
      // Forget the applied scenario so the step re-applies its own (or `fresh`).
      return runAt(state, state.index, { scenario: null });
    case "setAutoplay":
      return {
        ...state,
        autoplay: event.on,
        kiosk: event.on ? (event.kiosk ?? state.kiosk) : state.kiosk,
        resumable: false,
      };
    case "toggleAutoplay":
      return { ...state, autoplay: !state.autoplay, resumable: false };
    case "userInput":
      return state.autoplay ? { ...state, autoplay: false, resumable: state.kiosk } : state;
    case "idleResume":
      return state.resumable ? { ...state, autoplay: true, resumable: false } : state;
    case "scenarioApplied":
      return { ...state, scenario: event.scenario };
  }
}
