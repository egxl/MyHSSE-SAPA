import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import initSql from "../../drizzle/0000_init.sql?raw";
import { createD1, schema } from "../db";
import { DEMO_DEFAULT_PIN, seedDemoDatabase } from "../db/seed";
import app, { type Env } from "../index";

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

    for (const statement of initSql.split("--> statement-breakpoint")) {
      const trimmed = statement.trim();
      if (trimmed) {
        await proxy.env.DB.prepare(trimmed).run();
      }
    }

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
          quizAnswers: [1, 1, 0],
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
});
