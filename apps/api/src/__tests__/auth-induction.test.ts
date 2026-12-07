import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import { createD1, schema } from "../db";
import { DEMO_DEFAULT_PIN, seedDemoDatabase } from "../db/seed";
import app, { getSessionSecret, type Env } from "../index";
import { signSessionCookie, verifySessionCookie } from "../lib/session";
import { requireAuth } from "../middleware/auth";
import { authRoutes } from "../routes/auth";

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

describe("Task 3: Auth, Signed Cookie Sessions, RBAC & Demo Switcher", () => {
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

  it("signs and verifies HMAC-SHA256 session tokens with Web Crypto", async () => {
    const token = await signSessionCookie(
      { userId: "user-joko", role: "worker" },
      TEST_SECRET,
    );
    expect(token).toContain(".");

    const verified = await verifySessionCookie(token, TEST_SECRET);
    expect(verified).toEqual({ userId: "user-joko", role: "worker" });

    const wrongSecret = await verifySessionCookie(token, "wrong-secret");
    expect(wrongSecret).toBeNull();

    const [payloadPart, sigPart] = token.split(".");
    const tampered = `${payloadPart}x.${sigPart}`;
    expect(await verifySessionCookie(tampered, TEST_SECRET)).toBeNull();
  });

  it("POST /api/auth/login with MH-27-04812 and valid PIN sets HttpOnly cookie and omits pinHash", async () => {
    expect(authRoutes).toBeDefined();

    const res = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          myhsseId: "MH-27-04812",
          pin: DEMO_DEFAULT_PIN,
        }),
      },
      baseEnv,
    );

    expect(res.status).toBe(200);
    const setCookie = res.headers.get("set-cookie");
    expect(setCookie).toBeTruthy();
    expect(setCookie).toContain("sapa_session=");
    expect(setCookie?.toLowerCase()).toContain("httponly");

    const body = (await res.json()) as { user: Record<string, unknown> };
    expect(body.user.id).toBe("user-joko");
    expect(body.user.myhsseId).toBe("MH-27-04812");
    expect(body.user.role).toBe("worker");
    expect(body.user).not.toHaveProperty("pinHash");
  });

  it("POST /api/auth/login rejects invalid PIN with 401", async () => {
    const res = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          myhsseId: "MH-27-04812",
          pin: "000000",
        }),
      },
      baseEnv,
    );

    expect(res.status).toBe(401);
  });

  it("POST /api/auth/demo-switch returns 403 when ENABLE_DEMO_SIM !== 'true' and 200 with switched cookie when 'true'", async () => {
    const disabledEnv: Env = { ...baseEnv, ENABLE_DEMO_SIM: "false" };
    const blockedRes = await app.request(
      "/api/auth/demo-switch",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ myhsseId: "HSSE-01" }),
      },
      disabledEnv,
    );
    expect(blockedRes.status).toBe(403);

    const switchedRes = await app.request(
      "/api/auth/demo-switch",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ myhsseId: "HSSE-01" }),
      },
      baseEnv,
    );
    expect(switchedRes.status).toBe(200);
    const cookieHeader = extractSessionCookieHeader(switchedRes.headers.get("set-cookie"));
    const body = (await switchedRes.json()) as { user: Record<string, unknown> };
    expect(body.user.id).toBe("user-hsse-01");
    expect(body.user.role).toBe("hsse");
    expect(body.user).not.toHaveProperty("pinHash");

    const meRes = await app.request(
      "/api/auth/me",
      {
        headers: { Cookie: cookieHeader },
      },
      baseEnv,
    );
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as { user: Record<string, unknown> };
    expect(meBody.user.id).toBe("user-hsse-01");
    expect(meBody.user.role).toBe("hsse");
  });

  it("GET /api/auth/me returns 401 without cookie and 200 with valid cookie; requireAuth(['hsse']) returns 403 for worker", async () => {
    const unauthRes = await app.request("/api/auth/me", {}, baseEnv);
    expect(unauthRes.status).toBe(401);

    const loginRes = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          myhsseId: "MH-27-04812",
          pin: DEMO_DEFAULT_PIN,
        }),
      },
      baseEnv,
    );
    const workerCookie = extractSessionCookieHeader(loginRes.headers.get("set-cookie"));

    const meRes = await app.request(
      "/api/auth/me",
      {
        headers: { Cookie: workerCookie },
      },
      baseEnv,
    );
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as { user: Record<string, unknown> };
    expect(meBody.user.myhsseId).toBe("MH-27-04812");
    expect(meBody.user).not.toHaveProperty("pinHash");

    const rbacApp = new Hono<{ Bindings: Env }>();
    rbacApp.get("/hsse-only", requireAuth(["hsse"]), (c) => {
      const user = c.get("user");
      return c.json({ ok: true, userId: user.id });
    });

    const forbiddenRes = await rbacApp.request(
      "/hsse-only",
      {
        headers: { Cookie: workerCookie },
      },
      baseEnv,
    );
    expect(forbiddenRes.status).toBe(403);

    const hsseLogin = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          myhsseId: "HSSE-01",
          pin: DEMO_DEFAULT_PIN,
        }),
      },
      baseEnv,
    );
    const hsseCookie = extractSessionCookieHeader(hsseLogin.headers.get("set-cookie"));

    const allowedRes = await rbacApp.request(
      "/hsse-only",
      {
        headers: { Cookie: hsseCookie },
      },
      baseEnv,
    );
    expect(allowedRes.status).toBe(200);
    const allowedBody = (await allowedRes.json()) as { ok: boolean; userId: string };
    expect(allowedBody).toEqual({ ok: true, userId: "user-hsse-01" });
  });

  it("POST /api/auth/logout clears sapa_session cookie", async () => {
    const res = await app.request(
      "/api/auth/logout",
      {
        method: "POST",
      },
      baseEnv,
    );
    expect(res.status).toBe(200);
    const setCookie = res.headers.get("set-cookie");
    expect(setCookie).toBeTruthy();
    expect(setCookie).toContain("sapa_session=");
    expect(setCookie).toContain("Max-Age=0");
  });
});

