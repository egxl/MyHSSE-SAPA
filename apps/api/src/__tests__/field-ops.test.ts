import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import { createD1, schema } from "../db";
import { DEMO_DEFAULT_PIN, seedDemoDatabase } from "../db/seed";
import { seedShowcaseData } from "../db/showcase";
import app, { type Env } from "../index";

const migrationSqlFiles = Object.entries(
  import.meta.glob<string>("../../drizzle/*.sql", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, sqlText]) => sqlText);

async function applyTestMigrations(db: D1Database): Promise<void> {
  for (const migrationSql of migrationSqlFiles) {
    for (const statement of migrationSql.split("--> statement-breakpoint")) {
      const trimmed = statement.trim();
      if (trimmed) {
        await db.prepare(trimmed).run();
      }
    }
  }
}

const TEST_SECRET = "test-session-secret-32-chars-min";

function extractSessionCookieHeader(setCookieHeader: string | null): string {
  if (!setCookieHeader) {
    throw new Error("Missing Set-Cookie header");
  }
  const match = setCookieHeader.match(/sapa_session=([^;]+)/);
  if (!match) {
    throw new Error(`sapa_session not found in Set-Cookie: ${setCookieHeader}`);
  }
  return `sapa_session=${match[1]}`;
}

describe("Slice 2 Task 2: F3 Operating Zone API (/api/zones)", () => {
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
  let baseEnv: Env;

  beforeAll(async () => {
    proxy = await getPlatformProxy<Env>({
      persist: false,
    });

    await applyTestMigrations(proxy.env.DB);

    baseEnv = {
      ...proxy.env,
      SESSION_SECRET: TEST_SECRET,
      ENABLE_DEMO_SIM: "true",
    };
  }, 30000);

  beforeEach(async () => {
    const db = createD1(baseEnv.DB);
    await seedDemoDatabase(db);
  });

  afterAll(async () => {
    await proxy?.dispose();
  });

  async function loginAs(myhsseId: string): Promise<string> {
    const res = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ myhsseId, pin: DEMO_DEFAULT_PIN }),
      },
      baseEnv,
    );
    expect(res.status).toBe(200);
    return extractSessionCookieHeader(res.headers.get("set-cookie"));
  }

  async function activateWorkerSession(cookie: string, zoneId = "zone-dermaga-a"): Promise<string> {
    const ppeRes = await app.request(
      "/api/induction/ppe-check",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          selfieDataUrl: "data:image/jpeg;base64,selfie",
          bootsDataUrl: "data:image/jpeg;base64,boots",
          checklist: { helmet: true, vest: true, boots: true },
          declarationAccepted: true,
          zoneId,
          simScores: { face: 0.9, helmet: 0.9, vest: 0.9, boots: 0.9 },
        }),
      },
      baseEnv,
    );
    expect(ppeRes.status).toBe(200);
    const ppeBody = (await ppeRes.json()) as { sessionId: string };
    expect(ppeBody.sessionId).toBeTruthy();

    const completeRes = await app.request(
      "/api/induction/f2b/complete",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          sessionId: ppeBody.sessionId,
          weatherBriefingAck: true,
          videoCompleted: true,
          quizAnswers: [1, 1, 1],
        }),
      },
      baseEnv,
    );
    expect(completeRes.status).toBe(200);
    return ppeBody.sessionId;
  }

  it("GET /api/zones returns the 12 seeded zones", async () => {
    const budiCookie = await loginAs("MH-27-05104");

    const res = await app.request(
      "/api/zones",
      {
        headers: { Cookie: budiCookie },
      },
      baseEnv,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      zones: Array<{ id: string; code: string; name: string; isToolZone: boolean }>;
    };
    expect(body.zones).toHaveLength(12);
    expect(body.zones).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "zone-dermaga-a",
          code: "DRM-A",
          name: "Dermaga A",
          isToolZone: true,
        }),
        expect.objectContaining({
          id: "zone-istirahat",
          code: "REST-01",
          name: "Area istirahat",
          isToolZone: false,
        }),
      ]),
    );
  });

  it("POST /api/zones/ping with headsetConnected: true in a tool zone sets focusMissionFailedReason and POST /api/zones/exit yields 0 Misi Fokus points", async () => {
    const budiCookie = await loginAs("MH-27-05104");
    const sessionId = await activateWorkerSession(budiCookie);

    const pingRes = await app.request(
      "/api/zones/ping",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          zoneId: "zone-dermaga-a",
          headsetConnected: true,
        }),
      },
      baseEnv,
    );

    expect(pingRes.status).toBe(200);
    const pingBody = (await pingRes.json()) as {
      recorded: boolean;
      focusMissionFailedReason: string | null;
    };
    expect(pingBody.recorded).toBe(true);
    expect(pingBody.focusMissionFailedReason).toBe("headset");

    const db = createD1(baseEnv.DB);
    const presenceRows = await db
      .select()
      .from(schema.zonePresence)
      .where(
        and(
          eq(schema.zonePresence.userId, "user-budi"),
          eq(schema.zonePresence.zoneId, "zone-dermaga-a"),
        ),
      );
    expect(presenceRows).toHaveLength(1);

    const sessionRow = await db
      .select()
      .from(schema.inductionSessions)
      .where(eq(schema.inductionSessions.id, sessionId))
      .get();
    expect(sessionRow?.focusMissionFailedReason).toBe("headset");

    const exitRes = await app.request(
      "/api/zones/exit",
      {
        method: "POST",
        headers: { Cookie: budiCookie },
      },
      baseEnv,
    );
    expect(exitRes.status).toBe(200);
    const exitBody = (await exitRes.json()) as {
      exited: boolean;
      alreadyExited: boolean;
      focusMissionPassed: boolean;
      pointsAwarded: number;
      accessStatus: string;
    };
    expect(exitBody.exited).toBe(true);
    expect(exitBody.alreadyExited).toBe(false);
    expect(exitBody.focusMissionPassed).toBe(false);
    expect(exitBody.pointsAwarded).toBe(0);
    expect(exitBody.accessStatus).toBe("inactive");

    const exitedSession = await db
      .select()
      .from(schema.inductionSessions)
      .where(eq(schema.inductionSessions.id, sessionId))
      .get();
    expect(exitedSession?.status).toBe("exited");
    expect(exitedSession?.exitedAt).toBeTruthy();

    const budiUser = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, "user-budi"))
      .get();
    expect(budiUser?.accessStatus).toBe("inactive");

    const focusPoints = await db
      .select()
      .from(schema.pointLedger)
      .where(
        and(
          eq(schema.pointLedger.userId, "user-budi"),
          eq(schema.pointLedger.sourceType, "focus_mission"),
        ),
      );
    expect(focusPoints).toHaveLength(0);
  });

  it("Review Focus #1: opening SAPA in operating zone to trigger F5 Stop Work still earns +5 Misi Fokus points on exit (idempotent on double-exit)", async () => {
    const budiCookie = await loginAs("MH-27-05104");
    const sessionId = await activateWorkerSession(budiCookie);

    const pingRes = await app.request(
      "/api/zones/ping",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          zoneId: "zone-lapangan-c",
          openedInOperatingZone: true,
        }),
      },
      baseEnv,
    );
    expect(pingRes.status).toBe(200);
    const pingBody = (await pingRes.json()) as {
      focusMissionFailedReason: string | null;
    };
    expect(pingBody.focusMissionFailedReason).toBe("opened_in_zone");

    const db = createD1(baseEnv.DB);
    await db.insert(schema.stopWorkEvents).values({
      id: "sw-exempt-01",
      reporterId: "user-budi",
      zoneId: "zone-lapangan-c",
      hazardType: "unstable_load",
      gpsDetected: true,
      status: "active",
    });

    const exit1Res = await app.request(
      "/api/zones/exit",
      {
        method: "POST",
        headers: { Cookie: budiCookie },
      },
      baseEnv,
    );
    expect(exit1Res.status).toBe(200);
    const exit1Body = (await exit1Res.json()) as {
      exited: boolean;
      alreadyExited: boolean;
      focusMissionPassed: boolean;
      pointsAwarded: number;
      accessStatus: string;
    };
    expect(exit1Body.exited).toBe(true);
    expect(exit1Body.alreadyExited).toBe(false);
    expect(exit1Body.focusMissionPassed).toBe(true);
    expect(exit1Body.pointsAwarded).toBe(5);
    expect(exit1Body.accessStatus).toBe("inactive");

    const exit2Res = await app.request(
      "/api/zones/exit",
      {
        method: "POST",
        headers: { Cookie: budiCookie },
      },
      baseEnv,
    );
    expect(exit2Res.status).toBe(200);
    const exit2Body = (await exit2Res.json()) as {
      exited: boolean;
      alreadyExited: boolean;
      pointsAwarded: number;
    };
    expect(exit2Body.exited).toBe(true);
    expect(exit2Body.alreadyExited).toBe(true);
    expect(exit2Body.pointsAwarded).toBe(0);

    const focusPoints = await db
      .select()
      .from(schema.pointLedger)
      .where(
        and(
          eq(schema.pointLedger.userId, "user-budi"),
          eq(schema.pointLedger.sourceType, "focus_mission"),
          eq(schema.pointLedger.sourceId, sessionId),
        ),
      );
    expect(focusPoints).toHaveLength(1);
    expect(focusPoints[0]?.delta).toBe(5);
  });

  it("POST /api/zones/ping with unknown zoneId returns 400 INVALID_ZONE", async () => {
    const budiCookie = await loginAs("MH-27-05104");

    const res = await app.request(
      "/api/zones/ping",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          zoneId: "zone-unknown-99",
        }),
      },
      baseEnv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("INVALID_ZONE");
  });

  it("headset warning is never cleared by Stop Work or subsequent non-headset pings, while clean exit awards +5", async () => {
    const budiCookie = await loginAs("MH-27-05104");
    const sessionId = await activateWorkerSession(budiCookie);

    const db = createD1(baseEnv.DB);
    await db.insert(schema.stopWorkEvents).values({
      id: "sw-headset-test",
      reporterId: "user-budi",
      zoneId: "zone-dermaga-a",
      hazardType: "blind_spot",
      gpsDetected: true,
      status: "active",
    });

    const p1 = await app.request(
      "/api/zones/ping",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          zoneId: "zone-dermaga-a",
          headsetConnected: true,
        }),
      },
      baseEnv,
    );
    expect(p1.status).toBe(200);
    expect(((await p1.json()) as { focusMissionFailedReason: string | null }).focusMissionFailedReason).toBe("headset");

    const p2 = await app.request(
      "/api/zones/ping",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          zoneId: "zone-lapangan-a",
          openedInOperatingZone: true,
        }),
      },
      baseEnv,
    );
    expect(p2.status).toBe(200);
    expect(((await p2.json()) as { focusMissionFailedReason: string | null }).focusMissionFailedReason).toBe("headset");

    const exit1 = await app.request(
      "/api/zones/exit",
      {
        method: "POST",
        headers: { Cookie: budiCookie },
      },
      baseEnv,
    );
    expect(exit1.status).toBe(200);
    const exit1Body = (await exit1.json()) as { focusMissionPassed: boolean; pointsAwarded: number };
    expect(exit1Body.focusMissionPassed).toBe(false);
    expect(exit1Body.pointsAwarded).toBe(0);

    // Start a fresh session for Budi and exit cleanly without warnings
    const cleanSessionId = await activateWorkerSession(budiCookie);
    expect(cleanSessionId).not.toBe(sessionId);

    const cleanPing = await app.request(
      "/api/zones/ping",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          zoneId: "zone-istirahat",
          headsetConnected: true,
        }),
      },
      baseEnv,
    );
    expect(cleanPing.status).toBe(200);
    expect(((await cleanPing.json()) as { focusMissionFailedReason: string | null }).focusMissionFailedReason).toBeNull();

    const cleanExit = await app.request(
      "/api/zones/exit",
      {
        method: "POST",
        headers: { Cookie: budiCookie },
      },
      baseEnv,
    );
    expect(cleanExit.status).toBe(200);
    const cleanExitBody = (await cleanExit.json()) as { focusMissionPassed: boolean; pointsAwarded: number };
    expect(cleanExitBody.focusMissionPassed).toBe(true);
    expect(cleanExitBody.pointsAwarded).toBe(5);
  });

  it("prior-shift active Stop Work (createdAt < session.activatedAt) does NOT exempt opened_in_zone on exit (0 Misi Fokus points)", async () => {
    const budiCookie = await loginAs("MH-27-05104");
    const sessionId = await activateWorkerSession(budiCookie);

    const db = createD1(baseEnv.DB);
    const sessionRow = await db
      .select({ activatedAt: schema.inductionSessions.activatedAt })
      .from(schema.inductionSessions)
      .where(eq(schema.inductionSessions.id, sessionId))
      .get();
    expect(sessionRow?.activatedAt).toBeTruthy();

    const priorShiftCreatedAt = new Date(
      Date.parse(sessionRow!.activatedAt!) - 60 * 60 * 1000,
    ).toISOString();

    await db.insert(schema.stopWorkEvents).values({
      id: "sw-prior-shift-01",
      clientId: "sw-prior-shift-client-01",
      reporterId: "user-budi",
      zoneId: "zone-lapangan-c",
      hazardType: "unstable_load",
      gpsDetected: true,
      status: "active",
      createdAt: priorShiftCreatedAt,
    });

    const pingRes = await app.request(
      "/api/zones/ping",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          zoneId: "zone-lapangan-c",
          openedInOperatingZone: true,
        }),
      },
      baseEnv,
    );
    expect(pingRes.status).toBe(200);
    expect(
      ((await pingRes.json()) as { focusMissionFailedReason: string | null })
        .focusMissionFailedReason,
    ).toBe("opened_in_zone");

    const exitRes = await app.request(
      "/api/zones/exit",
      {
        method: "POST",
        headers: { Cookie: budiCookie },
      },
      baseEnv,
    );
    expect(exitRes.status).toBe(200);
    const exitBody = (await exitRes.json()) as {
      exited: boolean;
      focusMissionPassed: boolean;
      pointsAwarded: number;
    };
    expect(exitBody.exited).toBe(true);
    expect(exitBody.focusMissionPassed).toBe(false);
    expect(exitBody.pointsAwarded).toBe(0);

    const focusPoints = await db
      .select()
      .from(schema.pointLedger)
      .where(
        and(
          eq(schema.pointLedger.userId, "user-budi"),
          eq(schema.pointLedger.sourceType, "focus_mission"),
          eq(schema.pointLedger.sourceId, sessionId),
        ),
      );
    expect(focusPoints).toHaveLength(0);
  });
});

