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
const KEY = "presenter-key-123";

describe("Demo kit", () => {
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
    env = { ...env, DEMO_PRESENTER_KEY: undefined };
    await seedDemoDatabase(createD1(env.DB));
  });

  afterAll(async () => {
    await proxy?.dispose();
  });

  async function post(path: string, headers: Record<string, string> = {}, body?: unknown, e: Env = env) {
    return app.request(
      path,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      e,
    );
  }

  describe("scenarios", () => {
    async function as<T>(path: string, myhsseId: string): Promise<T> {
      const res = await app.request(path, { headers: { "X-Demo-As": myhsseId } }, env);
      expect(res.status, `${path} as ${myhsseId}`).toBe(200);
      return res.json() as Promise<T>;
    }
    const overview = () => as<{ kpis: Record<string, number> }>("/api/dashboard/overview", "HSSE-01");
    const scenario = (name: string) => post(`/api/sim/scenario/${name}`);

    it("rejects unknown scenarios", async () => {
      expect((await scenario("nope")).status).toBe(404);
    });

    it("fresh keeps the showcase KPIs", async () => {
      expect((await scenario("fresh")).status).toBe(200);
      const { kpis } = await overview();
      expect(kpis).toMatchObject({ workersInArea: 28, pendingReports: 3, activeStopWork: 0, openAppeals: 2, blockedUsers: 1 });
    });

    it("gate-review puts Joko in the gate queue", async () => {
      await scenario("gate-review");
      const { items } = await as<{ items: Array<{ myhsseId: string }> }>("/api/induction/gate-queue", "GATE-01");
      expect(items).toHaveLength(3);
      expect(items.some((item) => item.myhsseId === "MH-27-04812")).toBe(true);
    });

    it("on-shift activates Joko and puts him on the map", async () => {
      await scenario("on-shift");
      const { user } = await as<{ user: { accessStatus: string } }>("/api/auth/me", "MH-27-04812");
      expect(user.accessStatus).toBe("active");
      expect((await overview()).kpis.workersInArea).toBe(29);
    });

    it("stop-work raises an active Stop Work", async () => {
      await scenario("stop-work");
      expect((await overview()).kpis.activeStopWork).toBe(1);
    });

    it("appeal adds a pending appeal for Andi", async () => {
      await scenario("appeal");
      expect((await overview()).kpis.openAppeals).toBe(3);
    });
  });

  describe("X-Demo-As", () => {
    async function me(headers: Record<string, string>, e: Env = env) {
      return app.request("/api/auth/me", { headers }, e);
    }

    it("resolves the named user without a cookie", async () => {
      const res = await me({ "X-Demo-As": "HSSE-01" });
      expect(res.status).toBe(200);
      expect(((await res.json()) as { user: { myhsseId: string } }).user.myhsseId).toBe("HSSE-01");
      const other = await me({ "X-Demo-As": "MH-27-04812" });
      expect(((await other.json()) as { user: { myhsseId: string } }).user.myhsseId).toBe("MH-27-04812");
    });

    it("is ignored when the sim flag is off", async () => {
      const res = await me({ "X-Demo-As": "HSSE-01" }, { ...env, ENABLE_DEMO_SIM: "false" });
      expect(res.status).toBe(401);
    });

    it("is ignored without the presenter key when one is configured", async () => {
      const keyed = { ...env, DEMO_PRESENTER_KEY: KEY };
      expect((await me({ "X-Demo-As": "HSSE-01" }, keyed)).status).toBe(401);
      expect((await me({ "X-Demo-As": "HSSE-01", "X-Demo-Key": KEY }, keyed)).status).toBe(200);
    });

    it("401s for an unknown id", async () => {
      expect((await me({ "X-Demo-As": "NOPE-99" })).status).toBe(401);
    });
  });

  describe("presenter key guard", () => {
    it("leaves sim + demo-switch open when no key is configured", async () => {
      expect((await post("/api/sim/reset")).status).toBe(200);
      expect((await post("/api/auth/demo-switch", {}, { role: "hsse" })).status).toBe(200);
    });

    it("returns 403 DEMO_KEY_REQUIRED without the key when configured", async () => {
      const keyed = { ...env, DEMO_PRESENTER_KEY: KEY };
      const reset = await post("/api/sim/reset", {}, undefined, keyed);
      expect(reset.status).toBe(403);
      expect(await reset.json()).toEqual({ error: "DEMO_KEY_REQUIRED" });
      const wrong = await post("/api/sim/reset", { "X-Demo-Key": "nope" }, undefined, keyed);
      expect(wrong.status).toBe(403);
      const sw = await post("/api/auth/demo-switch", {}, { role: "hsse" }, keyed);
      expect(sw.status).toBe(403);
    });

    it("allows the calls with the right key", async () => {
      const keyed = { ...env, DEMO_PRESENTER_KEY: KEY };
      expect((await post("/api/sim/reset", { "X-Demo-Key": KEY }, undefined, keyed)).status).toBe(200);
      expect(
        (await post("/api/auth/demo-switch", { "X-Demo-Key": KEY }, { role: "hsse" }, keyed)).status,
      ).toBe(200);
    });
  });
});

export { DEMO_DEFAULT_PIN, seedShowcaseData };
