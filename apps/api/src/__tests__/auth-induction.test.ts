import { Hono } from "hono";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import initSql from "../../drizzle/0000_init.sql?raw";
import { createD1 } from "../db";
import { DEMO_DEFAULT_PIN, seedDemoDatabase } from "../db/seed";
import app, { type Env } from "../index";
import { signSessionCookie, verifySessionCookie } from "../lib/session";
import { requireAuth } from "../middleware/auth";
import { authRoutes } from "../routes/auth";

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
