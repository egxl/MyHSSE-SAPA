import { DEFAULT_CALIBRATION } from "@sapa/shared";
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

  async function call(
    path: string, cookie = "", body?: object, bindings = env, method = body ? "POST" : "GET",
  ) {
    return app.request(path, {
      method,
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
  const overviewPath = "/api/dashboard/overview";
  const calibrationPath = "/api/config/calibration";
  const approvePath = (id: string) => `/api/dashboard/induction-modules/${id}/approve`;

  it("preserves an active induction module when HSSE tries to approve it", async () => {
    const response = await call(approvePath("mod-active-01"), await login("HSSE-01"), {});
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "MODULE_NOT_DRAFT" });
    expect(await db.select().from(schema.inductionModules)
      .where(eq(schema.inductionModules.id, "mod-active-01")).get()).toMatchObject({ status: "active" });
  });

  it("counts current workers, today's PPE and induction results, and unresolved safety items", async () => {
    const now = new Date().toISOString();
    const yesterday = new Date(Date.now() - day).toISOString();
    await insertAppeal("dashboard-open", new Date(Date.now() + hour).toISOString());
    await db.update(schema.appeals).set({ hsseDecision: "escalated" });
    await insertReport("dashboard-pending");
    const check = {
      userId: workerId, faceScore: 0.9, helmetScore: 0.9, vestScore: 0.9, bootsScore: 0.9,
      checklistJson: "{}", createdAt: now,
    };
    await db.batch([
      db.insert(schema.ppeChecks).values([
        { ...check, id: "auto-pass", aiOutcome: "passed" },
        { ...check, id: "gate-pass", aiOutcome: "review", gateDecision: "approved" },
        { ...check, id: "review", userId: "user-joko", aiOutcome: "review" },
        { ...check, id: "old-check", aiOutcome: "passed", createdAt: yesterday },
      ]),
      db.insert(schema.inductionSessions).values([
        {
          id: "in-area", userId: workerId, status: "active", activatedAt: now,
          expiresAt: new Date(Date.now() + hour).toISOString(),
        },
        { id: "waiting", userId: "user-joko", status: "in_progress", ppeCheckId: "review" },
        { id: "stale", userId: "user-joko", status: "active", activatedAt: yesterday, expiresAt: yesterday },
      ]),
      db.insert(schema.stopWorkEvents).values({
        id: "dashboard-stop", reporterId: "user-joko", zoneId: "zone-dermaga-a",
        hazardType: "blind_spot", createdAt: now,
      }),
    ]);

    const response = await call(overviewPath, await login("GATE-01"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      kpis: {
        workersInArea: 1, ppePassCount: 2, ppePassPct: 67,
        inductionPassedCount: 1, inductionPct: 50, pendingReports: 1,
        activeStopWork: 1, openAppeals: 1, blockedUsers: 2,
      },
    });
  });

  it("returns all 12 heat map zones with aggregate counts and current density only", async () => {
    const now = Date.now();
    const at = (millisecondsAgo: number) => new Date(now - millisecondsAgo).toISOString();
    await db.batch([
      db.insert(schema.inductionSessions).values([
        { id: "current", userId: workerId, status: "active", activatedAt: at(hour), expiresAt: at(-hour) },
        { id: "exited", userId: "user-joko", status: "exited", activatedAt: at(hour) },
      ]),
      db.insert(schema.zonePresence).values([
        { id: "first", userId: workerId, zoneId: "zone-dermaga-a", recordedAt: at(3000) },
        { id: "second", userId: workerId, zoneId: "zone-dermaga-b", recordedAt: at(2000) },
        { id: "repeat", userId: workerId, zoneId: "zone-dermaga-b", recordedAt: at(1000) },
        { id: "left", userId: "user-joko", zoneId: "zone-dermaga-b", recordedAt: at(1000) },
      ]),
    ]);
    await insertReport("heat-recent", { status: "valid", incidentTime: at(day) });
    await insertReport("heat-old", { status: "valid", incidentTime: at(8 * day) });
    await insertReport("heat-invalid", { status: "invalid", incidentTime: at(day) });

    const response = await call(overviewPath, await login("HSSE-01"));
    expect(response.status).toBe(200);
    const { heatmapZones } = await response.json<{ heatmapZones: Array<Record<string, unknown>> }>();
    expect(heatmapZones).toHaveLength(12);
    expect(new Set(heatmapZones.map(({ zoneId }) => zoneId)).size).toBe(12);
    expect(heatmapZones.find(({ zoneId }) => zoneId === "zone-dermaga-a")).toEqual({
      zoneId: "zone-dermaga-a", code: "DRM-A", name: "Dermaga A", isToolZone: true,
      density: 0, reports7d: 1, incidents90d: 0,
    });
    expect(heatmapZones.find(({ zoneId }) => zoneId === "zone-dermaga-b")).toMatchObject({ density: 1 });
    expect(heatmapZones.find(({ zoneId }) => zoneId === "zone-lapangan-c")).toMatchObject({ incidents90d: 1 });
    expect(JSON.stringify(heatmapZones)).not.toMatch(/user-budi|user-joko|recordedAt/i);
  });

  it("ranks danger zones over 30 and 90 days and exposes chronology only on the dashboard", async () => {
    const now = Date.now();
    const daysAgo = (days: number) => new Date(now - days * day).toISOString();
    await insertReport("recent-violation", { status: "valid", incidentTime: daysAgo(1) });
    await insertReport("recent-near-miss", { status: "valid", category: "near_miss", incidentTime: daysAgo(2) });
    await insertReport("previous-violation", {
      status: "valid", zoneId: "zone-dermaga-b", incidentTime: daysAgo(40),
    });
    const incident = {
      id: "dashboard-incident", zoneId: "zone-dermaga-a", occurredAt: daysAgo(31),
      summary: "Incident summary", chronology: "Detailed sequence of events",
    };
    await db.insert(schema.incidents90d).values([
      incident,
      { ...incident, id: "out-of-window", occurredAt: daysAgo(91) },
      { ...incident, id: "secondary-incident", zoneId: "zone-dermaga-b", occurredAt: daysAgo(40) },
    ]);

    const response = await call(overviewPath, await login("SC-01"));
    expect(response.status).toBe(200);
    const result = await response.json<{
      dangerZones: Array<Record<string, unknown>>;
      incidentChronologies90d: Array<Record<string, unknown>>;
    }>();
    expect(result.dangerZones[0]).toMatchObject({
      zoneId: incident.zoneId, violations30d: 1, nearMisses30d: 1,
      incidents30d: 0, incidents90d: 1, trend: "up",
    });
    expect(result.dangerZones).toContainEqual(expect.objectContaining({
      zoneId: "zone-dermaga-b", violations30d: 0, incidents90d: 1, trend: "down",
    }));
    expect(result.incidentChronologies90d).toContainEqual({ ...incident, zoneName: "Dermaga A" });
    expect(result.incidentChronologies90d.map(({ id }) => id)).not.toContain("out-of-window");

    const workerCookie = await login("MH-27-05104");
    expect((await call(overviewPath, workerCookie)).status).toBe(403);
    const info = await call("/api/weather/info-k3", workerCookie);
    expect(info.status).toBe(200);
    expect(await info.text()).not.toMatch(/chronology|Detailed sequence of events/i);
  });

  it("lists induction modules and suggests the strongest recent validated report cluster", async () => {
    await insertReport("cluster-1", { status: "valid" });
    await insertReport("cluster-2", { status: "valid" });
    await insertReport("cluster-invalid", { status: "invalid" });
    await insertReport("cluster-old", { status: "valid", incidentTime: new Date(Date.now() - 8 * day).toISOString() });
    const response = await call(overviewPath, await login("HSSE-01"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      inductionDrafts: {
        modules: expect.arrayContaining([
          expect.objectContaining({ id: "mod-draft-01", status: "draft", quizJson: expect.any(String) }),
          expect.objectContaining({ id: "mod-active-01", status: "active" }),
        ]),
        clusterSuggestion: {
          zoneId: "zone-dermaga-a", zoneName: "Dermaga A", category: "ppe_incomplete", reportCount: 2,
        },
      },
    });
  });

  it("allows only HSSE to approve an induction module and returns 404 for an unknown module", async () => {
    const id = "mod-draft-01";
    const readModule = () => db.select().from(schema.inductionModules)
      .where(eq(schema.inductionModules.id, id)).get();
    for (const role of ["GATE-01", "SC-01", "MH-27-05104"]) {
      expect((await call(approvePath(id), await login(role), undefined, env, "POST")).status).toBe(403);
    }
    expect(await readModule()).toMatchObject({ status: "draft" });
    const cookie = await login("HSSE-01");
    expect((await call(approvePath(id), cookie, undefined, env, "POST")).status).toBe(200);
    expect(await readModule()).toMatchObject({ status: "approved" });
    expect((await call(approvePath("unknown"), cookie, undefined, env, "POST")).status).toBe(404);
  });

  it("lets dashboard roles read calibration and falls back to defaults when the row is absent", async () => {
    expect((await call(calibrationPath)).status).toBe(401);
    expect((await call(calibrationPath, await login("MH-27-05104"))).status).toBe(403);
    for (const role of ["GATE-01", "HSSE-01", "SC-01"]) {
      const response = await call(calibrationPath, await login(role));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ calibration: DEFAULT_CALIBRATION });
    }
    await db.delete(schema.calibrationConfig);
    const fallback = await call(calibrationPath, await login("GATE-01"));
    expect(await fallback.json()).toEqual({ calibration: DEFAULT_CALIBRATION });
  });

  it("validates HSSE calibration updates and persists the normalized default config", async () => {
    const { blockDaysMin, blockDaysMax, ...defaults } = DEFAULT_CALIBRATION;
    const updated = { ...defaults, induction: 17 };
    for (const role of ["GATE-01", "SC-01", "MH-27-05104"]) {
      expect((await call(calibrationPath, await login(role), updated, env, "PUT")).status).toBe(403);
    }
    const cookie = await login("HSSE-01");
    const invalid = await call(calibrationPath, cookie, {
      ...updated, ppeThresholds: { pass: 1.5, review: 0.4 },
    }, env, "PUT");
    expect(invalid.status).toBe(400);
    expect(await (await call(calibrationPath, cookie)).json()).toEqual({ calibration: DEFAULT_CALIBRATION });

    const response = await call(calibrationPath, cookie, updated, env, "PUT");
    const calibration = { ...updated, blockDaysMin, blockDaysMax };
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ calibration });
    const row = await db.select().from(schema.calibrationConfig)
      .where(eq(schema.calibrationConfig.key, "default")).get();
    expect(row).toMatchObject({ updatedBy: "user-hsse-01", updatedAt: expect.any(String) });
    expect(JSON.parse(row!.valueJson)).toEqual(calibration);
    expect(await (await call(calibrationPath, await login("GATE-01"))).json()).toEqual({ calibration });
  });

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

  it("escalates overdue pending appeals when a worker loads their sanctions", async () => {
    await insertAppeal("worker-overdue", new Date(Date.now() - hour).toISOString());
    await insertAppeal("worker-open", new Date(Date.now() + hour).toISOString());

    const response = await call("/api/sanctions/my", await login("MH-27-05104"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      sanctions: expect.arrayContaining([
        expect.objectContaining({ id: "worker-overdue", appeal: expect.objectContaining({
          hsseDecision: "escalated", scDecision: "pending", isOverdue: true,
        }) }),
        expect.objectContaining({ id: "worker-open", appeal: expect.objectContaining({
          hsseDecision: "pending", isOverdue: false,
        }) }),
      ]),
    });
    expect(await readAppeal("worker-overdue")).toMatchObject({ hsseDecision: "escalated" });
  });

  it("allows a direct Safety Committee decision on an overdue pending appeal", async () => {
    await insertAppeal("committee-overdue", new Date(Date.now() - hour).toISOString());

    const response = await call(decidePath("committee-overdue"), await login("SC-01"), { decision: "accepted" });
    expect(response.status).toBe(200);
    expect(await readAppeal("committee-overdue")).toMatchObject({
      hsseDecision: "escalated", scDecision: "accepted",
    });
    expect(await readSanction("committee-overdue")).toMatchObject({ status: "revoked" });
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

  it("excludes a revoked sanction from the threshold for repeat light violations", async () => {
    await insertBlock("prior-active", "active");
    await insertBlock("prior-revoked");
    await db.update(schema.sanctions).set({ status: "revoked" }).where(eq(schema.sanctions.id, "prior-revoked"));
    await insertReport("after-revocation", { reportedTargetUserId: workerId });

    const response = await call("/api/reports/after-revocation/validate", await login("HSSE-01"), {
      decision: "valid", sanctionSeverity: "light",
    });
    expect(response.status).toBe(200);
    expect(await db.select().from(schema.sanctions)
      .where(eq(schema.sanctions.reportId, "after-revocation")).get()).toMatchObject({ level: "1_warning" });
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

  it("shows the latest published HSSE note and live weather in induction status", async () => {
    const note = {
      templateKey: "strong_wind", meaningText: "Secure loose material before lifting",
      precautions: ["Stay clear of suspended loads"],
      quizQuestion: { prompt: "What should workers secure?", options: ["Loose material", "Nothing"], correctIndex: 0 },
    };
    const published = await call("/api/weather/notes", await login("HSSE-01"), note);
    expect(published.status).toBe(201);
    const workerCookie = await login("MH-27-05104");
    const forecast = {
      windKnots: 18, gustKnots: 28, windDir: "Barat", condition: "Hujan",
      waveMeters: 1.4, visibilityKm: 4,
    };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json(forecast));
    try {
      const response = await call("/api/induction/status", workerCookie, undefined, {
        ...env, BMKG_FORECAST_URL: "https://bmkg.example/forecast",
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ weather: {
        activeNote: note,
        snapshot: { ...forecast, source: "bmkg" },
      } });
    } finally {
      fetchMock.mockRestore();
    }
  });

  it.each([{ correctIndex: 1 }, { answerIndex: 1 }])(
    "grades the active weather question in the three-question F2b quiz with %j",
    async (answer) => {
      await db.insert(schema.inductionSessions).values({ id: "weather-session", userId: workerId });
      const note = {
        templateKey: "strong_wind", meaningText: "Stay clear of suspended loads",
        precautions: ["Secure loose material"],
        quizQuestion: {
          prompt: "Where should workers stand?", options: ["Under the load", "Clear of the load"], ...answer,
        },
      };
      expect((await call("/api/weather/notes", await login("HSSE-01"), note)).status).toBe(201);
      const workerCookie = await login("MH-27-05104");
      const path = "/api/induction/f2b/complete";
      const completion = { sessionId: "weather-session", weatherBriefingAck: true, videoCompleted: true };

      const wrong = await call(path, workerCookie, { ...completion, quizAnswers: [1, 1, 0] });
      expect(wrong.status).toBe(400);
      expect(await wrong.json()).toMatchObject({ error: "QUIZ_FAILED", correctCount: 2, total: 3 });

      const status = await call("/api/induction/status", workerCookie);
      expect(status.status).toBe(200);
      const { f2bQuiz: quiz } = await status.json() as {
        f2bQuiz: { id: string; question: string }[];
      };
      expect(quiz).toHaveLength(3);
      expect(quiz[2]).toMatchObject({ question: note.quizQuestion.prompt, options: note.quizQuestion.options });
      const correct = await call(path, workerCookie, {
        ...completion, quizAnswers: { "q-rtg-1": 1, "q-rtg-2": 1, [quiz[2].id]: 1 },
      });
      expect(correct.status).toBe(200);
      expect(await correct.json()).toMatchObject({ completed: true, pointsAwarded: 10 });
    },
  );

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
