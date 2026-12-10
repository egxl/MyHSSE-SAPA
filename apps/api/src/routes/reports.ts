import {
  CalibrationConfigSchema,
  DEFAULT_CALIBRATION,
  ReportCategorySchema,
  ReportDecisionSchema,
  computeReportPoints,
  shouldMergeReports,
  suggestSanctionLevel,
  type CalibrationConfig,
  type ReportCategory,
} from "@sapa/shared";
import { and, asc, count, desc, eq, gte, inArray, ne, or, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { createD1, schema } from "../db";
import { requireAuth, type AuthEnv } from "../middleware/auth";

const MAX_PHOTO_DATA_URL_BYTES = 100 * 1024;
const PHOTO_DATA_URL_PATTERN = /^data:image\/(jpeg|jpg|png|webp);base64,/i;
const USER_QUERY_CHUNK_SIZE = 80;
const DAY_MS = 24 * 60 * 60 * 1000;
const SANCTION_SEVERITIES = ["light", "medium", "heavy"] as const;
type SanctionSeverity = (typeof SANCTION_SEVERITIES)[number];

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

function toReportSummary(row: typeof schema.reports.$inferSelect) {
  return {
    id: row.id,
    clientId: row.clientId,
    reporterId: row.reporterId,
    isAnonymous: row.isAnonymous,
    reportedTargetUserId: row.reportedTargetUserId,
    incidentTime: row.incidentTime,
    zoneId: row.zoneId,
    category: row.category,
    description: row.description,
    hasPhoto: Boolean(row.photoRef),
    mergedGroupId: row.mergedGroupId,
    status: row.status,
    isLateShift: row.isLateShift,
    sanctionSeverity: row.sanctionSeverity,
    safeWayTip: row.safeWayTip,
    validatedBy: row.validatedBy,
    validatedAt: row.validatedAt,
  };
}

function parseSanctionSeverity(value: unknown): { valid: boolean; value: SanctionSeverity | null } {
  if (value === undefined || value === null) {
    return { valid: true, value: null };
  }
  if (typeof value === "string" && (SANCTION_SEVERITIES as readonly string[]).includes(value)) {
    return { valid: true, value: value as SanctionSeverity };
  }
  return { valid: false, value: null };
}

/**
 * Matches a reported worker by internal user id or by the MyHSSE ID printed on their card.
 */
function targetUserMatch(input: string) {
  return or(eq(schema.users.id, input), eq(schema.users.myhsseId, input.toUpperCase()));
}

export const reportRoutes = new Hono<AuthEnv>();

/**
 * Lists workers a reporter can name as the violator, for the report form's picker.
 */
reportRoutes.get("/targets", requireAuth(), async (c) => {
  const db = createD1(c.env.DB);
  const rows = await db
    .select({
      id: schema.users.id,
      myhsseId: schema.users.myhsseId,
      name: schema.users.name,
      workerType: schema.users.workerType,
      companyName: schema.companies.name,
    })
    .from(schema.users)
    .leftJoin(schema.companies, eq(schema.companies.id, schema.users.companyId))
    .where(and(eq(schema.users.role, "worker"), ne(schema.users.id, c.get("user").id)))
    .orderBy(asc(schema.users.name));
  return c.json({ targets: rows });
});

reportRoutes.post("/", requireAuth(), async (c) => {
  const user = c.get("user");
  const raw = await readJsonBody(c);
  if (!raw || typeof raw !== "object") {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }
  const body = raw as Record<string, unknown>;

  const clientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const incidentTime = typeof body.incidentTime === "string" ? body.incidentTime.trim() : "";
  const zoneId = typeof body.zoneId === "string" ? body.zoneId.trim() : "";

  if (!clientId || !description || !incidentTime || Number.isNaN(Date.parse(incidentTime))) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }

  const parsedCategory = ReportCategorySchema.safeParse(body.category);
  if (!parsedCategory.success) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }
  const category = parsedCategory.data;

  if (
    (body.isAnonymous !== undefined && typeof body.isAnonymous !== "boolean") ||
    (body.isLateShift !== undefined && typeof body.isLateShift !== "boolean") ||
    (body.reportedTargetUserId !== undefined &&
      body.reportedTargetUserId !== null &&
      typeof body.reportedTargetUserId !== "string") ||
    (body.photoDataUrl !== undefined &&
      body.photoDataUrl !== null &&
      typeof body.photoDataUrl !== "string")
  ) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }

  const isAnonymous = body.isAnonymous === true;
  if (isAnonymous && category !== "near_miss") {
    return c.json({ error: "ANONYMOUS_ONLY_FOR_NEAR_MISS" }, 400);
  }

  const photoRef =
    typeof body.photoDataUrl === "string" && body.photoDataUrl.trim().length > 0
      ? body.photoDataUrl.trim()
      : null;
  if (photoRef) {
    if (!PHOTO_DATA_URL_PATTERN.test(photoRef)) {
      return c.json(
        {
          error: "INVALID_PHOTO_FORMAT",
          message: "Format foto harus berupa data:image/(jpeg|jpg|png|webp);base64.",
        },
        400,
      );
    }
    if (photoRef.length > MAX_PHOTO_DATA_URL_BYTES) {
      return c.json({ error: "PHOTO_TOO_LARGE" }, 400);
    }
  }

  if (!zoneId) {
    return c.json({ error: "INVALID_ZONE" }, 400);
  }

  const db = createD1(c.env.DB);
  const existing = await db
    .select()
    .from(schema.reports)
    .where(eq(schema.reports.clientId, clientId))
    .get();
  if (existing) {
    if (existing.reporterId !== null && existing.reporterId !== user.id) {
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
        report: toReportSummary(existing),
        deduplicated: true,
      },
      200,
    );
  }

  const zone = await db
    .select({ id: schema.zones.id })
    .from(schema.zones)
    .where(eq(schema.zones.id, zoneId))
    .get();
  if (!zone) {
    return c.json({ error: "INVALID_ZONE" }, 400);
  }

  let reportedTargetUserId: string | null = null;
  if (typeof body.reportedTargetUserId === "string" && body.reportedTargetUserId.trim()) {
    const targetId = body.reportedTargetUserId.trim();
    const targetUser = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(targetUserMatch(targetId))
      .get();
    if (!targetUser) {
      return c.json({ error: "INVALID_TARGET_USER" }, 400);
    }
    reportedTargetUserId = targetUser.id;
  }

  const pendingCandidates = await db
    .select({
      id: schema.reports.id,
      zoneId: schema.reports.zoneId,
      category: schema.reports.category,
      incidentTime: schema.reports.incidentTime,
      mergedGroupId: schema.reports.mergedGroupId,
    })
    .from(schema.reports)
    .where(
      and(
        eq(schema.reports.status, "pending"),
        eq(schema.reports.zoneId, zone.id),
        eq(schema.reports.category, category),
      ),
    )
    .orderBy(desc(schema.reports.incidentTime), desc(sql`rowid`));

  const mergeTarget = pendingCandidates.find((candidate) =>
    shouldMergeReports(
      {
        zoneId: candidate.zoneId,
        category: candidate.category as ReportCategory,
        createdAt: candidate.incidentTime,
      },
      {
        zoneId: zone.id,
        category,
        createdAt: incidentTime,
      },
    ),
  );

  let mergedGroupId = mergeTarget?.mergedGroupId ?? null;
  if (!mergedGroupId) {
    mergedGroupId = crypto.randomUUID();
    if (mergeTarget) {
      await db
        .update(schema.reports)
        .set({ mergedGroupId })
        .where(eq(schema.reports.id, mergeTarget.id));
    }
  }

  const id = crypto.randomUUID();
  const reporterId = isAnonymous ? null : user.id;
  const isLateShift = body.isLateShift === true;

  try {
    await db.insert(schema.reports).values({
      id,
      clientId,
      reporterId,
      isAnonymous,
      reportedTargetUserId,
      incidentTime,
      zoneId: zone.id,
      category,
      description,
      photoRef,
      mergedGroupId,
      status: "pending",
      isLateShift,
    });
  } catch (err) {
    const raced = await db
      .select()
      .from(schema.reports)
      .where(eq(schema.reports.clientId, clientId))
      .get();
    if (raced) {
      if (raced.reporterId !== null && raced.reporterId !== user.id) {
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
          report: toReportSummary(raced),
          deduplicated: true,
        },
        200,
      );
    }
    throw err;
  }

  const created = await db
    .select()
    .from(schema.reports)
    .where(eq(schema.reports.id, id))
    .get();

  return c.json(
    {
      report: created
        ? toReportSummary(created)
        : {
            id,
            clientId,
            reporterId,
            isAnonymous,
            reportedTargetUserId,
            incidentTime,
            zoneId: zone.id,
            category,
            description,
            hasPhoto: Boolean(photoRef),
            mergedGroupId,
            status: "pending" as const,
            isLateShift,
            sanctionSeverity: null,
            safeWayTip: null,
            validatedBy: null,
            validatedAt: null,
          },
      deduplicated: false,
    },
    201,
  );
});

