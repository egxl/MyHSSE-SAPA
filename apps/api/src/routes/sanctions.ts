import { AppealDecisionSchema, isAppealSlaExpired } from "@sapa/shared";
import { and, desc, eq, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { createD1, schema } from "../db";
import { requireAuth, type AuthEnv } from "../middleware/auth";

const APPEAL_SLA_MS = 72 * 60 * 60 * 1000;
const MAX_PHOTO_BYTES = 100 * 1024;
const PHOTO_DATA_URL_PATTERN = /^data:image\/(jpeg|jpg|png|webp);base64,/i;
const requireAppealReviewer = requireAuth(["hsse", "safety_committee"]);

export const sanctionRoutes = new Hono<AuthEnv>();

async function readBody(c: Context<AuthEnv>): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => null);
  return body && typeof body === "object" ? body as Record<string, unknown> : {};
}

function publicAppeal(appeal: typeof schema.appeals.$inferSelect, now: Date) {
  const { evidencePhotoRef, ...details } = appeal;
  return {
    ...details,
    hasEvidencePhoto: Boolean(evidencePhotoRef),
    isOverdue: appeal.hsseDecision === "escalated" && appeal.scDecision === "pending"
      && isAppealSlaExpired(appeal.deadlineAt, now),
  };
}

async function escalateExpiredAppeals(db: ReturnType<typeof createD1>, now: Date) {
  await db.update(schema.appeals).set({ hsseDecision: "escalated" }).where(and(
    eq(schema.appeals.hsseDecision, "pending"),
    sql`julianday(${schema.appeals.deadlineAt}) < julianday(${now.toISOString()})`,
  ));
}

sanctionRoutes.get("/my", requireAuth(), async (c) => {
  const db = createD1(c.env.DB);
  const now = new Date();
  await escalateExpiredAppeals(db, now);
  const rows = await db
    .select({
      sanction: schema.sanctions,
      appeal: schema.appeals,
      report: {
        id: schema.reports.id,
        category: schema.reports.category,
        description: schema.reports.description,
        incidentTime: schema.reports.incidentTime,
        zoneId: schema.reports.zoneId,
        validatedAt: schema.reports.validatedAt,
      },
    })
    .from(schema.sanctions)
    .innerJoin(schema.reports, eq(schema.reports.id, schema.sanctions.reportId))
    .leftJoin(schema.appeals, eq(schema.appeals.sanctionId, schema.sanctions.id))
    .where(eq(schema.sanctions.userId, c.get("user").id))
    .orderBy(desc(schema.reports.validatedAt));

  return c.json({
    sanctions: rows.map(({ sanction, report, appeal }) => ({
      ...sanction,
      report,
      appeal: appeal ? publicAppeal(appeal, now) : null,
    })),
  });
});

sanctionRoutes.post("/:id/appeal", requireAuth(), async (c) => {
  const { reason, evidencePhotoDataUrl, witnessNote } = await readBody(c);
  if (
    typeof reason !== "string" || !reason.trim() ||
    (witnessNote != null && typeof witnessNote !== "string")
  ) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }
  if (
    evidencePhotoDataUrl != null &&
    (typeof evidencePhotoDataUrl !== "string" ||
      new TextEncoder().encode(evidencePhotoDataUrl).byteLength > MAX_PHOTO_BYTES ||
      !PHOTO_DATA_URL_PATTERN.test(evidencePhotoDataUrl))
  ) {
    return c.json({ error: "INVALID_PHOTO" }, 400);
  }

  const database = c.env.DB;
  const db = createD1(database);
  const sanctionId = c.req.param("id");
  const userId = c.get("user").id;
  const sanction = await db.select().from(schema.sanctions)
    .where(eq(schema.sanctions.id, sanctionId)).get();
  if (!sanction) return c.json({ error: "SANCTION_NOT_FOUND" }, 404);
  if (sanction.userId !== userId) return c.json({ error: "FORBIDDEN" }, 403);
  if (sanction.status !== "active") return c.json({ error: "SANCTION_NOT_ACTIVE" }, 409);

  const id = crypto.randomUUID();
  const deadlineAt = new Date(Date.now() + APPEAL_SLA_MS).toISOString();
  const [inserted] = await database.batch([
    database.prepare(
      `INSERT INTO appeals (id, sanction_id, user_id, reason, evidence_photo_ref, witness_note, deadline_at)
       SELECT ?, id, user_id, ?, ?, ?, ?
       FROM sanctions
       WHERE id = ? AND user_id = ? AND status = 'active'
         AND NOT EXISTS (SELECT 1 FROM appeals WHERE sanction_id = sanctions.id)`,
    ).bind(id, reason.trim(), evidencePhotoDataUrl ?? null, witnessNote?.trim() || null,
      deadlineAt, sanctionId, userId),
    database.prepare(
      `UPDATE sanctions SET status = 'appealed'
       WHERE id = ? AND EXISTS (SELECT 1 FROM appeals WHERE id = ? AND sanction_id = sanctions.id)`,
    ).bind(sanctionId, id),
  ]);
  if (!inserted.meta.changes) return c.json({ error: "APPEAL_ALREADY_FILED" }, 409);

  return c.json({ id, sanctionId, deadlineAt }, 201);
});

