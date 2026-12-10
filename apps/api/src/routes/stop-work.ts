import {
  CalibrationConfigSchema,
  DEFAULT_CALIBRATION,
  StopWorkHazardTypeSchema,
  type CalibrationConfig,
} from "@sapa/shared";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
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

function toStopWorkSummary(row: typeof schema.stopWorkEvents.$inferSelect) {
  return {
    id: row.id,
    clientId: row.clientId,
    reporterId: row.reporterId,
    zoneId: row.zoneId,
    hazardType: row.hazardType,
    gpsDetected: row.gpsDetected,
    status: row.status,
    createdAt: row.createdAt,
    clearedBy: row.clearedBy,
    clearedAt: row.clearedAt,
    validatedBy: row.validatedBy,
    validatedAt: row.validatedAt,
  };
}

export const stopWorkRoutes = new Hono<AuthEnv>();

stopWorkRoutes.post("/", requireAuth(), async (c) => {
  const user = c.get("user");
  const raw = await readJsonBody(c);
  if (!raw || typeof raw !== "object") {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }
  const body = raw as Record<string, unknown>;

  const clientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
  const zoneId = typeof body.zoneId === "string" ? body.zoneId.trim() : "";
  if (!clientId) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }

  const parsedHazard = StopWorkHazardTypeSchema.safeParse(body.hazardType);
  if (!parsedHazard.success) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }
  const hazardType = parsedHazard.data;

  if (body.gpsDetected !== undefined && typeof body.gpsDetected !== "boolean") {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }
  const gpsDetected = body.gpsDetected !== false;

  if (!zoneId) {
    return c.json({ error: "INVALID_ZONE" }, 400);
  }

  const db = createD1(c.env.DB);
  const existing = await db
    .select()
    .from(schema.stopWorkEvents)
    .where(eq(schema.stopWorkEvents.clientId, clientId))
    .get();
  if (existing) {
    if (existing.reporterId !== user.id) {
      return c.json(
        {
          error: "CLIENT_ID_CONFLICT",
          message: "clientId sudah digunakan oleh pelapor lain.",
        },
        409,
      );
    }
    return c.json(
      {
        event: toStopWorkSummary(existing),
        deduplicated: true,
      },
      200,
    );
  }

  // Audience guests may hold one active Stop Work at a time, so the stage cannot be spammed.
  if (user.myhsseId.startsWith("MH-GUEST-")) {
    const activeOfGuest = await db
      .select({ id: schema.stopWorkEvents.id })
      .from(schema.stopWorkEvents)
      .where(and(eq(schema.stopWorkEvents.reporterId, user.id), eq(schema.stopWorkEvents.status, "active")))
      .get();
    if (activeOfGuest) {
      return c.json({ error: "GUEST_LIMIT", message: "Stop Work Anda masih aktif." }, 409);
    }
  }

  const zone = await db
    .select({ id: schema.zones.id })
    .from(schema.zones)
    .where(eq(schema.zones.id, zoneId))
    .get();
  if (!zone) {
    return c.json({ error: "INVALID_ZONE" }, 400);
  }

  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  try {
    await db.insert(schema.stopWorkEvents).values({
      id,
      clientId,
      reporterId: user.id,
      zoneId: zone.id,
      hazardType,
      gpsDetected,
      status: "active",
      createdAt,
    });
  } catch (err) {
    const raced = await db
      .select()
      .from(schema.stopWorkEvents)
      .where(eq(schema.stopWorkEvents.clientId, clientId))
      .get();
    if (raced) {
      if (raced.reporterId !== user.id) {
        return c.json(
          {
            error: "CLIENT_ID_CONFLICT",
            message: "clientId sudah digunakan oleh pelapor lain.",
          },
          409,
        );
      }
      return c.json(
        {
          event: toStopWorkSummary(raced),
          deduplicated: true,
        },
        200,
      );
    }
    throw err;
  }

  const created = await db
    .select()
    .from(schema.stopWorkEvents)
    .where(eq(schema.stopWorkEvents.id, id))
    .get();

  return c.json(
    {
      event: created
        ? toStopWorkSummary(created)
        : {
            id,
            clientId,
            reporterId: user.id,
            zoneId: zone.id,
            hazardType,
            gpsDetected,
            status: "active" as const,
            createdAt,
            clearedBy: null,
            clearedAt: null,
            validatedBy: null,
            validatedAt: null,
          },
      deduplicated: false,
    },
    201,
  );
});

