import {
  type CalibrationConfig,
  DEFAULT_CALIBRATION,
  type PpeAiOutcome,
  type TierName,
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
