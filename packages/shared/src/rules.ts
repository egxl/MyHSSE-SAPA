import {
  type CalibrationConfig,
  DEFAULT_CALIBRATION,
  type PpeAiOutcome,
  type ReportCategory,
  type ReportDecision,
  type SanctionLevel,
  type SanctionSeverity,
  type TierName,
  type WeatherTemplateKey,
} from "./schemas";

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * Classifies PPE check confidence scores into `passed`, `review` (Gate Officer queue),
 * or `incomplete` using the lowest component score.
 */
export function computePpeOutcome(
  scores: { face: number; helmet: number; vest: number; boots: number },
  thresholds: { pass: number; review: number } = DEFAULT_CALIBRATION.ppeThresholds
): PpeAiOutcome {
  const minScore = Math.min(scores.face, scores.helmet, scores.vest, scores.boots);
  if (minScore >= thresholds.pass) {
    return "passed";
  }
  if (minScore >= thresholds.review) {
    return "review";
  }
  return "incomplete";
}

/**
 * Resolves a worker's tier from their rolling 90-day point total.
 */
export function resolveTier(
  points90d: number,
  thresholds: CalibrationConfig["tiers"] = DEFAULT_CALIBRATION.tiers
): TierName {
  if (points90d >= thresholds.platinum) {
    return "Platinum";
  }
  if (points90d >= thresholds.gold) {
    return "Gold";
  }
  if (points90d >= thresholds.silver) {
    return "Silver";
  }
  return "Bronze";
}

/**
 * Sums point ledger deltas within the rolling 90-day window ending at `now`.
 */
export function computeRolling90dPoints(
  entries: Array<{ delta: number; occurredAt: string }>,
  now: Date = new Date()
): number {
  const nowMs = now.getTime();
  const cutoffMs = nowMs - NINETY_DAYS_MS;

  let total = 0;
  for (const entry of entries) {
    const occurredMs = Date.parse(entry.occurredAt);
    if (!Number.isNaN(occurredMs) && occurredMs >= cutoffMs && occurredMs <= nowMs) {
      total += entry.delta;
    }
  }
  return total;
}

/**
 * Checks whether an induction session is currently active within its 24h validity window.
 */
export function isInductionActive(
  session: { status: string; expiresAt: string | null } | null,
  now: Date = new Date()
): boolean {
  if (!session || session.status !== "active" || !session.expiresAt) {
    return false;
  }
  const expiresMs = Date.parse(session.expiresAt);
  if (Number.isNaN(expiresMs)) {
    return false;
  }
  return expiresMs > now.getTime();
}

/**
 * Computes F4 report point delta after HSSE validation.
 * Late-shift (> 1 shift) valid reports receive 50% rounded (`Math.round(reportValid * 0.5)`).
 */
export function computeReportPoints(
  decision: ReportDecision,
  isLateShift: boolean,
  config: Pick<CalibrationConfig, "reportValid" | "fakeReport"> = DEFAULT_CALIBRATION
): number {
  if (decision === "valid") {
    return isLateShift ? Math.round(config.reportValid * 0.5) : config.reportValid;
  }
  if (decision === "fake") {
    return config.fakeReport;
  }
  return 0;
}

/**
 * Determines whether two F4 reports share zone + category within `windowMinutes` (default 60).
 */
export function shouldMergeReports(
  a: { zoneId: string; category: ReportCategory; createdAt: string },
  b: { zoneId: string; category: ReportCategory; createdAt: string },
  windowMinutes: number = 60
): boolean {
  if (a.zoneId !== b.zoneId || a.category !== b.category) {
    return false;
  }
  const aMs = Date.parse(a.createdAt);
  const bMs = Date.parse(b.createdAt);
  if (Number.isNaN(aMs) || Number.isNaN(bMs)) {
    return false;
  }
  return Math.abs(aMs - bMs) <= windowMinutes * 60 * 1000;
}

/**
 * Evaluates Misi Fokus (+5 on gate exit): passes only with no headset warning and
 * either SAPA was not opened in an operating zone or opening F5 Stop Work exempted it.
 */
export function evaluateFocusMission(input: {
  openedInOperatingZone: boolean;
  headsetWarned: boolean;
  stopWorkExempted: boolean;
}): boolean {
  if (input.headsetWarned) {
    return false;
  }
  return !input.openedInOperatingZone || input.stopWorkExempted;
}

export function suggestSanctionLevel(
  severity: SanctionSeverity,
  priorViolations90d: number,
  config: Pick<
    CalibrationConfig,
    "violationLight" | "violationMedium" | "violationHeavy" | "blockDaysMin" | "blockDaysMax"
  > = DEFAULT_CALIBRATION
): { level: SanctionLevel; blockDays: number | null; pointDelta: number } {
  if (severity === "light") {
    return {
      level: priorViolations90d >= 2 ? "2_coaching" : "1_warning",
      blockDays: null,
      pointDelta: config.violationLight,
    };
  }
  if (severity === "medium") {
    const shouldBlock = priorViolations90d >= 2;
    return {
      level: shouldBlock ? "3_temp_block" : "2_coaching",
      blockDays: shouldBlock ? config.blockDaysMin : null,
      pointDelta: config.violationMedium,
    };
  }
  return {
    level: "3_temp_block",
    blockDays: priorViolations90d >= 1 ? config.blockDaysMax : config.blockDaysMin,
    pointDelta: config.violationHeavy,
  };
}

export function isAppealSlaExpired(deadlineAt: string, now: Date = new Date()): boolean {
  return now.getTime() > Date.parse(deadlineAt);
}

export function selectWeatherTemplate(
  snapshot: { gustKnots: number; windKnots: number; condition: string; visibilityKm: number },
  gustThreshold?: number
): WeatherTemplateKey {
  const { gustKnots, windKnots, condition, visibilityKm } = snapshot;
  if (gustKnots >= (gustThreshold ?? DEFAULT_CALIBRATION.gustKnotsAlert)) {
    return "strong_wind";
  }
  if (visibilityKm < 2) {
    return "low_visibility";
  }
  const normalizedCondition = condition.toLowerCase();
  if (normalizedCondition.includes("hujan lebat") || normalizedCondition.includes("heavy")) {
    return "heavy_rain";
  }
  if (windKnots >= 12 || gustKnots >= 15) {
    return "moderate";
  }
  return "calm";
}
