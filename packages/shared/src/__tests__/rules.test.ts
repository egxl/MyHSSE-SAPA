import { describe, expect, it } from "vitest";
import {
  computePpeOutcome,
  computeRolling90dPoints,
  isInductionActive,
  resolveTier,
} from "../rules";

describe("SAPA shared rules", () => {
  it("classifies PPE outcomes as passed, review, or incomplete", () => {
    expect(computePpeOutcome({ face: 0.97, helmet: 0.96, vest: 0.91, boots: 0.88 })).toBe("passed");
    expect(computePpeOutcome({ face: 0.9, helmet: 0.85, vest: 0.52, boots: 0.88 })).toBe("review");
    expect(computePpeOutcome({ face: 0.9, helmet: 0.9, vest: 0.2, boots: 0.85 })).toBe("incomplete");
  });

  it("resolves rolling 90-day points and tiers per v1.0 thresholds", () => {
    const now = new Date("2026-12-07T08:00:00Z");
    const total = computeRolling90dPoints(
      [
        { delta: 640, occurredAt: "2026-11-01T00:00:00Z" },
        { delta: 500, occurredAt: "2026-08-01T00:00:00Z" }, // > 90 days ago
      ],
      now
    );
    expect(total).toBe(640);
    expect(resolveTier(199)).toBe("Bronze");
    expect(resolveTier(200)).toBe("Silver");
    expect(resolveTier(640)).toBe("Gold");
    expect(resolveTier(1000)).toBe("Platinum");
  });

  it("checks active 24h induction window", () => {
    const now = new Date("2026-12-07T08:00:00Z");
    expect(isInductionActive({ status: "active", expiresAt: "2026-12-08T07:00:00Z" }, now)).toBe(true);
    expect(isInductionActive({ status: "active", expiresAt: "2026-12-07T07:00:00Z" }, now)).toBe(false);
    expect(isInductionActive({ status: "exited", expiresAt: "2026-12-08T07:00:00Z" }, now)).toBe(false);
  });
});