describe("Task 4: F1, F2a, F2b Induction & Gate APD Review Queue", () => {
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

  it("F1: 2nd face verification failure sets escalatedToGate: true", async () => {
    const jokoCookie = await loginAs("MH-27-04812");

    const lookupRes = await app.request(
      "/api/induction/f1/lookup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: jokoCookie },
        body: JSON.stringify({ myhsseId: "MH-27-04812" }),
      },
      baseEnv,
    );
    expect(lookupRes.status).toBe(200);
    const lookupBody = (await lookupRes.json()) as {
      user: { myhsseId: string };
      company: { name: string } | null;
    };
    expect(lookupBody.user.myhsseId).toBe("MH-27-04812");
    expect(lookupBody.company?.name).toBe("Koperasi TKBM 1");

    const fail1Res = await app.request(
      "/api/induction/f1/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: jokoCookie },
        body: JSON.stringify({ uuPdpConsent: true, livenessPassed: false }),
      },
      baseEnv,
    );
    expect(fail1Res.status).toBe(200);
    const fail1Body = (await fail1Res.json()) as {
      verified: boolean;
      escalatedToGate: boolean;
      faceFailCount: number;
    };
    expect(fail1Body.verified).toBe(false);
    expect(fail1Body.faceFailCount).toBe(1);
    expect(fail1Body.escalatedToGate).toBe(false);

    const fail2Res = await app.request(
      "/api/induction/f1/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: jokoCookie },
        body: JSON.stringify({ uuPdpConsent: true, livenessPassed: false }),
      },
      baseEnv,
    );
    expect(fail2Res.status).toBe(200);
    const fail2Body = (await fail2Res.json()) as {
      verified: boolean;
      escalatedToGate: boolean;
      faceFailCount: number;
    };
    expect(fail2Body.verified).toBe(false);
    expect(fail2Body.faceFailCount).toBe(2);
    expect(fail2Body.escalatedToGate).toBe(true);
  });

  it("F2a: returns 403 ACCESS_BLOCKED when user accessStatus === 'blocked'", async () => {
    const andiCookie = await loginAs("MH-27-06219");

    const res = await app.request(
      "/api/induction/ppe-check",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: andiCookie },
        body: JSON.stringify({
          selfieDataUrl: "data:image/jpeg;base64,selfie",
          bootsDataUrl: "data:image/jpeg;base64,boots",
          checklist: { helmet: true, vest: true, boots: true },
          declarationAccepted: true,
        }),
      },
      baseEnv,
    );

    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("ACCESS_BLOCKED");
  });

  it("F2a: short-circuits when induction is already active and expiresAt > now without duplicating +10 points", async () => {
    const budiCookie = await loginAs("MH-27-05104");

    const firstPpeRes = await app.request(
      "/api/induction/ppe-check",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          selfieDataUrl: "data:image/jpeg;base64,selfie",
          bootsDataUrl: "data:image/jpeg;base64,boots",
          checklist: { helmet: true, vest: true, boots: true },
          declarationAccepted: true,
          simScores: { face: 0.9, helmet: 0.9, vest: 0.9, boots: 0.9 },
        }),
      },
      baseEnv,
    );
    expect(firstPpeRes.status).toBe(200);
    const firstPpeBody = (await firstPpeRes.json()) as {
      aiOutcome: string;
      sessionId: string;
    };
    expect(firstPpeBody.aiOutcome).toBe("passed");
    expect(firstPpeBody.sessionId).toBeTruthy();

    const completeRes = await app.request(
      "/api/induction/f2b/complete",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          sessionId: firstPpeBody.sessionId,
          weatherBriefingAck: true,
          videoCompleted: true,
          quizAnswers: [1, 1, 1],
        }),
      },
      baseEnv,
    );
    expect(completeRes.status).toBe(200);

    const secondPpeRes = await app.request(
      "/api/induction/ppe-check",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          selfieDataUrl: "data:image/jpeg;base64,selfie2",
          bootsDataUrl: "data:image/jpeg;base64,boots2",
          checklist: { helmet: true, vest: true, boots: true },
          declarationAccepted: true,
        }),
      },
      baseEnv,
    );
    expect(secondPpeRes.status).toBe(200);
    const secondPpeBody = (await secondPpeRes.json()) as {
      shortCircuited: boolean;
      active: boolean;
    };
    expect(secondPpeBody.shortCircuited).toBe(true);
    expect(secondPpeBody.active).toBe(true);

    const db = createD1(baseEnv.DB);
    const ledgerRows = await db
      .select()
      .from(schema.pointLedger)
      .where(eq(schema.pointLedger.userId, "user-budi"));
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]?.delta).toBe(10);
  });

  it("F2b + Gate queue: awards +10 once, gate-queue omits selfiePhotoRef, and second decide returns 409", async () => {
    const budiCookie = await loginAs("MH-27-05104");
    const gateCookie = await loginAs("GATE-01");

    const statusRes = await app.request(
      "/api/induction/status",
      {
        headers: { Cookie: budiCookie },
      },
      baseEnv,
    );
    expect(statusRes.status).toBe(200);
    const statusBody = (await statusRes.json()) as {
      weather: { snapshot: unknown; notes: unknown[] };
      activeModules: unknown[];
    };
    expect(statusBody.weather.snapshot).toBeTruthy();
    expect(statusBody.weather.notes.length).toBeGreaterThan(0);
    expect(statusBody.activeModules.length).toBeGreaterThan(0);

    const reviewPpeRes = await app.request(
      "/api/induction/ppe-check",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          selfieDataUrl: "data:image/jpeg;base64,selfie-ragu",
          bootsDataUrl: "data:image/jpeg;base64,boots-ragu",
          checklist: { helmet: true, vest: true, boots: true },
          declarationAccepted: true,
          simScores: { face: 0.85, helmet: 0.6, vest: 0.85, boots: 0.85 },
        }),
      },
      baseEnv,
    );
    expect(reviewPpeRes.status).toBe(200);
    const reviewPpeBody = (await reviewPpeRes.json()) as {
      aiOutcome: string;
      ppeCheckId: string;
      sessionId: string;
    };
    expect(reviewPpeBody.aiOutcome).toBe("review");

    const queueRes = await app.request(
      "/api/induction/gate-queue",
      {
        headers: { Cookie: gateCookie },
      },
      baseEnv,
    );
    expect(queueRes.status).toBe(200);
    const queueBody = (await queueRes.json()) as {
      items: Array<Record<string, unknown>>;
    };
    expect(queueBody.items).toHaveLength(1);
    const item = queueBody.items[0]!;
    expect(item.id).toBe(reviewPpeBody.ppeCheckId);
    expect(item.hasPhotos).toBe(true);
    expect(item).not.toHaveProperty("selfiePhotoRef");
    expect(item).not.toHaveProperty("bootsPhotoRef");

    const photosRes = await app.request(
      `/api/induction/gate-queue/${reviewPpeBody.ppeCheckId}/photos`,
      {
        headers: { Cookie: gateCookie },
      },
      baseEnv,
    );
    expect(photosRes.status).toBe(200);
    const photosBody = (await photosRes.json()) as {
      selfiePhotoRef: string;
      bootsPhotoRef: string;
    };
    expect(photosBody.selfiePhotoRef).toBe("data:image/jpeg;base64,selfie-ragu");
    expect(photosBody.bootsPhotoRef).toBe("data:image/jpeg;base64,boots-ragu");

    const decide1Res = await app.request(
      `/api/induction/gate-queue/${reviewPpeBody.ppeCheckId}/decide`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: gateCookie },
        body: JSON.stringify({ decision: "approved" }),
      },
      baseEnv,
    );
    expect(decide1Res.status).toBe(200);

    const decide2Res = await app.request(
      `/api/induction/gate-queue/${reviewPpeBody.ppeCheckId}/decide`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: gateCookie },
        body: JSON.stringify({ decision: "retake" }),
      },
      baseEnv,
    );
    expect(decide2Res.status).toBe(409);

    const complete1Res = await app.request(
      "/api/induction/f2b/complete",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          sessionId: reviewPpeBody.sessionId,
          weatherBriefingAck: true,
          videoCompleted: true,
          quizAnswers: [1, 1, 1],
        }),
      },
      baseEnv,
    );
    expect(complete1Res.status).toBe(200);
    const complete1Body = (await complete1Res.json()) as { pointsAwarded: number };
    expect(complete1Body.pointsAwarded).toBe(10);

    const complete2Res = await app.request(
      "/api/induction/f2b/complete",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          sessionId: reviewPpeBody.sessionId,
          weatherBriefingAck: true,
          videoCompleted: true,
          quizAnswers: [1, 1, 1],
        }),
      },
      baseEnv,
    );
    expect(complete2Res.status).toBe(200);
    const complete2Body = (await complete2Res.json()) as {
      alreadyCompleted: boolean;
      pointsAwarded: number;
    };
    expect(complete2Body.alreadyCompleted).toBe(true);
    expect(complete2Body.pointsAwarded).toBe(0);

    const db = createD1(baseEnv.DB);
    const ledgerRows = await db
      .select()
      .from(schema.pointLedger)
      .where(eq(schema.pointLedger.userId, "user-budi"));
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]?.delta).toBe(10);
  });

  it("F2a: rejects unknown zoneId with 400 INVALID_ZONE", async () => {
    const budiCookie = await loginAs("MH-27-05104");

    const res = await app.request(
      "/api/induction/ppe-check",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          selfieDataUrl: "data:image/jpeg;base64,selfie",
          bootsDataUrl: "data:image/jpeg;base64,boots",
          checklist: { helmet: true, vest: true, boots: true },
          declarationAccepted: true,
          zoneId: "zone-does-not-exist",
        }),
      },
      baseEnv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("INVALID_ZONE");
  });

  it("Concurrent gate-queue decide returns one 200 and one 409; concurrent f2b/complete awards +10 once", async () => {
    const budiCookie = await loginAs("MH-27-05104");
    const gateCookie = await loginAs("GATE-01");

    const ppeRes = await app.request(
      "/api/induction/ppe-check",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          selfieDataUrl: "data:image/jpeg;base64,selfie",
          bootsDataUrl: "data:image/jpeg;base64,boots",
          checklist: { helmet: true, vest: true, boots: true },
          declarationAccepted: true,
          zoneId: "zone-dermaga-a",
          simScores: { face: 0.85, helmet: 0.6, vest: 0.85, boots: 0.85 },
        }),
      },
      baseEnv,
    );
    expect(ppeRes.status).toBe(200);
    const ppeBody = (await ppeRes.json()) as { ppeCheckId: string; sessionId: string };

    const [d1, d2] = await Promise.all([
      app.request(
        `/api/induction/gate-queue/${ppeBody.ppeCheckId}/decide`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: gateCookie },
          body: JSON.stringify({ decision: "approved" }),
        },
        baseEnv,
      ),
      app.request(
        `/api/induction/gate-queue/${ppeBody.ppeCheckId}/decide`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: gateCookie },
          body: JSON.stringify({ decision: "approved" }),
        },
        baseEnv,
      ),
    ]);
    expect([d1.status, d2.status].sort()).toEqual([200, 409]);

    const [c1, c2] = await Promise.all([
      app.request(
        "/api/induction/f2b/complete",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: budiCookie },
          body: JSON.stringify({
            sessionId: ppeBody.sessionId,
            weatherBriefingAck: true,
            videoCompleted: true,
            quizAnswers: [1, 1, 1],
          }),
        },
        baseEnv,
      ),
      app.request(
        "/api/induction/f2b/complete",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: budiCookie },
          body: JSON.stringify({
            sessionId: ppeBody.sessionId,
            weatherBriefingAck: true,
            videoCompleted: true,
            quizAnswers: [1, 1, 1],
          }),
        },
        baseEnv,
      ),
    ]);
    expect(c1.status).toBe(200);
    expect(c2.status).toBe(200);

    const db = createD1(baseEnv.DB);
    const ledgerRows = await db
      .select()
      .from(schema.pointLedger)
      .where(eq(schema.pointLedger.userId, "user-budi"));
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]?.delta).toBe(10);
  });

  it("F1/F2a guard: ppe-check returns 403 F1_VERIFICATION_REQUIRED for unverified user; f1/verify returns 403 GATE_VERIFICATION_REQUIRED after 2 failures", async () => {
    const jokoCookie = await loginAs("MH-27-04812");

    const ppeRes = await app.request(
      "/api/induction/ppe-check",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: jokoCookie },
        body: JSON.stringify({
          selfieDataUrl: "data:image/jpeg;base64,selfie",
          bootsDataUrl: "data:image/jpeg;base64,boots",
          checklist: { helmet: true, vest: true, boots: true },
          declarationAccepted: true,
        }),
      },
      baseEnv,
    );
    expect(ppeRes.status).toBe(403);
    const ppeBody = (await ppeRes.json()) as { error: string };
    expect(ppeBody.error).toBe("F1_VERIFICATION_REQUIRED");

    for (let i = 0; i < 2; i += 1) {
      const failRes = await app.request(
        "/api/induction/f1/verify",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: jokoCookie },
          body: JSON.stringify({ uuPdpConsent: true, livenessPassed: false }),
        },
        baseEnv,
      );
      expect(failRes.status).toBe(200);
    }

    const retry3Res = await app.request(
      "/api/induction/f1/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: jokoCookie },
        body: JSON.stringify({ uuPdpConsent: true, livenessPassed: true }),
      },
      baseEnv,
    );
    expect(retry3Res.status).toBe(403);
    const retry3Body = (await retry3Res.json()) as {
      error: string;
      escalatedToGate: boolean;
    };
    expect(retry3Body.error).toBe("GATE_VERIFICATION_REQUIRED");
    expect(retry3Body.escalatedToGate).toBe(true);
  });

  it("F1 lookup: returns 403 FORBIDDEN when worker queries another worker's myhsseId, allows gate/hsse", async () => {
    const jokoCookie = await loginAs("MH-27-04812");
    const gateCookie = await loginAs("GATE-01");

    const workerLookupRes = await app.request(
      "/api/induction/f1/lookup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: jokoCookie },
        body: JSON.stringify({ myhsseId: "MH-27-05104" }),
      },
      baseEnv,
    );
    expect(workerLookupRes.status).toBe(403);
    const workerLookupBody = (await workerLookupRes.json()) as { error: string };
    expect(workerLookupBody.error).toBe("FORBIDDEN");

    const gateLookupRes = await app.request(
      "/api/induction/f1/lookup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: gateCookie },
        body: JSON.stringify({ myhsseId: "MH-27-05104" }),
      },
      baseEnv,
    );
    expect(gateLookupRes.status).toBe(200);
  });

  it("F2b complete: returns 409 SESSION_NOT_IN_PROGRESS for an exited or expired session", async () => {
    const budiCookie = await loginAs("MH-27-05104");

    const ppeRes = await app.request(
      "/api/induction/ppe-check",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          selfieDataUrl: "data:image/jpeg;base64,selfie",
          bootsDataUrl: "data:image/jpeg;base64,boots",
          checklist: { helmet: true, vest: true, boots: true },
          declarationAccepted: true,
          simScores: { face: 0.9, helmet: 0.9, vest: 0.9, boots: 0.9 },
        }),
      },
      baseEnv,
    );
    expect(ppeRes.status).toBe(200);
    const ppeBody = (await ppeRes.json()) as { sessionId: string };

    const db = createD1(baseEnv.DB);
    await db
      .update(schema.inductionSessions)
      .set({ status: "exited" })
      .where(eq(schema.inductionSessions.id, ppeBody.sessionId));

    const exitedRes = await app.request(
      "/api/induction/f2b/complete",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          sessionId: ppeBody.sessionId,
          weatherBriefingAck: true,
          videoCompleted: true,
          quizAnswers: [1, 1, 1],
        }),
      },
      baseEnv,
    );
    expect(exitedRes.status).toBe(409);
    const exitedBody = (await exitedRes.json()) as { error: string };
    expect(exitedBody.error).toBe("SESSION_NOT_IN_PROGRESS");

    await db
      .update(schema.inductionSessions)
      .set({ status: "expired" })
      .where(eq(schema.inductionSessions.id, ppeBody.sessionId));

    const expiredRes = await app.request(
      "/api/induction/f2b/complete",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: budiCookie },
        body: JSON.stringify({
          sessionId: ppeBody.sessionId,
          weatherBriefingAck: true,
          videoCompleted: true,
          quizAnswers: [1, 1, 1],
        }),
      },
      baseEnv,
    );
    expect(expiredRes.status).toBe(409);
    const expiredBody = (await expiredRes.json()) as { error: string };
    expect(expiredBody.error).toBe("SESSION_NOT_IN_PROGRESS");
  });

  it("getSessionSecret throws when ENABLE_DEMO_SIM !== 'true' and SESSION_SECRET is unset", () => {
    expect(() => getSessionSecret({ SESSION_SECRET: "", ENABLE_DEMO_SIM: "false" })).toThrow(
      "SESSION_SECRET must be configured when ENABLE_DEMO_SIM is disabled",
    );
    expect(getSessionSecret({ SESSION_SECRET: "", ENABLE_DEMO_SIM: "true" })).toBe(
      "dev-secret-change-in-prod",
    );
    expect(getSessionSecret({ SESSION_SECRET: TEST_SECRET, ENABLE_DEMO_SIM: "false" })).toBe(
      TEST_SECRET,
    );
  });
});
