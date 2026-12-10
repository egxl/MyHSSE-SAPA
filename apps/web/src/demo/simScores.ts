import type { SimAiPreset } from "../lib/api";

/** Simulated AI scores per preset, shared by the F2a page and the presenter script. */
export const SIM_SCORES_BY_PRESET: Record<SimAiPreset, { face: number; helmet: number; vest: number; boots: number }> = {
  lolos: { face: 0.92, helmet: 0.94, vest: 0.91, boots: 0.9 },
  ragu: { face: 0.85, helmet: 0.62, vest: 0.65, boots: 0.7 },
  tidak_lengkap: { face: 0.88, helmet: 0.3, vest: 0.35, boots: 0.4 },
};
