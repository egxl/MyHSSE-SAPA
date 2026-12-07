import { z } from "zod";

export const UserRoleSchema = z.enum(["worker", "gate", "hsse", "safety_committee"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const AccessStatusSchema = z.enum(["unverified", "inactive", "active", "blocked"]);
export type AccessStatus = z.infer<typeof AccessStatusSchema>;

export const PpeAiOutcomeSchema = z.enum(["passed", "review", "incomplete"]);
export type PpeAiOutcome = z.infer<typeof PpeAiOutcomeSchema>;

export const TierNameSchema = z.enum(["Bronze", "Silver", "Gold", "Platinum"]);
export type TierName = z.infer<typeof TierNameSchema>;

export const ReportCategorySchema = z.enum([
  "ppe_incomplete",
  "tool_lane_walk",
  "phone_headset",
  "near_miss",
]);
export type ReportCategory = z.infer<typeof ReportCategorySchema>;

export const StopWorkHazardTypeSchema = z.enum([
  "blind_spot",
  "unstable_load",
  "severe_weather",
  "other_life_threat",
]);
export type StopWorkHazardType = z.infer<typeof StopWorkHazardTypeSchema>;

export const ReportDecisionSchema = z.enum(["valid", "invalid", "fake"]);
export type ReportDecision = z.infer<typeof ReportDecisionSchema>;

export const SanctionSeveritySchema = z.enum(["light", "medium", "heavy"]);
export type SanctionSeverity = z.infer<typeof SanctionSeveritySchema>;

export const SanctionLevelSchema = z.enum(["1_warning", "2_coaching", "3_temp_block"]);
export type SanctionLevel = z.infer<typeof SanctionLevelSchema>;

export const AppealDecisionSchema = z.enum(["accepted", "rejected", "escalated"]);
export type AppealDecision = z.infer<typeof AppealDecisionSchema>;

export const WeatherTemplateKeySchema = z.enum([
  "calm",
  "moderate",
  "strong_wind",
  "heavy_rain",
  "low_visibility",
  "general_fallback",
]);
export type WeatherTemplateKey = z.infer<typeof WeatherTemplateKeySchema>;

export const PpeScoresSchema = z.object({
  face: z.number().min(0).max(1),
  helmet: z.number().min(0).max(1),
  vest: z.number().min(0).max(1),
  boots: z.number().min(0).max(1),
});
export type PpeScores = z.infer<typeof PpeScoresSchema>;

const DEFAULT_BLOCK_DAYS = { blockDaysMin: 3, blockDaysMax: 7 };

export const CalibrationConfigSchema = z.object({
  induction: z.number().int(),
  focusMission: z.number().int(),
  reportValid: z.number().int(),
  stopWorkValid: z.number().int(),
  violationLight: z.number().int(),
  violationMedium: z.number().int(),
  violationHeavy: z.number().int(),
  blockDaysMin: z.number().int().default(DEFAULT_BLOCK_DAYS.blockDaysMin),
  blockDaysMax: z.number().int().default(DEFAULT_BLOCK_DAYS.blockDaysMax),
  fakeReport: z.number().int(),
  tiers: z.object({
    silver: z.number().int(),
    gold: z.number().int(),
    platinum: z.number().int(),
  }),
  ppeThresholds: z.object({
    pass: z.number().min(0).max(1),
    review: z.number().min(0).max(1),
  }),
  gustKnotsAlert: z.number(),
  csmsInductionMinPct: z.number().min(0).max(100),
});
export type CalibrationConfig = z.infer<typeof CalibrationConfigSchema>;

export const DEFAULT_CALIBRATION: CalibrationConfig = {
  induction: 10,
  focusMission: 5,
  reportValid: 15,
  stopWorkValid: 25,
  violationLight: -10,
  violationMedium: -25,
  violationHeavy: -50,
  ...DEFAULT_BLOCK_DAYS,
  fakeReport: -20,
  tiers: {
    silver: 200,
    gold: 500,
    platinum: 1000,
  },
  ppeThresholds: {
    pass: 0.75,
    review: 0.45,
  },
  gustKnotsAlert: 25,
  csmsInductionMinPct: 70,
};
