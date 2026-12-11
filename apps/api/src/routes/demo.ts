import { count, eq, like } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { createD1, schema } from "../db";
import { hashPin } from "../db/seed";
import type { Env } from "../index";
import { toPublicUser, type AuthEnv } from "../middleware/auth";
import { issueSessionCookie } from "./auth";

export const GUEST_ID_PREFIX = "MH-GUEST-";
export const GUEST_COMPANY_ID = "comp-tamu-demo";
export const MAX_GUESTS = 60;
export const MAX_NICKNAME_LENGTH = 24;

const ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Trim, drop control characters and angle brackets, collapse spaces, cap the length. */
export function sanitizeNickname(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u001f\u007f<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NICKNAME_LENGTH)
    .trim();
}

function randomGuestSuffix(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (byte) => ID_ALPHABET[byte % ID_ALPHABET.length]).join("");
}

export const demoRoutes = new Hono<{ Bindings: Env }>();

demoRoutes.get("/guests/count", async (c) => {
  const db = createD1(c.env.DB);
  const row = await db
    .select({ total: count() })
    .from(schema.users)
    .where(like(schema.users.myhsseId, `${GUEST_ID_PREFIX}%`))
    .get();
  return c.json({ count: row?.total ?? 0, max: MAX_GUESTS });
});

/**
 * Audience QR join: creates an active guest worker, already on shift and on the map, and signs
 * them in. Open to everyone while the demo simulator is enabled, capped at MAX_GUESTS.
 */
demoRoutes.post("/join", async (c) => {
  if (c.env.ENABLE_DEMO_SIM !== "true") {
    return c.json({ error: "DEMO_SIM_DISABLED" }, 403);
  }
  let body: unknown = null;
  try {
    body = await c.req.json();
  } catch {
    body = null;
  }
  const nickname = sanitizeNickname(
    body && typeof body === "object" ? (body as Record<string, unknown>).nickname : undefined,
  );
  if (!nickname) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }

  const db = createD1(c.env.DB);
  const existing = await db
    .select({ total: count() })
    .from(schema.users)
    .where(like(schema.users.myhsseId, `${GUEST_ID_PREFIX}%`))
    .get();
  if ((existing?.total ?? 0) >= MAX_GUESTS) {
    return c.json({ error: "DEMO_FULL", message: "Demo penuh. Coba lagi nanti." }, 409);
  }

  const zones = await db
    .select({ id: schema.zones.id })
    .from(schema.zones)
    .where(eq(schema.zones.isToolZone, false));
  if (zones.length === 0) {
    return c.json({ error: "DEMO_NOT_SEEDED" }, 409);
  }
  const zoneId = zones[Math.floor(Math.random() * zones.length)]!.id;

  const now = new Date();
  const nowIso = now.toISOString();
  const activatedIso = new Date(now.getTime() - 60 * 1000).toISOString();
  const expiresIso = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const suffix = randomGuestSuffix();
  const userId = `user-guest-${suffix.toLowerCase()}`;
  const checkId = `guest-ppe-${suffix.toLowerCase()}`;
  const sessionId = `guest-ind-${suffix.toLowerCase()}`;

  await db
    .insert(schema.companies)
    .values({ id: GUEST_COMPANY_ID, name: "PT Tamu Demo", type: "vendor", workerCount: 0 })
    .onConflictDoNothing();

  // The user row goes first (others reference it); the rest is one atomic batch.
  await db.insert(schema.users).values({
    id: userId,
    myhsseId: `${GUEST_ID_PREFIX}${suffix}`,
    name: nickname,
    role: "worker",
    workerType: "Tamu Demo",
    companyId: GUEST_COMPANY_ID,
    pinHash: await hashPin(crypto.randomUUID()),
    photoUrl: null,
    uuPdpConsentAt: nowIso,
    faceVerifiedAt: nowIso,
    faceFailCount: 0,
    accessStatus: "active",
  });
  await db.batch([
    db.insert(schema.ppeChecks).values({
      id: checkId,
      userId,
      selfiePhotoRef: null,
      bootsPhotoRef: null,
      faceScore: 0.92,
      helmetScore: 0.94,
      vestScore: 0.91,
      bootsScore: 0.9,
      checklistJson: JSON.stringify({ face: true, helmet: true, vest: true, boots: true }),
      declarationAccepted: true,
      aiOutcome: "passed",
      gateReviewerId: null,
      gateDecision: null,
      reviewedAt: null,
      createdAt: activatedIso,
    }),
    db.insert(schema.inductionSessions).values({
      id: sessionId,
      userId,
      zoneId,
      ppeCheckId: checkId,
      weatherBriefingAckAt: activatedIso,
      videoCompletedAt: activatedIso,
      quizScore: 3,
      status: "active",
      activatedAt: activatedIso,
      expiresAt: expiresIso,
      exitedAt: null,
      focusMissionFailedReason: null,
    }),
    db.insert(schema.pointLedger).values({
      id: `guest-pl-${suffix.toLowerCase()}`,
      userId,
      sourceType: "induction",
      sourceId: sessionId,
      delta: 10,
      occurredAt: activatedIso,
    }),
    db.insert(schema.zonePresence).values({
      id: `guest-zp-${suffix.toLowerCase()}`,
      userId,
      zoneId,
      recordedAt: nowIso,
    }),
  ]);

  const row = await db.select().from(schema.users).where(eq(schema.users.id, userId)).get();
  if (!row) {
    return c.json({ error: "JOIN_FAILED" }, 500);
  }
  await issueSessionCookie(c as unknown as Context<AuthEnv>, row);
  return c.json({ user: toPublicUser(row) }, 201);
});