describe("Slice 2 Task 3: F4 Tegur & Lapor API (/api/reports)", () => {
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
  let baseEnv: Env;

  beforeAll(async () => {
    proxy = await getPlatformProxy<Env>({
      persist: false,
    });

    await applyTestMigrations(proxy.env.DB);

    baseEnv = {
      ...proxy.env,
      SESSION_SECRET: TEST_SECRET,
      ENABLE_DEMO_SIM: "true",
    };
  }, 30000);

  beforeEach(async () => {
    const db = createD1(baseEnv.DB);
    await seedDemoDatabase(db);
  });

  afterAll(async () => {
    await proxy?.dispose();
  });

  async function loginAs(myhsseId: string): Promise<string> {
    const res = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ myhsseId, pin: DEMO_DEFAULT_PIN }),
      },
      baseEnv,
    );
    expect(res.status).toBe(200);
    return extractSessionCookieHeader(res.headers.get("set-cookie"));
  }

  it("Review Focus #2: POST /api/reports is idempotent on clientId and returns 200 deduplicated: true without creating a duplicate row", async () => {
    const budiCookie = await loginAs("MH-27-05104");
    const payload = {
      clientId: "client-report-dedup-01",
      zoneId: "zone-dermaga-a",
      category: "ppe_incomplete",
      incidentTime: "2026-12-07T08:00:00.000Z",
      description: "Pekerja belum memasang tali dagu helm di dermaga",
      reportedTargetUserId: "user-joko",
      photoDataUrl: "data:image/jpeg;base64,fakePhotoPayload",
    };

    const firstRes = await app.request(
      "/api/reports",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify(payload),
      },
      baseEnv,
    );
    expect(firstRes.status).toBe(201);
    const firstBody = (await firstRes.json()) as {
      report: { id: string; clientId: string; hasPhoto: boolean; photoRef?: unknown };
      deduplicated: boolean;
    };
    expect(firstBody.deduplicated).toBe(false);
    expect(firstBody.report.clientId).toBe(payload.clientId);
    expect(firstBody.report.hasPhoto).toBe(true);
    expect(firstBody.report).not.toHaveProperty("photoRef");

    const secondRes = await app.request(
      "/api/reports",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify(payload),
      },
      baseEnv,
    );
    expect(secondRes.status).toBe(200);
    const secondBody = (await secondRes.json()) as {
      report: { id: string; clientId: string };
      deduplicated: boolean;
    };
    expect(secondBody.deduplicated).toBe(true);
    expect(secondBody.report.id).toBe(firstBody.report.id);

    const db = createD1(baseEnv.DB);
    const rows = await db
      .select()
      .from(schema.reports)
      .where(eq(schema.reports.clientId, payload.clientId));
    expect(rows).toHaveLength(1);
  });

  it("Review Focus #3: enforces isAnonymous only for near_miss and never deducts -20 on near_miss reports", async () => {
    const budiCookie = await loginAs("MH-27-05104");
    const hsseCookie = await loginAs("HSSE-01");

    // Non-near-miss anonymous must fail with 400
    const badAnonRes = await app.request(
      "/api/reports",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          clientId: "client-bad-anon-01",
          zoneId: "zone-dermaga-a",
          category: "ppe_incomplete",
          incidentTime: "2026-12-07T08:05:00.000Z",
          description: "Anonim untuk kategori non-near-miss",
          isAnonymous: true,
        }),
      },
      baseEnv,
    );
    expect(badAnonRes.status).toBe(400);
    const badAnonBody = (await badAnonRes.json()) as { error: string };
    expect(badAnonBody.error).toBe("ANONYMOUS_ONLY_FOR_NEAR_MISS");

    // Anonymous near_miss succeeds with reporterId = null
    const anonNearMissRes = await app.request(
      "/api/reports",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          clientId: "client-anon-nm-01",
          zoneId: "zone-lapangan-c",
          category: "near_miss",
          incidentTime: "2026-12-07T08:10:00.000Z",
          description: "Hampir tertabrak reach stacker di tikungan",
          isAnonymous: true,
        }),
      },
      baseEnv,
    );
    expect(anonNearMissRes.status).toBe(201);
    const anonNearMissBody = (await anonNearMissRes.json()) as {
      report: { id: string; reporterId: string | null; isAnonymous: boolean };
    };
    expect(anonNearMissBody.report.isAnonymous).toBe(true);
    expect(anonNearMissBody.report.reporterId).toBeNull();

    // Non-anonymous near_miss (submitted > 60 min later so separate group)
    const namedNearMissRes = await app.request(
      "/api/reports",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          clientId: "client-named-nm-01",
          zoneId: "zone-lapangan-c",
          category: "near_miss",
          incidentTime: "2026-12-07T10:15:00.000Z",
          description: "Kontainer hampir jatuh saat angin kencang",
          isAnonymous: false,
        }),
      },
      baseEnv,
    );
    expect(namedNearMissRes.status).toBe(201);
    const namedNearMissBody = (await namedNearMissRes.json()) as {
      report: { id: string; reporterId: string | null };
    };
    expect(namedNearMissBody.report.reporterId).toBe("user-budi");

    // Queue shows "Anonim (near miss)" for anonymous report
    const queueRes = await app.request(
      "/api/reports/queue",
      { headers: { Cookie: hsseCookie } },
      baseEnv,
    );
    expect(queueRes.status).toBe(200);
    const queueBody = (await queueRes.json()) as {
      items: Array<{ id: string; reporterName: string }>;
    };
    const anonQueueItem = queueBody.items.find((i) => i.id === anonNearMissBody.report.id);
    expect(anonQueueItem?.reporterName).toBe("Anonim (near miss)");

    // Validate both near_miss reports as "fake" -> neither deducts -20
    for (const id of [anonNearMissBody.report.id, namedNearMissBody.report.id]) {
      const valRes = await app.request(
        `/api/reports/${id}/validate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: hsseCookie },
          body: JSON.stringify({ decision: "fake" }),
        },
        baseEnv,
      );
      expect(valRes.status).toBe(200);
    }

    const db = createD1(baseEnv.DB);
    const fakeLedger = await db
      .select()
      .from(schema.pointLedger)
      .where(eq(schema.pointLedger.sourceType, "fake_report"));
    expect(fakeLedger).toHaveLength(0);

    // Non-near-miss fake report DOES deduct -20
    const fakePpeRes = await app.request(
      "/api/reports",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          clientId: "client-fake-ppe-01",
          zoneId: "zone-dermaga-b",
          category: "ppe_incomplete",
          incidentTime: "2026-12-07T08:20:00.000Z",
          description: "Laporan palsu untuk uji sanksi pelapor",
        }),
      },
      baseEnv,
    );
    expect(fakePpeRes.status).toBe(201);
    const fakePpeBody = (await fakePpeRes.json()) as { report: { id: string } };

    const validateFakeRes = await app.request(
      `/api/reports/${fakePpeBody.report.id}/validate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: hsseCookie },
        body: JSON.stringify({ decision: "fake" }),
      },
      baseEnv,
    );
    expect(validateFakeRes.status).toBe(200);

    const fakeLedgerAfter = await db
      .select()
      .from(schema.pointLedger)
      .where(eq(schema.pointLedger.sourceType, "fake_report"));
    expect(fakeLedgerAfter).toHaveLength(1);
    expect(fakeLedgerAfter[0]?.userId).toBe("user-budi");
    expect(fakeLedgerAfter[0]?.delta).toBe(-20);
  });

  it("Review Focus #4: merges same zone+category within 60m, omits photoRef in queue, fetches photo on demand, awards +15/+8 once, and returns 409 on double validate", async () => {
    const budiCookie = await loginAs("MH-27-05104");
    const jokoCookie = await loginAs("MH-27-04812");
    const hsseCookie = await loginAs("HSSE-01");

    // Unknown zone check
    const badZoneRes = await app.request(
      "/api/reports",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          clientId: "client-bad-zone",
          zoneId: "zone-tidak-ada",
          category: "tool_lane_walk",
          incidentTime: "2026-12-07T08:00:00.000Z",
          description: "Zona tidak dikenal",
        }),
      },
      baseEnv,
    );
    expect(badZoneRes.status).toBe(400);
    expect(((await badZoneRes.json()) as { error: string }).error).toBe("INVALID_ZONE");

    const photo1 = "data:image/jpeg;base64,evidencePhoto1";
    const r1Res = await app.request(
      "/api/reports",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          clientId: "client-merge-01",
          zoneId: "zone-blok-c3",
          category: "tool_lane_walk",
          incidentTime: "2026-12-07T08:00:00.000Z",
          description: "Pekerja berjalan di jalur alat berat Blok C3",
          reportedTargetUserId: "user-andi",
          photoDataUrl: photo1,
          isLateShift: false,
        }),
      },
      baseEnv,
    );
    expect(r1Res.status).toBe(201);
    const r1Body = (await r1Res.json()) as {
      report: { id: string; mergedGroupId: string };
    };

    // Second report 30 minutes later, same zone & category, late shift
    const r2Res = await app.request(
      "/api/reports",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: jokoCookie },
        body: JSON.stringify({
          clientId: "client-merge-02",
          zoneId: "zone-blok-c3",
          category: "tool_lane_walk",
          incidentTime: "2026-12-07T08:30:00.000Z",
          description: "Masih ada pekerja di jalur alat berat Blok C3",
          isLateShift: true,
        }),
      },
      baseEnv,
    );
    expect(r2Res.status).toBe(201);
    const r2Body = (await r2Res.json()) as {
      report: { id: string; mergedGroupId: string };
    };
    expect(r2Body.report.mergedGroupId).toBe(r1Body.report.mergedGroupId);

    // Third report > 60 minutes later -> separate group
    const r3Res = await app.request(
      "/api/reports",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: jokoCookie },
        body: JSON.stringify({
          clientId: "client-separate-03",
          zoneId: "zone-blok-c3",
          category: "tool_lane_walk",
          incidentTime: "2026-12-07T09:45:00.000Z",
          description: "Kejadian baru di luar jendela 60 menit",
        }),
      },
      baseEnv,
    );
    expect(r3Res.status).toBe(201);
    const r3Body = (await r3Res.json()) as {
      report: { id: string; mergedGroupId: string };
    };
    expect(r3Body.report.mergedGroupId).not.toBe(r1Body.report.mergedGroupId);

    // Worker cannot access HSSE queue
    const workerQueueRes = await app.request(
      "/api/reports/queue",
      { headers: { Cookie: budiCookie } },
      baseEnv,
    );
    expect(workerQueueRes.status).toBe(403);

    // HSSE queue returns grouped items without photoRef
    const queueRes = await app.request(
      "/api/reports/queue",
      { headers: { Cookie: hsseCookie } },
      baseEnv,
    );
    expect(queueRes.status).toBe(200);
    const queueBody = (await queueRes.json()) as {
      items: Array<{
        id: string;
        mergedGroupId: string;
        zoneName: string;
        targetName: string | null;
        hasPhoto: boolean;
        groupCount: number;
        photoRef?: unknown;
        reports: Array<{ id: string; photoRef?: unknown; hasPhoto: boolean }>;
      }>;
    };
    const mergedGroup = queueBody.items.find((g) => g.mergedGroupId === r1Body.report.mergedGroupId);
    expect(mergedGroup).toBeDefined();
    expect(mergedGroup?.groupCount).toBe(2);
    expect(mergedGroup?.zoneName).toBe("Blok C3");
    expect(mergedGroup?.targetName).toBe("Andi Wijaya");
    expect(mergedGroup?.hasPhoto).toBe(true);
    expect(mergedGroup).not.toHaveProperty("photoRef");
    for (const child of mergedGroup?.reports ?? []) {
      expect(child).not.toHaveProperty("photoRef");
    }

    // Fetch photo on demand
    const photoRes = await app.request(
      `/api/reports/${r1Body.report.id}/photo`,
      { headers: { Cookie: hsseCookie } },
      baseEnv,
    );
    expect(photoRes.status).toBe(200);
    const photoBody = (await photoRes.json()) as { id: string; photoRef: string | null };
    expect(photoBody.id).toBe(r1Body.report.id);
    expect(photoBody.photoRef).toBe(photo1);

    // Validate merged group -> awards +15 to Budi and +8 to Joko once
    const valRes = await app.request(
      `/api/reports/${r1Body.report.id}/validate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: hsseCookie },
        body: JSON.stringify({
          decision: "valid",
          sanctionSeverity: "light",
          safeWayTip: "Gunakan jalur hijau khusus pejalan kaki di sisi timur Blok C3.",
        }),
      },
      baseEnv,
    );
    expect(valRes.status).toBe(200);

    const db = createD1(baseEnv.DB);
    const reportRows = await db
      .select()
      .from(schema.reports)
      .where(eq(schema.reports.mergedGroupId, r1Body.report.mergedGroupId));
    expect(reportRows).toHaveLength(2);
    for (const row of reportRows) {
      expect(row.status).toBe("valid");
      expect(row.sanctionSeverity).toBe("light");
      expect(row.safeWayTip).toBe("Gunakan jalur hijau khusus pejalan kaki di sisi timur Blok C3.");
      expect(row.validatedBy).toBe("user-hsse-01");
      expect(row.validatedAt).toBeTruthy();
    }

    const ledgerRows = await db
      .select()
      .from(schema.pointLedger)
      .where(eq(schema.pointLedger.sourceType, "report"));
    expect(ledgerRows).toHaveLength(2);
    const budiPoint = ledgerRows.find((l) => l.userId === "user-budi");
    const jokoPoint = ledgerRows.find((l) => l.userId === "user-joko");
    expect(budiPoint?.delta).toBe(15);
    expect(jokoPoint?.delta).toBe(8);

    // Second validate call on the group returns 409 ALREADY_VALIDATED
    const val2Res = await app.request(
      `/api/reports/${r2Body.report.id}/validate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: hsseCookie },
        body: JSON.stringify({ decision: "valid" }),
      },
      baseEnv,
    );
    expect(val2Res.status).toBe(409);
    expect(((await val2Res.json()) as { error: string }).error).toBe("ALREADY_VALIDATED");

    const ledgerRowsAfter = await db
      .select()
      .from(schema.pointLedger)
      .where(eq(schema.pointLedger.sourceType, "report"));
    expect(ledgerRowsAfter).toHaveLength(2);
  });

  it("POST /api/reports rejects non-image photoDataUrl with 400 INVALID_PHOTO_FORMAT and rejects cross-user clientId reuse with 409 CLIENT_ID_CONFLICT", async () => {
    const budiCookie = await loginAs("MH-27-05104");
    const jokoCookie = await loginAs("MH-27-04812");

    const badPhotoRes = await app.request(
      "/api/reports",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          clientId: "client-bad-photo-01",
          zoneId: "zone-dermaga-a",
          category: "ppe_incomplete",
          incidentTime: "2026-12-07T08:00:00.000Z",
          description: "Foto URL eksternal tidak valid",
          photoDataUrl: "https://evil.example/pixel.png",
        }),
      },
      baseEnv,
    );
    expect(badPhotoRes.status).toBe(400);
    const badPhotoBody = (await badPhotoRes.json()) as { error: string; message?: string };
    expect(badPhotoBody.error).toBe("INVALID_PHOTO_FORMAT");
    expect(badPhotoBody.message).toBeTruthy();

    const createRes = await app.request(
      "/api/reports",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          clientId: "client-shared-collision-01",
          zoneId: "zone-dermaga-a",
          category: "ppe_incomplete",
          incidentTime: "2026-12-07T08:10:00.000Z",
          description: "Laporan milik Budi",
        }),
      },
      baseEnv,
    );
    expect(createRes.status).toBe(201);

    const conflictRes = await app.request(
      "/api/reports",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: jokoCookie },
        body: JSON.stringify({
          clientId: "client-shared-collision-01",
          zoneId: "zone-dermaga-a",
          category: "ppe_incomplete",
          incidentTime: "2026-12-07T08:11:00.000Z",
          description: "Joko mencoba memakai ulang clientId milik Budi",
        }),
      },
      baseEnv,
    );
    expect(conflictRes.status).toBe(409);
    const conflictBody = (await conflictRes.json()) as { error: string; message?: string };
    expect(conflictBody.error).toBe("CLIENT_ID_CONFLICT");
    expect(conflictBody.message).toBeTruthy();

    // Anonymous near_miss retry still deduplicates with 200
    const anonPayload = {
      clientId: "client-anon-retry-01",
      zoneId: "zone-lapangan-c",
      category: "near_miss",
      incidentTime: "2026-12-07T08:15:00.000Z",
      description: "Near miss anonim",
      isAnonymous: true,
    };
    const anonCreateRes = await app.request(
      "/api/reports",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify(anonPayload),
      },
      baseEnv,
    );
    expect(anonCreateRes.status).toBe(201);

    const anonRetryRes = await app.request(
      "/api/reports",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: jokoCookie },
        body: JSON.stringify(anonPayload),
      },
      baseEnv,
    );
    expect(anonRetryRes.status).toBe(200);
    const anonRetryBody = (await anonRetryRes.json()) as { deduplicated: boolean };
    expect(anonRetryBody.deduplicated).toBe(true);
  });

  it("lists report targets without the reporter and accepts a MyHSSE ID as the violator", async () => {
    const budiCookie = await loginAs("MH-27-05104");

    const targetsRes = await app.request("/api/reports/targets", { headers: { Cookie: budiCookie } }, baseEnv);
    expect(targetsRes.status).toBe(200);
    const { targets } = (await targetsRes.json()) as {
      targets: Array<{ id: string; myhsseId: string; name: string; companyName: string | null }>;
    };
    expect(targets.map((target) => target.id).sort()).toEqual(["user-andi", "user-joko"]);
    expect(targets).toContainEqual(expect.objectContaining({
      id: "user-andi", myhsseId: "MH-27-06219", companyName: "Angkutan B",
    }));

    const createRes = await app.request(
      "/api/reports",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          clientId: "client-myhsse-target",
          zoneId: "zone-blok-c3",
          category: "phone_headset",
          incidentTime: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
          description: "Memakai headset di jalur RTG",
          reportedTargetUserId: "mh-27-06219",
        }),
      },
      baseEnv,
    );
    expect(createRes.status).toBe(201);
    const { report } = (await createRes.json()) as { report: { reportedTargetUserId: string } };
    expect(report.reportedTargetUserId).toBe("user-andi");
  });

  it("showcase seed gives blocked Andi an active sanction with its report", async () => {
    await seedShowcaseData(createD1(baseEnv.DB));
    const andiCookie = await loginAs("MH-27-06219");

    const res = await app.request("/api/sanctions/my", { headers: { Cookie: andiCookie } }, baseEnv);
    expect(res.status).toBe(200);
    const { sanctions } = (await res.json()) as {
      sanctions: Array<{ status: string; level: string; report: { category: string }; appeal: unknown }>;
    };
    expect(sanctions).toHaveLength(1);
    expect(sanctions[0]).toMatchObject({
      status: "active", level: "3_temp_block", report: { category: "phone_headset" }, appeal: null,
    });
  });
});

