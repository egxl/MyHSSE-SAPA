import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import { createD1 } from "../db";
import { DEMO_DEFAULT_PIN, seedDemoDatabase } from "../db/seed";
import { seedShowcaseData } from "../db/showcase";
import app, { type Env } from "../index";

const migrationSqlFiles = Object.entries(
  import.meta.glob<string>("../../drizzle/*.sql", { query: "?raw", import: "default", eager: true }),
)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, sqlText]) => sqlText);

const TEST_SECRET = "test-session-secret-32-chars-min";

describe("Showcase demo data and dashboard trends", () => {
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
  let env: Env;

  beforeAll(async () => {
    proxy = await getPlatformProxy<Env>({ persist: false });
    for (const migrationSql of migrationSqlFiles) {
      for (const statement of migrationSql.split("--> statement-breakpoint")) {
        if (statement.trim()) await proxy.env.DB.prepare(statement.trim()).run();
      }
    }
    env = { ...proxy.env, SESSION_SECRET: TEST_SECRET, ENABLE_DEMO_SIM: "true" };
  }, 30000);

  beforeEach(async () => {
    await seedDemoDatabase(createD1(env.DB));
  });

  afterAll(async () => {
    await proxy?.dispose();
  });

  async function get<T>(path: string, myhsseId: string): Promise<T> {
    const login = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ myhsseId, pin: DEMO_DEFAULT_PIN }),
    }, env);
    expect(login.status, `login ${myhsseId}: ${await login.clone().text()}`).toBe(200);
    const cookie = login.headers.get("set-cookie")?.match(/sapa_session=[^;]+/)?.[0];
    expect(cookie).toBeTruthy();
    const res = await app.request(path, { headers: { Cookie: cookie! } }, env);
    expect(res.status).toBe(200);
    return res.json() as Promise<T>;
  }

  it("returns 7 empty trend days on the base seed", async () => {
    const { trends7d } = await get<{ trends7d: Record<string, unknown[]> }>("/api/dashboard/overview", "HSSE-01");
    expect(trends7d.days).toHaveLength(7);
    expect(trends7d.ppePassPct).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(trends7d.reports).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it("fills every dashboard KPI, queue and trend with believable numbers", async () => {
    await seedShowcaseData(createD1(env.DB));

    const overview = await get<{
      kpis: Record<string, number>;
      trends7d: { days: string[]; ppePassPct: number[]; inductionPct: number[]; reports: number[]; stopWork: number[] };
      heatmapZones: Array<{ zoneId: string; density: number; reports7d: number }>;
      incidentChronologies90d: unknown[];
    }>("/api/dashboard/overview", "HSSE-01");

    expect(overview.kpis).toMatchObject({
      workersInArea: 28, inductionPassedCount: 28, inductionPct: 76,
      ppePassCount: 33, ppePassPct: 89,
      pendingReports: 3, activeStopWork: 0, openAppeals: 2, blockedUsers: 1,
    });
    // Today's point of each sparkline matches its KPI tile.
    expect(overview.trends7d.ppePassPct.at(-1)).toBe(overview.kpis.ppePassPct);
    expect(overview.trends7d.inductionPct.at(-1)).toBe(overview.kpis.inductionPct);
    expect(overview.trends7d.reports.slice(0, 6).every((count) => count > 0)).toBe(true);
    expect(overview.trends7d.stopWork.reduce((a, b) => a + b, 0)).toBe(4);
    // The induction module's focus zones are the hot spots.
    const hottest = [...overview.heatmapZones].sort((a, b) => b.reports7d - a.reports7d).slice(0, 2);
    expect(hottest.map(({ zoneId }) => zoneId).sort()).toEqual(["zone-blok-c3", "zone-lapangan-c"]);
    expect(overview.incidentChronologies90d).toHaveLength(5);
    // Each worker counts in the zone of their own latest ping, so people spread over the terminal.
    const density = overview.heatmapZones.map(({ density }) => density);
    expect(density.reduce((a, b) => a + b, 0)).toBe(overview.kpis.workersInArea);
    expect(density.filter((workers) => workers > 0).length).toBeGreaterThanOrEqual(4);
    const busiest = [...overview.heatmapZones].sort((a, b) => b.density - a.density).slice(0, 2);
    expect(busiest.map(({ zoneId }) => zoneId).sort()).toEqual(["zone-blok-c3", "zone-lapangan-c"]);

    const gate = await get<{ items: Array<{ createdAt: string }> }>("/api/induction/gate-queue", "GATE-01");
    expect(gate.items).toHaveLength(2);
    // Gate items were sent minutes ago, not hours (the SLA timer reads as live).
    for (const { createdAt } of gate.items) {
      expect(Date.now() - Date.parse(createdAt)).toBeLessThan(5 * 60 * 1000);
    }

    // Andi's block ends in the future (seed timestamps are clamped to now unless meant to lie ahead).
    const andi = await get<{ sanctions: Array<{ blockedUntil: string | null }> }>("/api/sanctions/my", "MH-27-06219");
    expect(Date.parse(andi.sanctions[0]?.blockedUntil ?? "")).toBeGreaterThan(Date.now() + 24 * 60 * 60 * 1000);

    const appeals = await get<{ appeals?: unknown[]; items?: unknown[] }>("/api/sanctions/appeals", "SC-01");
    expect((appeals.appeals ?? appeals.items ?? []).length).toBeGreaterThanOrEqual(1);

    const board = await get<{
      individual: Array<{ userId: string; points90d: number; tier: string }>;
      companies: Array<{ companyId: string; workerCount: number; needsCsmsCoaching: boolean }>;
    }>("/api/points/leaderboard", "HSSE-01");
    expect(board.individual).toHaveLength(41);
    const tiers = new Set(board.individual.map(({ tier }) => tier));
    expect([...tiers].sort()).toEqual(["Bronze", "Gold", "Platinum", "Silver"]);
    expect(board.individual.find(({ userId }) => userId === "user-joko")).toMatchObject({ points90d: 165, tier: "Bronze" });
    const coaching = Object.fromEntries(board.companies.map((company) => [company.companyId, company.needsCsmsCoaching]));
    expect(coaching).toEqual({
      "comp-tkbm-1": false, "comp-pbm-a": false,
      "comp-angkutan-b": true, "comp-pbm-b": true, "comp-vendor-c": true,
    });
    expect(board.companies.reduce((sum, { workerCount }) => sum + workerCount, 0)).toBe(41);
  }, 30000);
});
