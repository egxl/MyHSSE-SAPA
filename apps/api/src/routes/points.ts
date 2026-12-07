import {
  CalibrationConfigSchema,
  computeRolling90dPoints,
  DEFAULT_CALIBRATION,
  resolveTier,
} from "@sapa/shared";
import { and, between, count, countDistinct, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { createD1, schema } from "../db";
import { requireAuth, type AuthEnv } from "../middleware/auth";

const DAY_MS = 24 * 60 * 60 * 1000;
const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;
const { companies, users, pointLedger, inductionSessions, reports } = schema;

export function startOfJakartaDay(now: Date): string {
  return new Date(
    Math.floor((now.getTime() + JAKARTA_OFFSET_MS) / DAY_MS) * DAY_MS - JAKARTA_OFFSET_MS,
  ).toISOString();
}

function pointWindows(now: Date) {
  return {
    nowIso: now.toISOString(),
    rollingStart: new Date(now.getTime() - 90 * DAY_MS).toISOString(),
    todayStart: startOfJakartaDay(now),
  };
}

export async function loadCalibration(db: ReturnType<typeof createD1>) {
  const row = await db.select({ valueJson: schema.calibrationConfig.valueJson })
    .from(schema.calibrationConfig).where(eq(schema.calibrationConfig.key, "default")).get();
  if (row) {
    try {
      const parsed = CalibrationConfigSchema.safeParse(JSON.parse(row.valueJson));
      if (parsed.success) return parsed.data;
    } catch {
      return DEFAULT_CALIBRATION;
    }
  }
  return DEFAULT_CALIBRATION;
}

export const pointsRoutes = new Hono<AuthEnv>();

pointsRoutes.get("/me", requireAuth(), async (c) => {
  const db = createD1(c.env.DB);
  const userId = c.get("user").id;
  const now = new Date();
  const { nowIso, rollingStart, todayStart } = pointWindows(now);
  const [calibration, entries, session, recentReports] = await Promise.all([
    loadCalibration(db),
    db.select({
      delta: pointLedger.delta, occurredAt: pointLedger.occurredAt,
      sourceType: pointLedger.sourceType, sourceId: pointLedger.sourceId,
    }).from(pointLedger).where(and(
      eq(pointLedger.userId, userId), between(pointLedger.occurredAt, rollingStart, nowIso),
    )),
    db.select({
      id: inductionSessions.id,
      status: inductionSessions.status,
      focusMissionFailedReason: inductionSessions.focusMissionFailedReason,
    }).from(inductionSessions).where(and(
      eq(inductionSessions.userId, userId),
      between(inductionSessions.activatedAt, todayStart, nowIso),
    )).orderBy(desc(inductionSessions.activatedAt)).get(),
    db.select({
      id: reports.id, category: reports.category, status: reports.status,
      incidentTime: reports.incidentTime,
    }).from(reports).where(and(
      eq(reports.reporterId, userId), between(reports.incidentTime, todayStart, nowIso),
    )).orderBy(desc(reports.incidentTime)),
  ]);

  const points90d = computeRolling90dPoints(entries, now);
  const tier = resolveTier(points90d, calibration.tiers);
  const next = ([
    ["Silver", calibration.tiers.silver],
    ["Gold", calibration.tiers.gold],
    ["Platinum", calibration.tiers.platinum],
  ] as const).find(([, threshold]) => points90d < threshold);
  const focusPassed = session && entries.some(
    (entry) => entry.sourceType === "focus_mission" && entry.sourceId === session.id,
  );
  const focusFailed = session && (session.focusMissionFailedReason || session.status === "expired");

  return c.json({
    points90d,
    tier,
    nextTier: next?.[0] ?? null,
    pointsToNextTier: next ? next[1] - points90d : 0,
    todayMissions: {
      inductionDone: Boolean(session && session.status !== "in_progress"),
      focusMissionStatus: focusPassed ? "passed" : focusFailed ? "failed" : "pending",
      recentReports,
    },
  });
});

pointsRoutes.get("/leaderboard", requireAuth(), async (c) => {
  const db = createD1(c.env.DB);
  const now = new Date();
  const { nowIso, rollingStart, todayStart } = pointWindows(now);
  const [calibration, workers, companyRows, entries, inductionCounts, reportCounts] = await Promise.all([
    loadCalibration(db),
    db.select({
      userId: users.id, name: users.name, workerType: users.workerType,
      companyId: users.companyId, companyName: companies.name,
    }).from(users).leftJoin(companies, eq(companies.id, users.companyId))
      .where(eq(users.role, "worker")),
    db.select().from(companies),
    db.select({
      userId: pointLedger.userId, delta: pointLedger.delta, occurredAt: pointLedger.occurredAt,
    }).from(pointLedger).innerJoin(users, eq(users.id, pointLedger.userId)).where(and(
      eq(users.role, "worker"), between(pointLedger.occurredAt, rollingStart, nowIso),
    )),
    db.select({
      companyId: users.companyId, total: countDistinct(inductionSessions.userId),
    }).from(inductionSessions).innerJoin(users, eq(users.id, inductionSessions.userId))
      .where(and(eq(users.role, "worker"), between(inductionSessions.activatedAt, todayStart, nowIso)))
      .groupBy(users.companyId),
    db.select({ companyId: users.companyId, total: count() })
      .from(reports).innerJoin(users, eq(users.id, reports.reporterId))
      .where(and(eq(users.role, "worker"), eq(reports.status, "valid"),
        between(reports.validatedAt, rollingStart, nowIso)))
      .groupBy(users.companyId),
  ]);

  const entriesByWorker = new Map<string, typeof entries>();
  for (const entry of entries) {
    const workerEntries = entriesByWorker.get(entry.userId);
    if (workerEntries) workerEntries.push(entry);
    else entriesByWorker.set(entry.userId, [entry]);
  }

  const scoresByCompany = new Map<string, { points: number; workers: number }>();
  const individual = workers.map(({ companyId, ...worker }) => {
    const points90d = computeRolling90dPoints(entriesByWorker.get(worker.userId) ?? [], now);
    if (companyId) {
      const score = scoresByCompany.get(companyId) ?? { points: 0, workers: 0 };
      score.points += points90d;
      score.workers++;
      scoresByCompany.set(companyId, score);
    }
    return { ...worker, points90d, tier: resolveTier(points90d, calibration.tiers) };
  }).sort((a, b) => b.points90d - a.points90d || a.userId.localeCompare(b.userId));

  const inductionsByCompany = new Map(inductionCounts.map((row) => [row.companyId, row.total]));
  const reportsByCompany = new Map(reportCounts.map((row) => [row.companyId, row.total]));
  const companyLeaderboard = companyRows.map(({ id: companyId, name, type, workerCount }) => {
    const score = scoresByCompany.get(companyId);
    const avgPoints90d = score ? score.points / score.workers : 0;
    const headcount = Math.max(workerCount, score?.workers ?? 0);
    const inductionPct = headcount ? 100 * (inductionsByCompany.get(companyId) ?? 0) / headcount : 0;
    return {
      companyId, name, type, workerCount, inductionPct, avgPoints90d,
      validReportsCount: reportsByCompany.get(companyId) ?? 0,
      tier: resolveTier(avgPoints90d, calibration.tiers),
      needsCsmsCoaching: inductionPct < calibration.csmsInductionMinPct,
    };
  }).sort((a, b) => b.avgPoints90d - a.avgPoints90d || a.companyId.localeCompare(b.companyId));

  return c.json({ individual, companies: companyLeaderboard });
});
