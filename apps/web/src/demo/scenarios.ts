/** Demo scenarios (mirror of `apps/api/src/db/scenarios.ts`) and where each one opens on the stage. */

export const SCENARIO_NAMES = ["fresh", "induction", "gate-review", "on-shift", "stop-work", "appeal"] as const;
export type ScenarioName = (typeof SCENARIO_NAMES)[number];

export const JOKO = "MH-27-04812";
export const ANDI = "MH-27-06219";
export const HSSE = "HSSE-01";
export const GATE = "GATE-01";

export interface ScenarioInfo {
  name: ScenarioName;
  label: string;
  description: string;
  /** Worker the worker pane acts as. */
  worker: string;
  workerPath: string;
  dashboardPath: string;
}

export const SCENARIOS: Record<ScenarioName, ScenarioInfo> = {
  fresh: {
    name: "fresh",
    label: "Awal (showcase)",
    description: "Data showcase bersih; Joko belum terverifikasi.",
    worker: JOKO,
    workerPath: "/worker",
    dashboardPath: "/dashboard",
  },
  induction: {
    name: "induction",
    label: "Induksi (F1)",
    description: "Joko siap verifikasi wajah F1.",
    worker: JOKO,
    workerPath: "/f1",
    dashboardPath: "/dashboard",
  },
  "gate-review": {
    name: "gate-review",
    label: "Review Gate",
    description: "Cek APD Joko menunggu persetujuan Gate.",
    worker: JOKO,
    workerPath: "/f2a",
    dashboardPath: "/dashboard",
  },
  "on-shift": {
    name: "on-shift",
    label: "Sedang shift",
    description: "Joko aktif, terlihat di peta.",
    worker: JOKO,
    workerPath: "/worker",
    dashboardPath: "/dashboard",
  },
  "stop-work": {
    name: "stop-work",
    label: "Stop Work aktif",
    description: "Joko memicu Stop Work; banner dashboard menyala.",
    worker: JOKO,
    workerPath: "/worker/stop-work",
    // Lands on the real map with the Stop Work marker in focus (the scenario's event is in Blok C3).
    dashboardPath: "/dashboard?view=map&focus=zone-blok-c3",
  },
  appeal: {
    name: "appeal",
    label: "Banding sanksi",
    description: "Andi diblokir dengan banding menunggu.",
    worker: ANDI,
    workerPath: "/worker/blocked",
    dashboardPath: "/dashboard",
  },
};

export function isScenarioName(value: string | null | undefined): value is ScenarioName {
  return typeof value === "string" && (SCENARIO_NAMES as readonly string[]).includes(value);
}
