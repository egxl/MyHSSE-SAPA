import { describe, expect, it } from "vitest";
import { cleanNickname, joinErrorMessage } from "../lib/guest";
import { joinUrl } from "../components/demo/JoinQr";

describe("guest join helpers", () => {
  it("cleans nicknames like the API does", () => {
    expect(cleanNickname("  Budi   <b>Keren</b>\n ")).toBe("Budi bKeren/b");
    expect(cleanNickname("x".repeat(40))).toHaveLength(24);
    expect(cleanNickname("   ")).toBe("");
  });

  it("maps API codes to Indonesian messages", () => {
    expect(joinErrorMessage("DEMO_FULL")).toMatch(/penuh/);
    expect(joinErrorMessage("whatever")).toMatch(/Gagal/);
  });

  it("points the QR at /join on the current origin", () => {
    expect(joinUrl("https://sapa.example")).toBe("https://sapa.example/join");
  });
});
