import {
  CalibrationConfigSchema,
  DEFAULT_CALIBRATION,
  evaluateFocusMission,
  isInductionActive,
  type CalibrationConfig,
} from "@sapa/shared";
import { and, desc, eq, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { createD1, schema } from "../db";
import { requireAuth, type AuthEnv } from "../middleware/auth";

async function readJsonBody(c: Context<AuthEnv>): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) {
    return fallback;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function loadCalibration(db: ReturnType<typeof createD1>): Promise<CalibrationConfig> {
  const row = await db
    .select()
    .from(schema.calibrationConfig)
    .where(eq(schema.calibrationConfig.key, "default"))
    .get();

  if (!row) {
    return DEFAULT_CALIBRATION;
  }
  const parsed = CalibrationConfigSchema.safeParse(safeParseJson(row.valueJson, null));
  return parsed.success ? parsed.data : DEFAULT_CALIBRATION;
}

function isStopWorkInSession(
  event: {
    status: string;
    createdAt: string | null;
    clearedAt: string | null;
    validatedAt: string | null;
  },
  sessionActivatedAt: string | null,
): boolean {
  if (event.status === "unvalidated") {
    return false;
  }
  if (!sessionActivatedAt) {
    return true;
  }
  if (event.createdAt !== null) {
    return event.createdAt >= sessionActivatedAt;
  }
  if (event.status === "active") {
    return true;
  }
  if (!event.clearedAt && !event.validatedAt) {
    return true;
  }
  return (
    (event.clearedAt !== null && event.clearedAt >= sessionActivatedAt) ||
    (event.validatedAt !== null && event.validatedAt >= sessionActivatedAt)
  );
}

export const zoneRoutes = new Hono<AuthEnv>();

zoneRoutes.get("/", requireAuth(), async (c) => {
  const db = createD1(c.env.DB);
  const zones = await db
    .select({
      id: schema.zones.id,
      code: schema.zones.code,
      name: schema.zones.name,
      isToolZone: schema.zones.isToolZone,
    })
    .from(schema.zones)
    .orderBy(sql`rowid`);

  return c.json({ zones });
});

zoneRoutes.post("/ping", requireAuth(), async (c) => {
  const user = c.get("user");
  const raw = await readJsonBody(c);
  if (!raw || typeof raw !== "object") {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }
  const body = raw as Record<string, unknown>;

  if (
    typeof body.zoneId !== "string" ||
    (body.openedInOperatingZone !== undefined && typeof body.openedInOperatingZone !== "boolean") ||
    (body.headsetConnected !== undefined && typeof body.headsetConnected !== "boolean")
  ) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }

  const zoneId = body.zoneId.trim();
  if (!zoneId) {
    return c.json({ error: "INVALID_ZONE" }, 400);
  }

  const db = createD1(c.env.DB);
  const zone = await db
    .select({
      id: schema.zones.id,
      code: schema.zones.code,
      name: schema.zones.name,
      isToolZone: schema.zones.isToolZone,
    })
    .from(schema.zones)
    .where(eq(schema.zones.id, zoneId))
    .get();

  if (!zone) {
    return c.json({ error: "INVALID_ZONE" }, 400);
  }

  const now = new Date();
  const nowIso = now.toISOString();

  await db.insert(schema.zonePresence).values({
    id: crypto.randomUUID(),
    userId: user.id,
    zoneId: zone.id,
    recordedAt: nowIso,
  });

  const openedInOperatingZone = body.openedInOperatingZone === true;
  const headsetConnected = body.headsetConnected === true;
  const headsetWarning = headsetConnected && zone.isToolZone;

  const sessions = await db
    .select()
    .from(schema.inductionSessions)
    .where(eq(schema.inductionSessions.userId, user.id))
    .orderBy(desc(sql`rowid`));

  const activeSession = sessions.find((s) => isInductionActive(s, now)) ?? null;
  let nextReason: string | null = activeSession?.focusMissionFailedReason ?? null;

  if (activeSession) {
    if (headsetWarning) {
      nextReason = "headset";
    } else if (openedInOperatingZone && nextReason !== "headset") {
      // Headset warnings take precedence and are never downgraded to opened_in_zone.
      nextReason = "opened_in_zone";
    }

    if (nextReason !== activeSession.focusMissionFailedReason) {
      await db
        .update(schema.inductionSessions)
        .set({ focusMissionFailedReason: nextReason })
        .where(
          and(
            eq(schema.inductionSessions.id, activeSession.id),
            eq(schema.inductionSessions.status, "active"),
          ),
        );
    }
  }

  return c.json({
    recorded: true,
    zone,
    recordedAt: nowIso,
    headsetWarning,
    focusMissionFailedReason: nextReason,
  });
});