sanctionRoutes.get("/appeals", requireAppealReviewer, async (c) => {
  const db = createD1(c.env.DB);
  const now = new Date();
  await escalateExpiredAppeals(db, now);
  const rows = await db.select({
    appeal: schema.appeals,
    sanction: schema.sanctions,
    workerName: schema.users.name,
    workerMyhsseId: schema.users.myhsseId,
    reportCategory: schema.reports.category,
    zoneName: schema.zones.name,
  })
    .from(schema.appeals)
    .innerJoin(schema.sanctions, eq(schema.sanctions.id, schema.appeals.sanctionId))
    .leftJoin(schema.users, eq(schema.users.id, schema.appeals.userId))
    .leftJoin(schema.reports, eq(schema.reports.id, schema.sanctions.reportId))
    .leftJoin(schema.zones, eq(schema.zones.id, schema.reports.zoneId))
    .orderBy(schema.appeals.deadlineAt);
  return c.json({
    appeals: rows.map(({ appeal, sanction, workerName, workerMyhsseId, reportCategory, zoneName }) => ({
      ...publicAppeal(appeal, now),
      sanction,
      // Names for the reviewer card, so it does not show internal IDs.
      worker: { name: workerName, myhsseId: workerMyhsseId },
      report: { category: reportCategory, zoneName },
    })),
  });
});

sanctionRoutes.get("/appeals/:id/photo", requireAppealReviewer, async (c) => {
  const db = createD1(c.env.DB);
  const appeal = await db.select({ evidencePhotoRef: schema.appeals.evidencePhotoRef })
    .from(schema.appeals)
    .where(eq(schema.appeals.id, c.req.param("id"))).get();
  if (!appeal) return c.json({ error: "APPEAL_NOT_FOUND" }, 404);
  if (!appeal.evidencePhotoRef) return c.json({ error: "PHOTO_NOT_FOUND" }, 404);
  return c.json(appeal);
});

sanctionRoutes.post("/appeals/:id/decide", requireAppealReviewer, async (c) => {
  const database = c.env.DB;
  const db = createD1(database);
  const now = new Date();
  await escalateExpiredAppeals(db, now);

  const { decision: input } = await readBody(c);
  const parsed = AppealDecisionSchema.safeParse(input);
  const isHsse = c.get("user").role === "hsse";
  if (!parsed.success || (!isHsse && parsed.data === "escalated")) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }

  const decision = parsed.data;
  const id = c.req.param("id");
  const appeal = await db.select().from(schema.appeals).where(eq(schema.appeals.id, id)).get();
  if (!appeal) return c.json({ error: "APPEAL_NOT_FOUND" }, 404);

  const decidedAt = now.toISOString();
  if (isHsse && appeal.hsseDecision === "escalated" && appeal.scDecision === "pending" &&
      isAppealSlaExpired(appeal.deadlineAt, now)) {
    return c.json({ error: "SLA_EXPIRED_ESCALATED" }, 409);
  }

  const eligible = isHsse
    ? "hsse_decision = 'pending'"
    : "hsse_decision = 'escalated' AND sc_decision = 'pending'";
  const decisionColumn = isHsse ? "hsse_decision" : "sc_decision";
  const updateDecision = database.prepare(
    `UPDATE appeals SET ${decisionColumn} = ?, decided_at = ? WHERE id = ? AND ${eligible}`,
  ).bind(decision, decision === "escalated" ? null : decidedAt, id);
  const statements: D1PreparedStatement[] = [];

  // Update the decision last so all side effects can use the same pending-state guard.
  const stillEligible = `EXISTS (SELECT 1 FROM appeals WHERE id = ? AND ${eligible})`;
  if (decision !== "escalated") {
    statements.push(database.prepare(
      `UPDATE sanctions SET status = ? WHERE id = ? AND ${stillEligible}`,
    ).bind(decision === "accepted" ? "revoked" : "active", appeal.sanctionId, id));
  }

  if (decision === "accepted") {
    statements.push(
      database.prepare(
        `UPDATE users SET access_status = 'inactive'
         WHERE id = ? AND access_status = 'blocked' AND ${stillEligible}
           AND EXISTS (
             SELECT 1 FROM sanctions WHERE id = ? AND level = '3_temp_block'
           )
           AND NOT EXISTS (
             SELECT 1 FROM sanctions
             WHERE user_id = users.id AND id <> ? AND level = '3_temp_block'
               AND status IN ('active', 'appealed')
           )`,
      ).bind(appeal.userId, id, appeal.sanctionId, appeal.sanctionId),
      database.prepare(
        `INSERT INTO point_ledger (id, user_id, source_type, source_id, delta, occurred_at)
         SELECT ?, user_id, 'appeal_restore', ?, ABS(delta), ?
         FROM point_ledger
         WHERE user_id = ? AND source_type = 'violation' AND source_id = ?
           AND ${stillEligible}
           AND NOT EXISTS (
             SELECT 1 FROM point_ledger WHERE source_type = 'appeal_restore' AND source_id = ?
           )
         ORDER BY occurred_at, id
         LIMIT 1`,
      ).bind(crypto.randomUUID(), id, decidedAt, appeal.userId, appeal.sanctionId, id, id),
    );
  }

  const results = await database.batch([...statements, updateDecision]);
  if (!results.at(-1)?.meta.changes) return c.json({ error: "ALREADY_DECIDED" }, 409);
  return c.json({ id, decision, decidedAt: decision === "escalated" ? null : decidedAt });
});