describe("Slice 2 Task 4: F5 Stop Work Authority API (/api/stop-work)", () => {
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
  let baseEnv: Env;

  beforeAll(async () => {
    proxy = await getPlatformProxy<Env>({
      persist: false,
    });

    await applyTestMigrations(proxy.env.DB);

    baseEnv = {
      ...proxy.env,
      SESSION_SECRET: TEST_SECRET,
      ENABLE_DEMO_SIM: "true",
    };
  }, 30000);

  beforeEach(async () => {
    const db = createD1(baseEnv.DB);
    await seedDemoDatabase(db);
  });

  afterAll(async () => {
    await proxy?.dispose();
  });

  async function loginAs(myhsseId: string): Promise<string> {
    const res = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ myhsseId, pin: DEMO_DEFAULT_PIN }),
      },
      baseEnv,
    );
    expect(res.status).toBe(200);
    return extractSessionCookieHeader(res.headers.get("set-cookie"));
  }

  it("POST /api/stop-work validates zoneId & hazardType and is idempotent on clientId", async () => {
    const budiCookie = await loginAs("MH-27-05104");

    const badZoneRes = await app.request(
      "/api/stop-work",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          clientId: "sw-bad-zone-01",
          zoneId: "zone-tidak-ada",
          hazardType: "blind_spot",
        }),
      },
      baseEnv,
    );
    expect(badZoneRes.status).toBe(400);
    expect(((await badZoneRes.json()) as { error: string }).error).toBe("INVALID_ZONE");

    const badHazardRes = await app.request(
      "/api/stop-work",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          clientId: "sw-bad-hazard-01",
          zoneId: "zone-dermaga-a",
          hazardType: "unknown_hazard",
        }),
      },
      baseEnv,
    );
    expect(badHazardRes.status).toBe(400);
    expect(((await badHazardRes.json()) as { error: string }).error).toBe("INVALID_INPUT");

    const payload = {
      clientId: "sw-client-dedup-01",
      zoneId: "zone-dermaga-a",
      hazardType: "unstable_load",
      gpsDetected: false,
    };

    const createRes = await app.request(
      "/api/stop-work",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify(payload),
      },
      baseEnv,
    );
    expect(createRes.status).toBe(201);
    const createBody = (await createRes.json()) as {
      event: {
        id: string;
        clientId: string;
        reporterId: string;
        zoneId: string;
        hazardType: string;
        gpsDetected: boolean;
        status: string;
        createdAt: string | null;
      };
      deduplicated: boolean;
    };
    expect(createBody.deduplicated).toBe(false);
    expect(createBody.event.clientId).toBe(payload.clientId);
    expect(createBody.event.reporterId).toBe("user-budi");
    expect(createBody.event.zoneId).toBe("zone-dermaga-a");
    expect(createBody.event.hazardType).toBe("unstable_load");
    expect(createBody.event.gpsDetected).toBe(false);
    expect(createBody.event.status).toBe("active");
    expect(createBody.event.createdAt).toBeTruthy();

    const retryRes = await app.request(
      "/api/stop-work",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify(payload),
      },
      baseEnv,
    );
    expect(retryRes.status).toBe(200);
    const retryBody = (await retryRes.json()) as {
      event: { id: string; clientId: string };
      deduplicated: boolean;
    };
    expect(retryBody.deduplicated).toBe(true);
    expect(retryBody.event.id).toBe(createBody.event.id);

    const db = createD1(baseEnv.DB);
    const rows = await db
      .select()
      .from(schema.stopWorkEvents)
      .where(eq(schema.stopWorkEvents.clientId, payload.clientId));
    expect(rows).toHaveLength(1);
  });

  it("enforces sequential clear -> validate (+25) with HSSE RBAC, 409 invalid transitions, and newest-first active queue", async () => {
    const budiCookie = await loginAs("MH-27-05104");
    const jokoCookie = await loginAs("MH-27-04812");
    const hsseCookie = await loginAs("HSSE-01");

    const sw1Res = await app.request(
      "/api/stop-work",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          clientId: "sw-seq-01",
          zoneId: "zone-dermaga-a",
          hazardType: "blind_spot",
        }),
      },
      baseEnv,
    );
    expect(sw1Res.status).toBe(201);
    const sw1 = ((await sw1Res.json()) as { event: { id: string } }).event;

    const sw2Res = await app.request(
      "/api/stop-work",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: jokoCookie },
        body: JSON.stringify({
          clientId: "sw-seq-02",
          zoneId: "zone-lapangan-c",
          hazardType: "severe_weather",
        }),
      },
      baseEnv,
    );
    expect(sw2Res.status).toBe(201);
    const sw2 = ((await sw2Res.json()) as { event: { id: string } }).event;

    // GET /api/stop-work/active returns active events newest first with zoneName & reporterName
    const activeRes1 = await app.request(
      "/api/stop-work/active",
      { headers: { Cookie: hsseCookie } },
      baseEnv,
    );
    expect(activeRes1.status).toBe(200);
    const activeBody1 = (await activeRes1.json()) as {
      events: Array<{
        id: string;
        status: string;
        zoneName: string;
        reporterName: string;
      }>;
    };
    expect(activeBody1.events).toHaveLength(2);
    expect(activeBody1.events[0]?.id).toBe(sw2.id);
    expect(activeBody1.events[0]?.zoneName).toBe("Lapangan C");
    expect(activeBody1.events[0]?.reporterName).toBe("Joko S.");
    expect(activeBody1.events[1]?.id).toBe(sw1.id);
    expect(activeBody1.events[1]?.zoneName).toBe("Dermaga A");
    expect(activeBody1.events[1]?.reporterName).toBe("Budi Santoso");

    // Non-HSSE cannot clear or validate
    const workerClearRes = await app.request(
      `/api/stop-work/${sw1.id}/clear`,
      { method: "POST", headers: { Cookie: budiCookie } },
      baseEnv,
    );
    expect(workerClearRes.status).toBe(403);

    const workerValRes = await app.request(
      `/api/stop-work/${sw1.id}/validate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({ validated: true }),
      },
      baseEnv,
    );
    expect(workerValRes.status).toBe(403);

    // Cannot validate before clearing (409 INVALID_STATE)
    const prematureValRes = await app.request(
      `/api/stop-work/${sw1.id}/validate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: hsseCookie },
        body: JSON.stringify({ validated: true }),
      },
      baseEnv,
    );
    expect(prematureValRes.status).toBe(409);
    expect(((await prematureValRes.json()) as { error: string }).error).toBe("INVALID_STATE");

    // Clear sw1: active -> cleared
    const clearRes = await app.request(
      `/api/stop-work/${sw1.id}/clear`,
      { method: "POST", headers: { Cookie: hsseCookie } },
      baseEnv,
    );
    expect(clearRes.status).toBe(200);
    const clearBody = (await clearRes.json()) as {
      event: { status: string; clearedBy: string | null; clearedAt: string | null };
    };
    expect(clearBody.event.status).toBe("cleared");
    expect(clearBody.event.clearedBy).toBe("user-hsse-01");
    expect(clearBody.event.clearedAt).toBeTruthy();

    // Double clear returns 409 INVALID_STATE
    const doubleClearRes = await app.request(
      `/api/stop-work/${sw1.id}/clear`,
      { method: "POST", headers: { Cookie: hsseCookie } },
      baseEnv,
    );
    expect(doubleClearRes.status).toBe(409);
    expect(((await doubleClearRes.json()) as { error: string }).error).toBe("INVALID_STATE");

    // Cleared event still appears in /api/stop-work/active while awaiting validation
    const activeRes2 = await app.request(
      "/api/stop-work/active",
      { headers: { Cookie: hsseCookie } },
      baseEnv,
    );
    expect(activeRes2.status).toBe(200);
    const activeBody2 = (await activeRes2.json()) as {
      events: Array<{ id: string; status: string }>;
    };
    expect(activeBody2.events.map((e) => e.id)).toEqual([sw2.id, sw1.id]);
    expect(activeBody2.events.find((e) => e.id === sw1.id)?.status).toBe("cleared");

    // Validate sw1 as true -> cleared -> validated +25 points in point_ledger
    const validateRes = await app.request(
      `/api/stop-work/${sw1.id}/validate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: hsseCookie },
        body: JSON.stringify({ validated: true }),
      },
      baseEnv,
    );
    expect(validateRes.status).toBe(200);
    const validateBody = (await validateRes.json()) as {
      event: { status: string; validatedBy: string | null; validatedAt: string | null };
      pointsAwarded: number;
    };
    expect(validateBody.event.status).toBe("validated");
    expect(validateBody.event.validatedBy).toBe("user-hsse-01");
    expect(validateBody.event.validatedAt).toBeTruthy();
    expect(validateBody.pointsAwarded).toBe(25);

    const db = createD1(baseEnv.DB);
    const ledger = await db
      .select()
      .from(schema.pointLedger)
      .where(
        and(
          eq(schema.pointLedger.userId, "user-budi"),
          eq(schema.pointLedger.sourceType, "stop_work"),
          eq(schema.pointLedger.sourceId, sw1.id),
        ),
      );
    expect(ledger).toHaveLength(1);
    expect(ledger[0]?.delta).toBe(25);

    // Double validate returns 409 INVALID_STATE and does not duplicate points
    const doubleValRes = await app.request(
      `/api/stop-work/${sw1.id}/validate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: hsseCookie },
        body: JSON.stringify({ validated: true }),
      },
      baseEnv,
    );
    expect(doubleValRes.status).toBe(409);
    expect(((await doubleValRes.json()) as { error: string }).error).toBe("INVALID_STATE");

    const ledgerAfter = await db
      .select()
      .from(schema.pointLedger)
      .where(eq(schema.pointLedger.sourceType, "stop_work"));
    expect(ledgerAfter).toHaveLength(1);

    // Validated event is removed from /api/stop-work/active
    const activeRes3 = await app.request(
      "/api/stop-work/active",
      { headers: { Cookie: hsseCookie } },
      baseEnv,
    );
    expect(activeRes3.status).toBe(200);
    const activeBody3 = (await activeRes3.json()) as { events: Array<{ id: string }> };
    expect(activeBody3.events.map((e) => e.id)).toEqual([sw2.id]);
  });

  it("protected validation (validated: false) transitions cleared -> unvalidated with 0 points and NEVER sanctions the reporter", async () => {
    const jokoCookie = await loginAs("MH-27-04812");
    const hsseCookie = await loginAs("HSSE-01");

    const createRes = await app.request(
      "/api/stop-work",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: jokoCookie },
        body: JSON.stringify({
          clientId: "sw-unvalidated-01",
          zoneId: "zone-blok-c2",
          hazardType: "other_life_threat",
        }),
      },
      baseEnv,
    );
    expect(createRes.status).toBe(201);
    const { event } = (await createRes.json()) as { event: { id: string } };

    const clearRes = await app.request(
      `/api/stop-work/${event.id}/clear`,
      { method: "POST", headers: { Cookie: hsseCookie } },
      baseEnv,
    );
    expect(clearRes.status).toBe(200);

    const valRes = await app.request(
      `/api/stop-work/${event.id}/validate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: hsseCookie },
        body: JSON.stringify({ validated: false }),
      },
      baseEnv,
    );
    expect(valRes.status).toBe(200);
    const valBody = (await valRes.json()) as {
      event: { status: string; validatedBy: string | null; validatedAt: string | null };
      pointsAwarded: number;
    };
    expect(valBody.event.status).toBe("unvalidated");
    expect(valBody.event.validatedBy).toBe("user-hsse-01");
    expect(valBody.event.validatedAt).toBeTruthy();
    expect(valBody.pointsAwarded).toBe(0);

    const db = createD1(baseEnv.DB);
    const ledger = await db
      .select()
      .from(schema.pointLedger)
      .where(eq(schema.pointLedger.userId, "user-joko"));
    expect(ledger).toHaveLength(0);

    const sanctions = await db
      .select()
      .from(schema.sanctions)
      .where(eq(schema.sanctions.userId, "user-joko"));
    expect(sanctions).toHaveLength(0);

    // Unvalidated event is excluded from /api/stop-work/active
    const activeRes = await app.request(
      "/api/stop-work/active",
      { headers: { Cookie: hsseCookie } },
      baseEnv,
    );
    expect(activeRes.status).toBe(200);
    const activeBody = (await activeRes.json()) as { events: Array<{ id: string }> };
    expect(activeBody.events).toHaveLength(0);
  });

  it("POST /api/stop-work returns 409 CLIENT_ID_CONFLICT when another user reuses an existing clientId", async () => {
    const budiCookie = await loginAs("MH-27-05104");
    const jokoCookie = await loginAs("MH-27-04812");

    const createRes = await app.request(
      "/api/stop-work",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          clientId: "sw-cross-user-conflict-01",
          zoneId: "zone-dermaga-a",
          hazardType: "blind_spot",
        }),
      },
      baseEnv,
    );
    expect(createRes.status).toBe(201);

    const conflictRes = await app.request(
      "/api/stop-work",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: jokoCookie },
        body: JSON.stringify({
          clientId: "sw-cross-user-conflict-01",
          zoneId: "zone-dermaga-a",
          hazardType: "blind_spot",
        }),
      },
      baseEnv,
    );
    expect(conflictRes.status).toBe(409);
    const conflictBody = (await conflictRes.json()) as { error: string; message?: string };
    expect(conflictBody.error).toBe("CLIENT_ID_CONFLICT");
    expect(conflictBody.message).toBeTruthy();
  });
});
