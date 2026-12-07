import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { createD1, schema } from "../db";
import { DEMO_DEFAULT_PIN, seedDemoDatabase } from "../db/seed";
import app, { type Env } from "../index";

const migrations = Object.entries(
  import.meta.glob<string>("../../drizzle/*.sql", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
).sort(([a], [b]) => a.localeCompare(b));

async function applyTestMigrations(db: D1Database): Promise<void> {
  for (const [, migration] of migrations) {
    for (const statement of migration.split("--> statement-breakpoint")) {
      const sql = statement.trim();
      if (sql) await db.prepare(sql).run();
    }
  }
}

const workerId = "user-budi";
const evidence = "data:image/png;base64,dGVzdA==";
const hour = 60 * 60 * 1000;
const day = 24 * hour;

describe("Sanctions and appeals", () => {
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
  let env: Env;
  let db: ReturnType<typeof createD1>;

  beforeAll(async () => {
    proxy = await getPlatformProxy<Env>({ persist: false });
    await applyTestMigrations(proxy.env.DB);
    env = {
      ...proxy.env,
      SESSION_SECRET: "test-session-secret-32-chars-min",
      ENABLE_DEMO_SIM: "true",
    };
    db = createD1(env.DB);
  }, 30000);

  beforeEach(async () => {
    await seedDemoDatabase(db);
  });

  afterAll(async () => {
    await proxy?.dispose();
  });

  async function call(path: string, cookie = "", body?: object, bindings = env) {
    return app.request(path, {
      method: body ? "POST" : "GET",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }, bindings);
  }

  async function login(myhsseId: string): Promise<string> {
    const response = await call("/api/auth/login", "", { myhsseId, pin: DEMO_DEFAULT_PIN });
    expect(response.status).toBe(200);
    const cookie = response.headers.get("set-cookie")?.match(/sapa_session=[^;]+/)?.[0];
    if (!cookie) throw new Error("Missing session cookie");
    return cookie;
  }

  async function insertReport(
    id: string,
    overrides: Partial<typeof schema.reports.$inferInsert> = {},
  ) {
    await db.insert(schema.reports).values({
      id,
      clientId: id,
      reporterId: "user-joko",
      incidentTime: new Date().toISOString(),
      zoneId: "zone-dermaga-a",
      category: "ppe_incomplete",
      description: "Missing PPE",
      ...overrides,
    });
  }

  async function insertBlock(id: string, status: "active" | "appealed" = "appealed") {
    const reportId = `report-${id}`;
    await insertReport(reportId, { status: "valid", validatedAt: new Date().toISOString() });
    await db.batch([
      db.insert(schema.sanctions).values({
        id, userId: workerId, reportId, severity: "heavy", level: "3_temp_block",
        blockDays: 3, blockedUntil: new Date(Date.now() + 72 * hour).toISOString(), status,
      }),
      db.insert(schema.pointLedger).values({
        id: `violation-${id}`, userId: workerId, sourceType: "violation",
        sourceId: id, delta: -50, occurredAt: new Date().toISOString(),
      }),
      db.update(schema.users).set({ accessStatus: "blocked" }).where(eq(schema.users.id, workerId)),
    ]);
  }

  async function insertAppeal(id: string, deadlineAt: string) {
    await insertBlock(id);
    await db.insert(schema.appeals).values({
      id, sanctionId: id, userId: workerId, reason: "I was wearing PPE",
      evidencePhotoRef: evidence, deadlineAt,
    });
  }

  const readSanction = (id: string) =>
    db.select().from(schema.sanctions).where(eq(schema.sanctions.id, id)).get();
  const readAppeal = (id: string) =>
    db.select().from(schema.appeals).where(eq(schema.appeals.id, id)).get();
  const readWorker = () =>
    db.select().from(schema.users).where(eq(schema.users.id, workerId)).get();
  const readRestorations = () =>
    db.select().from(schema.pointLedger).where(eq(schema.pointLedger.sourceType, "appeal_restore"));
  const decidePath = (id: string) => `/api/sanctions/appeals/${id}/decide`;

  it("escalates overdue pending appeals and leaves the sanction and block in place", async () => {
    await insertAppeal("overdue", new Date(Date.now() - hour).toISOString());
    await insertAppeal("fresh", new Date(Date.now() + hour).toISOString());
    const response = await call("/api/sanctions/appeals", await login("SC-01"));
    expect(response.status).toBe(200);
    const { appeals } = await response.json<{ appeals: Array<Record<string, unknown>> }>();
    expect(appeals).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: "overdue", hsseDecision: "escalated", isOverdue: true, hasEvidencePhoto: true,
      }),
      expect.objectContaining({ id: "fresh", hsseDecision: "pending", isOverdue: false }),
    ]));
    expect(appeals.find(({ id }) => id === "overdue")).not.toHaveProperty("evidencePhotoRef");
    expect(await readAppeal("overdue")).toMatchObject({ hsseDecision: "escalated" });
    expect(await readSanction("overdue")).toMatchObject({ status: "appealed" });
    expect(await readWorker()).toMatchObject({ accessStatus: "blocked" });
    expect(await readRestorations()).toEqual([]);
  });

  it("routes late HSSE decisions to the committee, which can accept the appeal", async () => {
    await insertAppeal("late", new Date(Date.now() - hour).toISOString());
    const response = await call(decidePath("late"), await login("HSSE-01"), { decision: "rejected" });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: "SLA_EXPIRED_ESCALATED" });
    expect(await readAppeal("late")).toMatchObject({ hsseDecision: "escalated", scDecision: "pending" });
    expect(await readSanction("late")).toMatchObject({ status: "appealed" });

    const accepted = await call(decidePath("late"), await login("SC-01"), { decision: "accepted" });
    expect(accepted.status).toBe(200);
    expect(await readAppeal("late")).toMatchObject({
      scDecision: "accepted", decidedAt: expect.any(String),
    });
    expect(await readSanction("late")).toMatchObject({ status: "revoked" });
    expect(await readWorker()).toMatchObject({ accessStatus: "inactive" });
    expect(await readRestorations()).toMatchObject([{ userId: workerId, sourceId: "late", delta: 50 }]);
  });

  it("revokes the sanction and restores points once under concurrent acceptance", async () => {
    await insertAppeal("first", new Date(Date.now() + hour).toISOString());
    const cookie = await login("HSSE-01");
    const responses = await Promise.all([
      call(decidePath("first"), cookie, { decision: "accepted" }),
      call(decidePath("first"), cookie, { decision: "accepted" }),
    ]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await readAppeal("first")).toMatchObject({
      hsseDecision: "accepted", decidedAt: expect.any(String),
    });
    expect(await readSanction("first")).toMatchObject({ status: "revoked" });
    expect(await readWorker()).toMatchObject({ accessStatus: "inactive" });
    expect(await readRestorations()).toMatchObject([{ userId: workerId, sourceId: "first", delta: 50 }]);
  });

  it.each(["active", "appealed"] as const)("keeps access blocked when another block is %s", async (status) => {
    await insertAppeal("first", new Date(Date.now() + hour).toISOString());
    await insertBlock("other", status);
    const response = await call(decidePath("first"), await login("HSSE-01"), { decision: "accepted" });
    expect(response.status).toBe(200);
    expect(await readSanction("first")).toMatchObject({ status: "revoked" });
    expect(await readSanction("other")).toMatchObject({ status });
    expect(await readWorker()).toMatchObject({ accessStatus: "blocked" });
  });

  it("rolls back acceptance when the restoration ledger write fails", async () => {
    await insertAppeal("rollback", new Date(Date.now() + hour).toISOString());
    await env.DB.prepare(
      `CREATE TRIGGER reject_appeal_restore BEFORE INSERT ON point_ledger
       WHEN NEW.source_type = 'appeal_restore'
       BEGIN SELECT RAISE(ABORT, 'test restoration failure'); END`,
    ).run();
    try {
      const response = await call(decidePath("rollback"), await login("HSSE-01"), {
        decision: "accepted",
      });
      expect(response.status).toBe(500);
      expect(await readAppeal("rollback")).toMatchObject({ hsseDecision: "pending", decidedAt: null });
      expect(await readSanction("rollback")).toMatchObject({ status: "appealed" });
      expect(await readWorker()).toMatchObject({ accessStatus: "blocked" });
      expect(await readRestorations()).toEqual([]);
    } finally {
      await env.DB.prepare("DROP TRIGGER reject_appeal_restore").run();
    }
  });

  it("files a single appeal for a blocked worker with a 72-hour HSSE deadline and private evidence", async () => {
    await insertBlock("filing", "active");
    const cookie = await login("MH-27-05104");
    const request = { reason: "I was wearing PPE", evidencePhotoDataUrl: evidence };
    const startedAt = Date.now();
    const response = await call("/api/sanctions/filing/appeal", cookie, request);
    expect(response.status).toBe(201);
    expect(await readSanction("filing")).toMatchObject({ status: "appealed" });
    const [appeal] = await db.select().from(schema.appeals);
    expect(appeal).toMatchObject({ sanctionId: "filing", evidencePhotoRef: evidence });
    expect(Date.parse(appeal.deadlineAt)).toBeGreaterThanOrEqual(startedAt + 72 * hour);
    expect(Date.parse(appeal.deadlineAt)).toBeLessThanOrEqual(Date.now() + 72 * hour);

    const duplicate = await call("/api/sanctions/filing/appeal", cookie, request);
    expect(duplicate.status).toBe(409);
    const mine = await call("/api/sanctions/my", cookie);
    expect(mine.status).toBe(200);
    const { sanctions } = await mine.json<{ sanctions: Array<{ appeal: Record<string, unknown> }> }>();
    expect(sanctions).toMatchObject([{
      id: "filing", report: { id: "report-filing" },
      appeal: { id: appeal.id, hasEvidencePhoto: true },
    }]);
    expect(sanctions[0].appeal).not.toHaveProperty("evidencePhotoRef");

    const photoPath = `/api/sanctions/appeals/${appeal.id}/photo`;
    expect((await call(photoPath, cookie)).status).toBe(403);
    const photo = await call(photoPath, await login("HSSE-01"));
    expect(photo.status).toBe(200);
    expect(await photo.json()).toMatchObject({ evidencePhotoRef: evidence });
  });

  it("creates a level-3 sanction, deducts target points and immediately blocks access on validation", async () => {
    await insertReport("validation");
    const cookie = await login("HSSE-01");
    const payload = { decision: "valid", reportedTargetUserId: workerId, sanctionSeverity: "heavy" };
    const path = "/api/reports/validation/validate";
    const response = await call(path, cookie, payload);
    expect(response.status).toBe(200);
    const [sanction] = await db.select().from(schema.sanctions);
    expect(sanction).toMatchObject({
      userId: workerId, reportId: "validation", severity: "heavy", level: "3_temp_block",
      blockDays: 3, blockedUntil: expect.any(String), status: "active",
    });
    expect(await readWorker()).toMatchObject({ accessStatus: "blocked" });
    expect((await call(path, cookie, payload)).status).toBe(409);
    const violations = await db.select().from(schema.pointLedger).where(and(
      eq(schema.pointLedger.userId, workerId), eq(schema.pointLedger.sourceType, "violation"),
    ));
    expect(violations).toMatchObject([{ sourceId: sanction.id, delta: -50 }]);
  });

  it("uses a stored target and recent sanction history when defaulting to light severity", async () => {
    await insertBlock("prior-one");
    await insertBlock("prior-two");
    await insertReport("stored-target", { reportedTargetUserId: workerId });
    const response = await call("/api/reports/stored-target/validate", await login("HSSE-01"), {
      decision: "valid",
    });
    expect(response.status).toBe(200);
    const [sanction] = await db.select().from(schema.sanctions)
      .where(eq(schema.sanctions.reportId, "stored-target"));
    expect(sanction).toMatchObject({
      userId: workerId, severity: "light", level: "2_coaching", blockDays: null,
    });
  });

  it("returns only zone counts and anonymized recent violations in Info K3", async () => {
    await insertReport("private-violation", {
      status: "valid", reportedTargetUserId: workerId,
      description: "Joko S. reported Budi Santoso", safeWayTip: "Wear complete PPE",
    });
    await insertReport("old-violation", {
      status: "valid", incidentTime: new Date(Date.now() - 8 * day).toISOString(),
      safeWayTip: "Old advice",
    });
    await db.insert(schema.incidents90d).values({
      id: "private-incident", zoneId: "zone-dermaga-a",
      occurredAt: new Date(Date.now() - day).toISOString(),
      summary: "Private incident summary", chronology: "Private incident chronology",
    });

    const response = await call("/api/weather/info-k3", await login("MH-27-05104"));
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toMatchObject({
      violations7d: [{ id: "private-violation", safeWayTip: "Wear complete PPE" }],
      dangerZones: expect.arrayContaining([
        expect.objectContaining({ zoneId: "zone-dermaga-a", incidents30d: 1, incidents90d: 1 }),
      ]),
    });
    expect(JSON.stringify(result)).not.toMatch(
      /chronology|summary|Joko S\.|Budi Santoso|reporterId|reportedTargetUserId/i,
    );
  });

  it.each(["unset", "unreachable", "invalid JSON", "invalid forecast"] as const)(
    "uses the latest seeded snapshot when BMKG is %s",
    async (failure) => {
      const cookie = await login("MH-27-05104");
      const bindings = { ...env, BMKG_FORECAST_URL: failure === "unset" ? undefined : "https://bmkg.example/forecast" };
      const fetchMock = vi.spyOn(globalThis, "fetch");
      if (failure === "unreachable") fetchMock.mockRejectedValueOnce(new Error("Offline"));
      if (failure === "invalid JSON") fetchMock.mockResolvedValueOnce(new Response("{"));
      if (failure === "invalid forecast") fetchMock.mockResolvedValueOnce(Response.json({ gustKnots: "35" }));
      try {
        const response = await call("/api/weather/info-k3", cookie, undefined, bindings);
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
          snapshot: { id: "weather-snap-01", gustKnots: 35 },
          suggestedTemplate: "strong_wind",
        });
      } finally {
        fetchMock.mockRestore();
      }
    },
  );

  it("lets only HSSE publish a note and replaces the general fallback", async () => {
    await db.delete(schema.weatherNotes).where(eq(schema.weatherNotes.templateKey, "strong_wind"));
    const note = {
      templateKey: "strong_wind", meaningText: "Secure loose material",
      precautions: ["Stay clear of suspended loads"],
    };
    const workerCookie = await login("MH-27-05104");
    expect((await call("/api/weather/notes", workerCookie, note)).status).toBe(403);
    expect((await call("/api/weather/notes", await login("SC-01"), note)).status).toBe(403);
    const before = await call("/api/weather/info-k3", workerCookie);
    expect(await before.json()).toMatchObject({
      isGeneralFallback: true, activeNote: { templateKey: "general_fallback" },
    });

    expect((await call("/api/weather/notes", await login("HSSE-01"), note)).status).toBe(201);
    const published = await db.select().from(schema.weatherNotes)
      .where(eq(schema.weatherNotes.templateKey, "strong_wind")).get();
    expect(published).toMatchObject({
      isDraft: false, publishedBy: "user-hsse-01", publishedAt: expect.any(String),
    });
    const after = await call("/api/weather/info-k3", workerCookie);
    expect(await after.json()).toMatchObject({ isGeneralFallback: false, activeNote: note });
  });

  it("uses a valid BMKG forecast without publishing a weather note", async () => {
    const cookie = await login("MH-27-05104");
    await db.update(schema.weatherNotes).set({
      publishedAt: new Date(Date.now() - day).toISOString(),
    }).where(eq(schema.weatherNotes.templateKey, "strong_wind"));
    const forecast = {
      windKnots: 6, gustKnots: 10, windDir: "Utara", condition: "Cerah",
      waveMeters: 0.4, visibilityKm: 10,
    };
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json(forecast));
    try {
      const response = await call("/api/weather/info-k3", cookie, undefined, {
        ...env, BMKG_FORECAST_URL: "https://bmkg.example/forecast",
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        snapshot: { ...forecast, source: "bmkg" }, suggestedTemplate: "calm",
        isGeneralFallback: true, activeNote: { templateKey: "general_fallback" },
      });
      expect(await db.select().from(schema.weatherNotes)).toHaveLength(2);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("uses rolling points and today's completed missions in the personal summary", async () => {
    const now = Date.now();
    await db.insert(schema.inductionSessions).values({
      id: "today-session", userId: workerId, status: "exited",
      activatedAt: new Date(now).toISOString(),
    });
    await db.insert(schema.pointLedger).values([
      { id: "within", userId: workerId, sourceType: "induction", delta: 210, occurredAt: new Date(now - 89 * day).toISOString() },
      { id: "focus", userId: workerId, sourceType: "focus_mission", sourceId: "today-session", delta: 5, occurredAt: new Date(now).toISOString() },
      { id: "penalty", userId: workerId, sourceType: "violation", delta: -10, occurredAt: new Date(now).toISOString() },
      { id: "outside", userId: workerId, sourceType: "report", delta: 500, occurredAt: new Date(now - 91 * day).toISOString() },
      { id: "future", userId: workerId, sourceType: "report", delta: 500, occurredAt: new Date(now + day).toISOString() },
    ]);

    const response = await call("/api/points/me", await login("MH-27-05104"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      points90d: 205, tier: "Silver", nextTier: "Gold", pointsToNextTier: 295,
      todayMissions: { inductionDone: true, focusMissionStatus: "passed", recentReports: [] },
    });
  });

  it("ranks workers and averages company scores including workers with zero points", async () => {
    const now = new Date().toISOString();
    await db.update(schema.users).set({ companyId: "comp-pbm-a" }).where(eq(schema.users.id, "user-joko"));
    await db.update(schema.companies).set({ workerCount: 2 }).where(eq(schema.companies.id, "comp-pbm-a"));
    await db.insert(schema.pointLedger).values([
      { id: "rolling", userId: workerId, sourceType: "report", delta: 1000, occurredAt: now },
      { id: "expired", userId: "user-joko", sourceType: "report", delta: 900, occurredAt: new Date(Date.now() - 91 * day).toISOString() },
    ]);
    await db.insert(schema.inductionSessions).values([
      { id: "today-active", userId: workerId, status: "active", activatedAt: now },
      { id: "today-exited", userId: workerId, status: "exited", activatedAt: now },
    ]);
    await insertReport("company-valid", { status: "valid", validatedAt: now });

    const cookie = await login("MH-27-05104");
    const response = await call("/api/points/leaderboard", cookie);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      individual: [
        { userId: workerId, companyName: "PBM A", points90d: 1000, tier: "Platinum" },
        expect.objectContaining({ points90d: 0, tier: "Bronze" }),
        expect.objectContaining({ points90d: 0, tier: "Bronze" }),
      ],
      companies: expect.arrayContaining([
        expect.objectContaining({
          companyId: "comp-pbm-a", workerCount: 2, avgPoints90d: 500, tier: "Gold",
          inductionPct: 50, validReportsCount: 1, needsCsmsCoaching: true,
        }),
      ]),
    });

    await db.insert(schema.inductionSessions).values({
      id: "second-worker", userId: "user-joko", status: "active", activatedAt: now,
    });
    const updated = await call("/api/points/leaderboard", cookie);
    expect(await updated.json()).toMatchObject({
      companies: expect.arrayContaining([
        expect.objectContaining({ companyId: "comp-pbm-a", inductionPct: 100, needsCsmsCoaching: false }),
      ]),
    });
  });
});