zoneRoutes.post("/exit", requireAuth(), async (c) => {
  const user = c.get("user");
  const db = createD1(c.env.DB);
  const now = new Date();
  const nowIso = now.toISOString();

  const sessions = await db
    .select()
    .from(schema.inductionSessions)
    .where(eq(schema.inductionSessions.userId, user.id))
    .orderBy(desc(sql`rowid`));

  const activeSession = sessions.find((s) => isInductionActive(s, now)) ?? null;
  if (!activeSession) {
    const latestSession = sessions[0] ?? null;
    if (latestSession?.status === "exited") {
      return c.json({
        exited: true,
        alreadyExited: true,
        sessionId: latestSession.id,
        exitedAt: latestSession.exitedAt,
        pointsAwarded: 0,
        accessStatus: user.accessStatus,
      });
    }
    return c.json({ error: "NO_ACTIVE_SESSION" }, 409);
  }

  const userStopWorkEvents = await db
    .select({
      status: schema.stopWorkEvents.status,
      createdAt: schema.stopWorkEvents.createdAt,
      clearedAt: schema.stopWorkEvents.clearedAt,
      validatedAt: schema.stopWorkEvents.validatedAt,
    })
    .from(schema.stopWorkEvents)
    .where(eq(schema.stopWorkEvents.reporterId, user.id));

  const stopWorkExempted = userStopWorkEvents.some((ev) =>
    isStopWorkInSession(ev, activeSession.activatedAt),
  );

  const focusMissionPassed = evaluateFocusMission({
    openedInOperatingZone: activeSession.focusMissionFailedReason === "opened_in_zone",
    headsetWarned: activeSession.focusMissionFailedReason === "headset",
    stopWorkExempted,
  });

  const calibration = await loadCalibration(db);
  const focusPoints = focusMissionPassed ? calibration.focusMission : 0;

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `UPDATE induction_sessions
       SET status = 'exited', exited_at = ?
       WHERE id = ? AND status = 'active'`,
    ).bind(nowIso, activeSession.id),
    c.env.DB.prepare(
      `UPDATE users
       SET access_status = 'inactive'
       WHERE id = ? AND access_status != 'blocked'`,
    ).bind(user.id),
  ];

  if (focusMissionPassed && focusPoints !== 0) {
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO point_ledger (id, user_id, source_type, source_id, delta, occurred_at)
         SELECT ?, ?, 'focus_mission', ?, ?, ?
         WHERE NOT EXISTS (
           SELECT 1 FROM point_ledger
           WHERE user_id = ? AND source_type = 'focus_mission' AND source_id = ?
         )`,
      ).bind(
        crypto.randomUUID(),
        user.id,
        activeSession.id,
        focusPoints,
        nowIso,
        user.id,
        activeSession.id,
      ),
    );
  }

  const [sessionUpdateResult] = await c.env.DB.batch(statements);

  if ((sessionUpdateResult.meta?.changes ?? 0) === 0) {
    return c.json({
      exited: true,
      alreadyExited: true,
      sessionId: activeSession.id,
      exitedAt: activeSession.exitedAt,
      pointsAwarded: 0,
      accessStatus: user.accessStatus,
    });
  }

  const nextAccessStatus = user.accessStatus === "blocked" ? "blocked" : "inactive";
  return c.json({
    exited: true,
    alreadyExited: false,
    sessionId: activeSession.id,
    exitedAt: nowIso,
    focusMissionPassed,
    pointsAwarded: focusPoints,
    accessStatus: nextAccessStatus,
  });
});
