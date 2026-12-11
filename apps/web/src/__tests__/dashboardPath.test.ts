import { describe, expect, it } from "vitest";
import { dashboardPathFor, DEMO_STEPS } from "../demo/script";
import { SCENARIOS } from "../demo/scenarios";

const step = (id: string) => DEMO_STEPS.find((candidate) => candidate.id === id)!;

describe("dashboardPathFor", () => {
  it("leaves non-map steps untouched", () => {
    expect(dashboardPathFor(step("gate"))).toBe("/dashboard");
    expect(dashboardPathFor(step("gate"), { orbit: true })).toBe("/dashboard");
  });

  it("zone, report and stop-work steps open the map focused on their zone", () => {
    expect(dashboardPathFor(step("zone"))).toBe("/dashboard?view=map&focus=zone-lapangan-c");
    expect(dashboardPathFor(step("report"))).toBe("/dashboard?view=map&focus=zone-blok-c3");
    expect(dashboardPathFor(step("stop-work"))).toBe("/dashboard?view=map&focus=zone-blok-c3");
  });

  it("adds orbit only while autoplay runs", () => {
    expect(dashboardPathFor(step("stop-work"), { orbit: true })).toBe("/dashboard?view=map&focus=zone-blok-c3&orbit=1");
  });

  it("returns null when a step has no dashboard target", () => {
    expect(dashboardPathFor({ ...step("gate"), dashboard: undefined })).toBeNull();
  });

  it("the stop-work scenario lands on the map with the marker's zone in focus", () => {
    expect(SCENARIOS["stop-work"].dashboardPath).toBe("/dashboard?view=map&focus=zone-blok-c3");
  });
});