stopWorkRoutes.get("/active", requireAuth(), async (c) => {
  const db = createD1(c.env.DB);
  const rows = await db
    .select({
      id: schema.stopWorkEvents.id,
      clientId: schema.stopWorkEvents.clientId,
      reporterId: schema.stopWorkEvents.reporterId,
      reporterName: schema.users.name,
      reporterMyhsseId: schema.users.myhsseId,
      zoneId: schema.stopWorkEvents.zoneId,
      zoneCode: schema.zones.code,
      zoneName: schema.zones.name,
      hazardType: schema.stopWorkEvents.hazardType,
      gpsDetected: schema.stopWorkEvents.gpsDetected,
      status: schema.stopWorkEvents.status,
      createdAt: schema.stopWorkEvents.createdAt,
      clearedBy: schema.stopWorkEvents.clearedBy,
      clearedAt: schema.stopWorkEvents.clearedAt,
      validatedBy: schema.stopWorkEvents.validatedBy,
      validatedAt: schema.stopWorkEvents.validatedAt,
    })
    .from(schema.stopWorkEvents)
    .leftJoin(schema.zones, eq(schema.stopWorkEvents.zoneId, schema.zones.id))
    .leftJoin(schema.users, eq(schema.stopWorkEvents.reporterId, schema.users.id))
    .where(inArray(schema.stopWorkEvents.status, ["active", "cleared"]))
    .orderBy(desc(schema.stopWorkEvents.createdAt), desc(sql`stop_work_events.rowid`))
    .limit(100);

  const events = rows.map((row) => ({
    ...row,
    zoneName: row.zoneName ?? row.zoneId,
    reporterName: row.reporterName ?? row.reporterId,
  }));

  return c.json({ events });
});

stopWorkRoutes.post("/:id/clear", requireAuth(["hsse"]), async (c) => {
  const eventId = c.req.param("id");
  const reviewer = c.get("user");
  const db = createD1(c.env.DB);

  const existing = await db
    .select()
    .from(schema.stopWorkEvents)
    .where(eq(schema.stopWorkEvents.id, eventId))
    .get();
  if (!existing) {
    return c.json({ error: "STOP_WORK_NOT_FOUND" }, 404);
  }
  if (existing.status !== "active") {
    return c.json({ error: "INVALID_STATE" }, 409);
  }

  const nowIso = new Date().toISOString();
  const result = await c.env.DB.prepare(
    `UPDATE stop_work_events
     SET status = 'cleared', cleared_by = ?, cleared_at = ?
     WHERE id = ? AND status = 'active'`,
  )
    .bind(reviewer.id, nowIso, eventId)
    .run();

  if ((result.meta?.changes ?? 0) === 0) {
    return c.json({ error: "INVALID_STATE" }, 409);
  }

  const updated = await db
    .select()
    .from(schema.stopWorkEvents)
    .where(eq(schema.stopWorkEvents.id, eventId))
    .get();

  return c.json({
    event: updated
      ? toStopWorkSummary(updated)
      : {
          ...toStopWorkSummary(existing),
          status: "cleared" as const,
          clearedBy: reviewer.id,
          clearedAt: nowIso,
        },
  });
});

stopWorkRoutes.post("/:id/validate", requireAuth(["hsse"]), async (c) => {
  const eventId = c.req.param("id");
  const raw = await readJsonBody(c);
  if (!raw || typeof raw !== "object") {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }
  const body = raw as Record<string, unknown>;
  if (typeof body.validated !== "boolean") {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }
  const validated = body.validated;

  const db = createD1(c.env.DB);
  const existing = await db
    .select()
    .from(schema.stopWorkEvents)
    .where(eq(schema.stopWorkEvents.id, eventId))
    .get();
  if (!existing) {
    return c.json({ error: "STOP_WORK_NOT_FOUND" }, 404);
  }
  if (existing.status !== "cleared") {
    return c.json({ error: "INVALID_STATE" }, 409);
  }

  const calibration = await loadCalibration(db);
  const reviewer = c.get("user");
  const nowIso = new Date().toISOString();
  const nextStatus = validated ? "validated" : "unvalidated";
  const pointsAwarded = validated ? calibration.stopWorkValid : 0;

  const updateStmt = c.env.DB.prepare(
    `UPDATE stop_work_events
     SET status = ?, validated_by = ?, validated_at = ?
     WHERE id = ? AND status = 'cleared'`,
  ).bind(nextStatus, reviewer.id, nowIso, eventId);

  const statements: D1PreparedStatement[] = [updateStmt];

  // Unvalidated Stop Work awards 0 points and never sanctions the reporter.
  if (validated && pointsAwarded !== 0) {
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO point_ledger (id, user_id, source_type, source_id, delta, occurred_at)
         SELECT ?, ?, 'stop_work', ?, ?, ?
         WHERE EXISTS (
           SELECT 1 FROM stop_work_events
           WHERE id = ? AND status = 'validated' AND validated_by = ? AND validated_at = ?
         )
         AND NOT EXISTS (
           SELECT 1 FROM point_ledger
           WHERE user_id = ? AND source_type = 'stop_work' AND source_id = ?
         )`,
      ).bind(
        crypto.randomUUID(),
        existing.reporterId,
        existing.id,
        pointsAwarded,
        nowIso,
        existing.id,
        reviewer.id,
        nowIso,
        existing.reporterId,
        existing.id,
      ),
    );
  }

  const [updateResult] = await c.env.DB.batch(statements);
  if ((updateResult.meta?.changes ?? 0) === 0) {
    return c.json({ error: "INVALID_STATE" }, 409);
  }

  const updated = await db
    .select()
    .from(schema.stopWorkEvents)
    .where(eq(schema.stopWorkEvents.id, eventId))
    .get();

  return c.json({
    event: updated
      ? toStopWorkSummary(updated)
      : {
          ...toStopWorkSummary(existing),
          status: nextStatus,
          validatedBy: reviewer.id,
          validatedAt: nowIso,
        },
    pointsAwarded,
  });
});
