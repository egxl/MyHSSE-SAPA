import { describe, expect, it } from "vitest";
import {
  computePpeOutcome,
  computeReportPoints,
  computeRolling90dPoints,
  evaluateFocusMission,
  isAppealSlaExpired,
  isInductionActive,
  resolveTier,
  selectWeatherTemplate,
  shouldMergeReports,
  suggestSanctionLevel,
} from "../rules";
import {
  AppealDecisionSchema,
  ReportCategorySchema,
  ReportDecisionSchema,
  SanctionLevelSchema,
  SanctionSeveritySchema,
  StopWorkHazardTypeSchema,
  WeatherTemplateKeySchema,
} from "../schemas";

describe("Slice 3 schemas", () => {
  it.each([
    { schema: SanctionSeveritySchema, values: ["light", "medium", "heavy"] },
    { schema: SanctionLevelSchema, values: ["1_warning", "2_coaching", "3_temp_block"] },
    { schema: AppealDecisionSchema, values: ["accepted", "rejected", "escalated"] },
    {
      schema: WeatherTemplateKeySchema,
      values: ["calm", "moderate", "strong_wind", "heavy_rain", "low_visibility", "general_fallback"],
    },
  ])("accepts exactly $values", ({ schema, values }) => {
    expect(schema.options).toEqual(values);
    expect(schema.safeParse("unknown").success).toBe(false);
  });
});

describe("suggestSanctionLevel", () => {
  it.each([
    ["light", 1, "1_warning", null, -10],
    ["light", 2, "2_coaching", null, -10],
    ["medium", 1, "2_coaching", null, -25],
    ["medium", 2, "3_temp_block", 3, -25],
    ["heavy", 0, "3_temp_block", 3, -50],
    ["heavy", 1, "3_temp_block", 7, -50],
  ] as const)("handles %s severity with %i prior violations", (severity, prior, level, blockDays, pointDelta) => {
    expect(suggestSanctionLevel(severity, prior)).toEqual({ level, blockDays, pointDelta });
  });

  it("uses custom penalty and block duration settings", () => {
    const config = {
      violationLight: -8, violationMedium: -20, violationHeavy: -40,
      blockDaysMin: 4, blockDaysMax: 9,
    };
    expect(suggestSanctionLevel("light", 2, config)).toEqual({
      level: "2_coaching", blockDays: null, pointDelta: -8,
    });
    expect(suggestSanctionLevel("medium", 2, config)).toEqual({
      level: "3_temp_block", blockDays: 4, pointDelta: -20,
    });
    expect(suggestSanctionLevel("heavy", 1, config)).toEqual({
      level: "3_temp_block", blockDays: 9, pointDelta: -40,
    });
  });
});

describe("isAppealSlaExpired", () => {
  const deadline = "2026-12-07T08:00:00.000Z";

  it.each([
    ["2026-12-07T07:59:59.999Z", false],
    [deadline, false],
    ["2026-12-07T08:00:00.001Z", true],
    ["invalid", false],
  ])("evaluates the deadline when now is %s", (now, expired) => {
    expect(isAppealSlaExpired(deadline, new Date(now))).toBe(expired);
  });

  it("returns false for an invalid deadline", () => {
    expect(isAppealSlaExpired("invalid", new Date(deadline))).toBe(false);
  });
});

