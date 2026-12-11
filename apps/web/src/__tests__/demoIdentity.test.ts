import { afterEach, describe, expect, it } from "vitest";
import { getDemoAs, initDemoIdentity, isEmbedded, parseDemoParams, resetDemoIdentity } from "../lib/demoIdentity";
import { shouldBroadcast } from "../lib/demoSync";
import { buildPaneSrc } from "../components/demo/StagePane";
import { fitScale } from "../components/demo/PhoneFrame";
import { isSafePath } from "../components/demo/EmbedBridge";

afterEach(() => resetDemoIdentity());

describe("demoIdentity", () => {
  it("parses as + embed", () => {
    expect(parseDemoParams("?as=MH-27-04812&embed=1")).toEqual({ as: "MH-27-04812", embed: true });
    expect(parseDemoParams("")).toEqual({ as: null, embed: false });
  });

  it("rejects malformed ids", () => {
    expect(parseDemoParams("?as=a%20b%3Bdrop&embed=1").as).toBeNull();
    expect(parseDemoParams("?as=&embed=1").as).toBeNull();
  });

  it("only adopts an identity when embedded", () => {
    initDemoIdentity("?as=HSSE-01");
    expect(getDemoAs()).toBeNull();
    initDemoIdentity("?as=HSSE-01&embed=1");
    expect(getDemoAs()).toBe("HSSE-01");
    expect(isEmbedded()).toBe(true);
  });
});

describe("demo stage helpers", () => {
  it("broadcasts only successful mutations", () => {
    expect(shouldBroadcast("/api/stop-work", "POST", true)).toEqual({ type: "changed" });
    expect(shouldBroadcast("/api/stop-work", "POST", false)).toBeNull();
    expect(shouldBroadcast("/api/dashboard/overview", undefined, true)).toBeNull();
    expect(shouldBroadcast("/api/sim/reset", "POST", true)).toEqual({ type: "changed", reset: true });
  });

  it("builds pane src and fit scale", () => {
    expect(buildPaneSrc("/worker", "MH-27-04812")).toBe("/worker?as=MH-27-04812&embed=1");
    expect(buildPaneSrc("/worker?x=1", "A")).toBe("/worker?x=1&as=A&embed=1");
    expect(fitScale(2000, 2000)).toBe(1);
    expect(fitScale(1000, 422)).toBeCloseTo(0.5, 2);
  });

  it("accepts only same-app paths for navigate", () => {
    expect(isSafePath("/dashboard")).toBe(true);
    expect(isSafePath("//evil.com")).toBe(false);
    expect(isSafePath("https://evil.com")).toBe(false);
  });
});