reportRoutes.get("/queue", requireAuth(["hsse"]), async (c) => {
  const db = createD1(c.env.DB);

  const rows = await db
    .select({
      id: schema.reports.id,
      clientId: schema.reports.clientId,
      reporterId: schema.reports.reporterId,
      isAnonymous: schema.reports.isAnonymous,
      reportedTargetUserId: schema.reports.reportedTargetUserId,
      incidentTime: schema.reports.incidentTime,
      zoneId: schema.reports.zoneId,
      category: schema.reports.category,
      description: schema.reports.description,
      hasPhoto: sql<number>`CASE WHEN ${schema.reports.photoRef} IS NOT NULL AND ${schema.reports.photoRef} != '' THEN 1 ELSE 0 END`,
      mergedGroupId: schema.reports.mergedGroupId,
      status: schema.reports.status,
      isLateShift: schema.reports.isLateShift,
      sanctionSeverity: schema.reports.sanctionSeverity,
      safeWayTip: schema.reports.safeWayTip,
      validatedBy: schema.reports.validatedBy,
      validatedAt: schema.reports.validatedAt,
    })
    .from(schema.reports)
    .orderBy(
      sql`CASE WHEN ${schema.reports.status} = 'pending' THEN 0 ELSE 1 END`,
      desc(schema.reports.incidentTime),
      desc(sql`rowid`),
    )
    .limit(200);

  const zoneRows = await db
    .select({
      id: schema.zones.id,
      code: schema.zones.code,
      name: schema.zones.name,
    })
    .from(schema.zones);
  const zoneMap = new Map(zoneRows.map((z) => [z.id, z]));

  const userIds = new Set<string>();
  for (const row of rows) {
    if (row.reporterId) userIds.add(row.reporterId);
    if (row.reportedTargetUserId) userIds.add(row.reportedTargetUserId);
    if (row.validatedBy) userIds.add(row.validatedBy);
  }

  const userIdList = Array.from(userIds);
  const userMap = new Map<string, { id: string; name: string; myhsseId: string }>();
  for (let i = 0; i < userIdList.length; i += USER_QUERY_CHUNK_SIZE) {
    const chunk = userIdList.slice(i, i + USER_QUERY_CHUNK_SIZE);
    const chunkRows = await db
      .select({
        id: schema.users.id,
        name: schema.users.name,
        myhsseId: schema.users.myhsseId,
      })
      .from(schema.users)
      .where(inArray(schema.users.id, chunk));
    for (const u of chunkRows) {
      userMap.set(u.id, u);
    }
  }

  const grouped = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = row.mergedGroupId ?? row.id;
    const bucket = grouped.get(key);
    if (bucket) {
      bucket.push(row);
    } else {
      grouped.set(key, [row]);
    }
  }

  const items = Array.from(grouped.entries()).map(([groupKey, groupRows]) => {
    const primary = groupRows[0];
    const zone = zoneMap.get(primary.zoneId);
    const assignedTargetId =
      groupRows.find((r) => r.reportedTargetUserId !== null)?.reportedTargetUserId ?? null;
    const targetUser = assignedTargetId ? userMap.get(assignedTargetId) : undefined;
    const primaryReporter =
      !primary.isAnonymous && primary.reporterId ? userMap.get(primary.reporterId) : undefined;
    const reporterName =
      primary.isAnonymous || !primary.reporterId
        ? "Anonim (near miss)"
        : (primaryReporter?.name ?? "Anonim (near miss)");

    return {
      id: primary.id,
      mergedGroupId: groupKey,
      zoneId: primary.zoneId,
      zoneCode: zone?.code ?? null,
      zoneName: zone?.name ?? primary.zoneId,
      category: primary.category,
      status: primary.status,
      incidentTime: primary.incidentTime,
      description: primary.description,
      reporterId: primary.reporterId,
      reporterName,
      isAnonymous: primary.isAnonymous,
      reportedTargetUserId: assignedTargetId,
      targetName: targetUser?.name ?? null,
      hasPhoto: groupRows.some((r) => Boolean(r.hasPhoto)),
      groupCount: groupRows.length,
      sanctionSeverity: primary.sanctionSeverity,
      safeWayTip: primary.safeWayTip,
      validatedBy: primary.validatedBy,
      validatedAt: primary.validatedAt,
      reports: groupRows.map((r) => {
        const rReporter = !r.isAnonymous && r.reporterId ? userMap.get(r.reporterId) : undefined;
        const rTarget = r.reportedTargetUserId ? userMap.get(r.reportedTargetUserId) : undefined;
        return {
          id: r.id,
          clientId: r.clientId,
          reporterId: r.reporterId,
          reporterName:
            r.isAnonymous || !r.reporterId
              ? "Anonim (near miss)"
              : (rReporter?.name ?? "Anonim (near miss)"),
          isAnonymous: r.isAnonymous,
          reportedTargetUserId: r.reportedTargetUserId,
          targetName: rTarget?.name ?? null,
          incidentTime: r.incidentTime,
          zoneId: r.zoneId,
          zoneName: zone?.name ?? r.zoneId,
          category: r.category,
          description: r.description,
          hasPhoto: Boolean(r.hasPhoto),
          mergedGroupId: r.mergedGroupId,
          status: r.status,
          isLateShift: r.isLateShift,
          sanctionSeverity: r.sanctionSeverity,
          safeWayTip: r.safeWayTip,
          validatedBy: r.validatedBy,
          validatedAt: r.validatedAt,
        };
      }),
    };
  });

  return c.json({ items });
});

