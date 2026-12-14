import { describe, expect, it } from "vitest";
import {
  buildQrSvgData,
  DEFAULT_PAGES_APP_URL,
  resolvePublicAppUrl,
} from "../components/QrShareCard";

describe("QrShareCard helpers", () => {
  it("falls back to the Pelindo pages.dev URL when no override is set", () => {
    expect(DEFAULT_PAGES_APP_URL).toBe("https://myhsse-sapa.pages.dev");
    expect(resolvePublicAppUrl("")).toBe("https://myhsse-sapa.pages.dev");
    expect(resolvePublicAppUrl("   ")).toBe("https://myhsse-sapa.pages.dev");
    expect(resolvePublicAppUrl("https://custom.pages.dev")).toBe("https://custom.pages.dev");
  });

  it("generates a non-empty square QR matrix and SVG path for the pages.dev URL", () => {
    const { size, path } = buildQrSvgData(DEFAULT_PAGES_APP_URL);
    expect(size).toBeGreaterThanOrEqual(25);
    expect(path.startsWith("M")).toBe(true);
    expect(path).toContain("v1h-");
  });
});