describe("selectWeatherTemplate", () => {
  it.each([
    [25, 12, "Hujan Lebat", 1, "strong_wind"],
    [24, 12, "Hujan Lebat", 1.9, "low_visibility"],
    [24, 12, "Hujan Lebat", 2, "heavy_rain"],
    [14, 11, "Heavy showers", 2, "heavy_rain"],
    [14, 12, "clear", 2, "moderate"],
    [15, 11, "clear", 2, "moderate"],
    [14, 11, "clear", 2, "calm"],
  ] as const)("classifies gust %i, wind %i, condition %s, visibility %s", (
    gustKnots, windKnots, condition, visibilityKm, template
  ) => {
    expect(selectWeatherTemplate({ gustKnots, windKnots, condition, visibilityKm })).toBe(template);
  });

  it("uses the supplied gust threshold", () => {
    const snapshot = { gustKnots: 20, windKnots: 10, condition: "clear", visibilityKm: 2 };
    expect(selectWeatherTemplate(snapshot, 20)).toBe("strong_wind");
    expect(selectWeatherTemplate(snapshot, 21)).toBe("moderate");
  });
});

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

  it("validates F3-F5 enums with Zod schemas", () => {
    expect(ReportCategorySchema.parse("ppe_incomplete")).toBe("ppe_incomplete");
    expect(ReportCategorySchema.parse("tool_lane_walk")).toBe("tool_lane_walk");
    expect(ReportCategorySchema.parse("phone_headset")).toBe("phone_headset");
    expect(ReportCategorySchema.parse("near_miss")).toBe("near_miss");
    expect(() => ReportCategorySchema.parse("unknown")).toThrow();

    expect(StopWorkHazardTypeSchema.parse("blind_spot")).toBe("blind_spot");
    expect(StopWorkHazardTypeSchema.parse("unstable_load")).toBe("unstable_load");
    expect(StopWorkHazardTypeSchema.parse("severe_weather")).toBe("severe_weather");
    expect(StopWorkHazardTypeSchema.parse("other_life_threat")).toBe("other_life_threat");
    expect(() => StopWorkHazardTypeSchema.parse("unknown")).toThrow();

    expect(ReportDecisionSchema.parse("valid")).toBe("valid");
    expect(ReportDecisionSchema.parse("invalid")).toBe("invalid");
    expect(ReportDecisionSchema.parse("fake")).toBe("fake");
    expect(() => ReportDecisionSchema.parse("pending")).toThrow();
  });

  it("computes F4 report points with late-shift 50% rounding and fake sanction", () => {
    expect(computeReportPoints("valid", false)).toBe(15);
    expect(computeReportPoints("valid", true)).toBe(8);
    expect(computeReportPoints("invalid", false)).toBe(0);
    expect(computeReportPoints("invalid", true)).toBe(0);
    expect(computeReportPoints("fake", false)).toBe(-20);
    expect(computeReportPoints("fake", true)).toBe(-20);
    expect(computeReportPoints("valid", false, { reportValid: 20, fakeReport: -30 })).toBe(20);
    expect(computeReportPoints("valid", true, { reportValid: 20, fakeReport: -30 })).toBe(10);
    expect(computeReportPoints("fake", false, { reportValid: 20, fakeReport: -30 })).toBe(-30);
  });

  it("merges similar reports within 60-minute window for matching zone and category", () => {
    const base = {
      zoneId: "zone-dermaga-a",
      category: "ppe_incomplete" as const,
      createdAt: "2026-12-07T08:00:00Z",
    };

    expect(
      shouldMergeReports(base, {
        zoneId: "zone-dermaga-a",
        category: "ppe_incomplete",
        createdAt: "2026-12-07T09:00:00Z",
      })
    ).toBe(true);

    expect(
      shouldMergeReports(base, {
        zoneId: "zone-dermaga-a",
        category: "ppe_incomplete",
        createdAt: "2026-12-07T07:30:00Z",
      })
    ).toBe(true);

    expect(
      shouldMergeReports(base, {
        zoneId: "zone-dermaga-a",
        category: "ppe_incomplete",
        createdAt: "2026-12-07T09:00:01Z",
      })
    ).toBe(false);

    expect(
      shouldMergeReports(base, {
        zoneId: "zone-dermaga-a",
        category: "near_miss",
        createdAt: "2026-12-07T08:15:00Z",
      })
    ).toBe(false);

    expect(
      shouldMergeReports(base, {
        zoneId: "zone-dermaga-b",
        category: "ppe_incomplete",
        createdAt: "2026-12-07T08:15:00Z",
      })
    ).toBe(false);
  });

  it("evaluates Misi Fokus eligibility including Stop Work exemption and headset rule", () => {
    expect(
      evaluateFocusMission({
        openedInOperatingZone: false,
        headsetWarned: false,
        stopWorkExempted: false,
      })
    ).toBe(true);

    expect(
      evaluateFocusMission({
        openedInOperatingZone: true,
        headsetWarned: false,
        stopWorkExempted: true,
      })
    ).toBe(true);

    expect(
      evaluateFocusMission({
        openedInOperatingZone: false,
        headsetWarned: true,
        stopWorkExempted: false,
      })
    ).toBe(false);

    expect(
      evaluateFocusMission({
        openedInOperatingZone: true,
        headsetWarned: true,
        stopWorkExempted: true,
      })
    ).toBe(false);

    expect(
      evaluateFocusMission({
        openedInOperatingZone: true,
        headsetWarned: false,
        stopWorkExempted: false,
      })
    ).toBe(false);
  });
});