reportRoutes.get("/:id/photo", requireAuth(["hsse"]), async (c) => {
  const reportId = c.req.param("id");
  const db = createD1(c.env.DB);

  const row = await db
    .select({
      id: schema.reports.id,
      photoRef: schema.reports.photoRef,
    })
    .from(schema.reports)
    .where(eq(schema.reports.id, reportId))
    .get();

  if (!row) {
    return c.json({ error: "REPORT_NOT_FOUND" }, 404);
  }

  return c.json({
    id: row.id,
    photoRef: row.photoRef,
  });
});

reportRoutes.post("/:id/validate", requireAuth(["hsse"]), async (c) => {
  const targetParam = c.req.param("id");
  const raw = await readJsonBody(c);
  if (!raw || typeof raw !== "object") {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }
  const body = raw as Record<string, unknown>;

  const parsedDecision = ReportDecisionSchema.safeParse(body.decision);
  if (!parsedDecision.success) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }
  const decision = parsedDecision.data;

  const parsedSeverity = parseSanctionSeverity(body.sanctionSeverity);
  if (!parsedSeverity.valid) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }

  if (
    (body.reportedTargetUserId !== undefined &&
      body.reportedTargetUserId !== null &&
      typeof body.reportedTargetUserId !== "string") ||
    (body.safeWayTip !== undefined && body.safeWayTip !== null && typeof body.safeWayTip !== "string")
  ) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }

  const db = createD1(c.env.DB);
  let anchor = await db
    .select()
    .from(schema.reports)
    .where(eq(schema.reports.id, targetParam))
    .get();

  if (!anchor) {
    anchor = await db
      .select()
      .from(schema.reports)
      .where(eq(schema.reports.mergedGroupId, targetParam))
      .get();
  }

  if (!anchor) {
    return c.json({ error: "REPORT_NOT_FOUND" }, 404);
  }

  if (anchor.status !== "pending") {
    return c.json({ error: "ALREADY_VALIDATED" }, 409);
  }

  let reportedTargetUserId: string | null = null;
  if (typeof body.reportedTargetUserId === "string" && body.reportedTargetUserId.trim()) {
    const targetId = body.reportedTargetUserId.trim();
    const targetUser = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(targetUserMatch(targetId))
      .get();
    if (!targetUser) {
      return c.json({ error: "INVALID_TARGET_USER" }, 400);
    }
    reportedTargetUserId = targetUser.id;
  }

  const sanctionSeverity = decision === "valid" ? parsedSeverity.value : null;
  const safeWayTip =
    typeof body.safeWayTip === "string" && body.safeWayTip.trim()
      ? body.safeWayTip.trim()
      : null;

  const groupId = anchor.mergedGroupId;
  const groupReports = groupId
    ? await db
        .select({
          id: schema.reports.id,
          reporterId: schema.reports.reporterId,
          isAnonymous: schema.reports.isAnonymous,
          category: schema.reports.category,
          isLateShift: schema.reports.isLateShift,
          status: schema.reports.status,
        })
        .from(schema.reports)
        .where(eq(schema.reports.mergedGroupId, groupId))
    : [
        {
          id: anchor.id,
          reporterId: anchor.reporterId,
          isAnonymous: anchor.isAnonymous,
          category: anchor.category,
          isLateShift: anchor.isLateShift,
          status: anchor.status,
        },
      ];

  const pendingReports = groupReports.filter((r) => r.status === "pending");
  if (pendingReports.length === 0) {
    return c.json({ error: "ALREADY_VALIDATED" }, 409);
  }

  const calibration = await loadCalibration(db);
  const reviewer = c.get("user");
  const now = new Date();
  const nowIso = now.toISOString();
  const effectiveTargetUserId = reportedTargetUserId ?? anchor.reportedTargetUserId;

  const updateStmt = groupId
    ? c.env.DB.prepare(
        `UPDATE reports
         SET status = ?,
             reported_target_user_id = COALESCE(?, reported_target_user_id),
             sanction_severity = ?,
             safe_way_tip = ?,
             validated_by = ?,
             validated_at = ?
         WHERE merged_group_id = ? AND status = 'pending'`,
      ).bind(
        decision,
        reportedTargetUserId,
        sanctionSeverity,
        safeWayTip,
        reviewer.id,
        nowIso,
        groupId,
      )
    : c.env.DB.prepare(
        `UPDATE reports
         SET status = ?,
             reported_target_user_id = COALESCE(?, reported_target_user_id),
             sanction_severity = ?,
             safe_way_tip = ?,
             validated_by = ?,
             validated_at = ?
         WHERE id = ? AND status = 'pending'`,
      ).bind(
        decision,
        reportedTargetUserId,
        sanctionSeverity,
        safeWayTip,
        reviewer.id,
        nowIso,
        anchor.id,
      );

  const statements: D1PreparedStatement[] = [updateStmt];
  if (decision === "valid" && effectiveTargetUserId && anchor.category !== "near_miss") {
    // The linked report supplies the sanction's issuance time.
    const [history] = await db.select({ total: count() })
      .from(schema.sanctions)
      .innerJoin(schema.reports, eq(schema.reports.id, schema.sanctions.reportId))
      .where(and(
        eq(schema.sanctions.userId, effectiveTargetUserId),
        ne(schema.sanctions.status, "revoked"),
        gte(schema.reports.validatedAt, new Date(now.getTime() - 90 * DAY_MS).toISOString()),
      ));
    const severity = sanctionSeverity ?? "light";
    const { level, blockDays, pointDelta } = suggestSanctionLevel(severity, history.total, calibration);
    const sanctionId = crypto.randomUUID();
    const blockedUntil = blockDays ? new Date(now.getTime() + blockDays * DAY_MS).toISOString() : null;
    statements.push(
      // The insert immediately follows the report update and only runs for the winning validation.
      c.env.DB.prepare(
        `INSERT INTO sanctions (id, user_id, report_id, severity, level, block_days, blocked_until)
         SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() > 0`,
      ).bind(sanctionId, effectiveTargetUserId, anchor.id, severity, level, blockDays, blockedUntil),
      c.env.DB.prepare(
        `INSERT INTO point_ledger (id, user_id, source_type, source_id, delta, occurred_at)
         SELECT ?, user_id, 'violation', id, ?, ? FROM sanctions WHERE id = ?`,
      ).bind(crypto.randomUUID(), pointDelta, nowIso, sanctionId),
    );
    if (level === "3_temp_block") {
      statements.push(c.env.DB.prepare(
        `UPDATE users SET access_status = 'blocked'
         WHERE id = (SELECT user_id FROM sanctions WHERE id = ?)`,
      ).bind(sanctionId));
    }
  }
  const pointsAwarded: Array<{ reportId: string; userId: string; delta: number }> = [];

  for (const report of pendingReports) {
    if (report.isAnonymous || !report.reporterId) {
      continue;
    }
    if (decision === "fake" && report.category === "near_miss") {
      continue;
    }

    const delta = computeReportPoints(decision, report.isLateShift, calibration);
    if (delta === 0) {
      continue;
    }

    const sourceType = decision === "fake" ? "fake_report" : "report";
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO point_ledger (id, user_id, source_type, source_id, delta, occurred_at)
         SELECT ?, ?, ?, ?, ?, ?
         WHERE EXISTS (
           SELECT 1 FROM reports
           WHERE id = ? AND status = ? AND validated_by = ? AND validated_at = ?
         )
         AND NOT EXISTS (
           SELECT 1 FROM point_ledger
           WHERE user_id = ? AND source_type IN ('report', 'fake_report') AND source_id = ?
         )`,
      ).bind(
        crypto.randomUUID(),
        report.reporterId,
        sourceType,
        report.id,
        delta,
        nowIso,
        report.id,
        decision,
        reviewer.id,
        nowIso,
        report.reporterId,
        report.id,
      ),
    );
    pointsAwarded.push({
      reportId: report.id,
      userId: report.reporterId,
      delta,
    });
  }

  const [updateResult] = await c.env.DB.batch(statements);
  const updatedCount = updateResult.meta?.changes ?? 0;
  if (updatedCount === 0) {
    return c.json({ error: "ALREADY_VALIDATED" }, 409);
  }

  return c.json({
    validated: true,
    mergedGroupId: groupId,
    decision,
    updatedCount,
    validatedBy: reviewer.id,
    validatedAt: nowIso,
    pointsAwarded,
  });
});
