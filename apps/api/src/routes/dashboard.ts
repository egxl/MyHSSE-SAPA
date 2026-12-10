import { and, between, count, desc, eq, gt, lte, max, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { createD1, schema } from "../db";
import { requireAuth, type AuthEnv } from "../middleware/auth";
import { startOfJakartaDay } from "./points";

const {
  appeals, incidents90d, inductionModules, inductionSessions, ppeChecks,
  reports, stopWorkEvents, users, zonePresence, zones,
} = schema;
const DAY_MS = 24 * 60 * 60 * 1000;
const TREND_DAYS = 7;

function percent(passed: number, total: number): number {
  return total === 0 ? 0 : Math.round(passed * 100 / total);
}

export const dashboardRoutes = new Hono<AuthEnv>();

dashboardRoutes.get("/overview", requireAuth(["gate", "hsse", "safety_committee"]), async (c) => {
  const db = createD1(c.env.DB);
  const now = new Date();
  const nowIso = now.toISOString();
  const today = startOfJakartaDay(now);
  const cutoff = (days: number) => new Date(now.getTime() - days * DAY_MS).toISOString();
  const sevenDaysAgo = cutoff(7);
  const thirtyDaysAgo = cutoff(30);
  const sixtyDaysAgo = cutoff(60);

  const activeWorkers = db.select({
    userId: inductionSessions.userId,
    activatedAt: max(inductionSessions.activatedAt).as("active_since"),
  }).from(inductionSessions)
    .innerJoin(users, eq(users.id, inductionSessions.userId))
    .where(and(
      eq(users.role, "worker"), eq(inductionSessions.status, "active"),
      lte(inductionSessions.activatedAt, nowIso), gt(inductionSessions.expiresAt, nowIso),
    )).groupBy(inductionSessions.userId).as("active_workers");

  // Group each active worker under their latest ping during this induction session. The outer
  // columns are written out with their alias: drizzle renders `${activeWorkers.userId}` as a bare
  // "user_id", which here resolves to zone_presence.user_id and matched every worker's pings.
  const latestPresence = db.select({
    zoneId: sql<string | null>`(
      select ${zonePresence.zoneId} from ${zonePresence}
      where ${zonePresence.userId} = "active_workers"."user_id"
        and ${zonePresence.recordedAt} between "active_workers"."active_since" and ${nowIso}
      order by ${zonePresence.recordedAt} desc, ${zonePresence.id} desc
      limit 1
    )`.as("latest_zone_id"),
  }).from(activeWorkers).as("latest_presence");

  const trendStart = new Date(Date.parse(today) - (TREND_DAYS - 1) * DAY_MS).toISOString();

  const [zoneRows, presence, [ppe], [induction], [pending], [stopWork], [openAppeals],
    [blocked], reportGroups, incidentChronologies90d, modules,
    trendPpe, trendInductions, trendReports, trendStopWork] = await db.batch([
    db.select({ zoneId: zones.id, code: zones.code, name: zones.name, isToolZone: zones.isToolZone })
      .from(zones).orderBy(zones.code),
    db.select({ zoneId: latestPresence.zoneId, workers: count() })
      .from(latestPresence).groupBy(({ zoneId }) => zoneId),
    db.select({
      total: count(),
      passed: sql<number>`count(case when ${ppeChecks.aiOutcome} = 'passed'
        or ${ppeChecks.gateDecision} = 'approved' then 1 end)`,
    }).from(ppeChecks).where(between(ppeChecks.createdAt, today, nowIso)),
    db.select({
      total: sql<number>`count(distinct ${inductionSessions.userId})`,
      passed: sql<number>`count(distinct case when
        ${inductionSessions.activatedAt} between ${today} and ${nowIso}
        then ${inductionSessions.userId} end)`,
    }).from(inductionSessions).innerJoin(users, eq(users.id, inductionSessions.userId))
      .leftJoin(ppeChecks, eq(ppeChecks.id, inductionSessions.ppeCheckId))
      .where(and(eq(users.role, "worker"), or(
        between(inductionSessions.activatedAt, today, nowIso),
        and(eq(inductionSessions.status, "in_progress"), between(ppeChecks.createdAt, today, nowIso)),
      ))),
    db.select({ total: count() }).from(reports).where(eq(reports.status, "pending")),
    db.select({ total: count() }).from(stopWorkEvents).where(eq(stopWorkEvents.status, "active")),
    db.select({ total: count() }).from(appeals).where(or(
      eq(appeals.hsseDecision, "pending"),
      and(eq(appeals.hsseDecision, "escalated"), eq(appeals.scDecision, "pending")),
    )),
    db.select({ total: count() }).from(users).where(eq(users.accessStatus, "blocked")),
    db.select({
      zoneId: reports.zoneId,
      category: reports.category,
      reports7d: sql<number>`count(case when ${reports.incidentTime} >= ${sevenDaysAgo} then 1 end)`.as("reports_7d"),
      reports30d: sql<number>`count(case when ${reports.incidentTime} >= ${thirtyDaysAgo} then 1 end)`.as("reports_30d"),
      previous30d: sql<number>`count(case when ${reports.incidentTime} < ${thirtyDaysAgo} then 1 end)`.as("previous_30d"),
    }).from(reports).where(and(
      eq(reports.status, "valid"), between(reports.incidentTime, sixtyDaysAgo, nowIso),
    )).groupBy(reports.zoneId, reports.category).orderBy(reports.zoneId, reports.category),
    db.select({
      id: incidents90d.id, zoneId: incidents90d.zoneId, zoneName: zones.name,
      occurredAt: incidents90d.occurredAt, summary: incidents90d.summary, chronology: incidents90d.chronology,
    }).from(incidents90d).innerJoin(zones, eq(zones.id, incidents90d.zoneId))
      .where(between(incidents90d.occurredAt, cutoff(90), nowIso))
      .orderBy(desc(incidents90d.occurredAt), incidents90d.id),
    db.select().from(inductionModules).orderBy(desc(inductionModules.scheduledForDate), inductionModules.id),
    db.select({
      userId: ppeChecks.userId, createdAt: ppeChecks.createdAt,
      aiOutcome: ppeChecks.aiOutcome, gateDecision: ppeChecks.gateDecision,
    }).from(ppeChecks).where(between(ppeChecks.createdAt, trendStart, nowIso)),
    db.select({ userId: inductionSessions.userId, activatedAt: inductionSessions.activatedAt })
      .from(inductionSessions).innerJoin(users, eq(users.id, inductionSessions.userId))
      .where(and(eq(users.role, "worker"), between(inductionSessions.activatedAt, trendStart, nowIso))),
    db.select({ incidentTime: reports.incidentTime }).from(reports)
      .where(between(reports.incidentTime, trendStart, nowIso)),
    db.select({ createdAt: stopWorkEvents.createdAt }).from(stopWorkEvents)
      .where(between(stopWorkEvents.createdAt, trendStart, nowIso)),
  ]);

  // Daily series for the KPI sparklines, oldest first, ending today (Jakarta days).
  const dayIndex = (timestamp: string | null) => {
    if (!timestamp) return -1;
    const index = Math.floor((Date.parse(timestamp) - Date.parse(trendStart)) / DAY_MS);
    return index >= 0 && index < TREND_DAYS ? index : -1;
  };
  const ppeTotals = Array.from({ length: TREND_DAYS }, () => ({ total: 0, passed: 0 }));
  const attempted = Array.from({ length: TREND_DAYS }, () => new Set<string>());
  const inducted = Array.from({ length: TREND_DAYS }, () => new Set<string>());
  const reportCounts = new Array<number>(TREND_DAYS).fill(0);
  const stopWorkCounts = new Array<number>(TREND_DAYS).fill(0);
  for (const check of trendPpe) {
    const index = dayIndex(check.createdAt);
    if (index < 0) continue;
    ppeTotals[index].total++;
    if (check.aiOutcome === "passed" || check.gateDecision === "approved") ppeTotals[index].passed++;
    attempted[index].add(check.userId);
  }
  for (const session of trendInductions) {
    const index = dayIndex(session.activatedAt);
    if (index >= 0) inducted[index].add(session.userId);
  }
  for (const report of trendReports) {
    const index = dayIndex(report.incidentTime);
    if (index >= 0) reportCounts[index]++;
  }
  for (const event of trendStopWork) {
    const index = dayIndex(event.createdAt);
    if (index >= 0) stopWorkCounts[index]++;
  }
  const trends7d = {
    days: Array.from({ length: TREND_DAYS }, (_, index) =>
      new Date(Date.parse(trendStart) + index * DAY_MS).toISOString()),
    ppePassPct: ppeTotals.map(({ passed, total }) => percent(passed, total)),
    // Share of workers who did a PPE check that day and finished induction.
    inductionPct: inducted.map((doneUsers, index) =>
      percent(doneUsers.size, new Set([...attempted[index], ...doneUsers]).size)),
    reports: reportCounts,
    stopWork: stopWorkCounts,
  };

  const density = new Map(presence.map(({ zoneId, workers }) => [zoneId, workers]));
  const byZone = new Map(zoneRows.map((zone) => [zone.zoneId, {
    ...zone, density: density.get(zone.zoneId) ?? 0,
    reports7d: 0, violations30d: 0, nearMisses30d: 0, incidents30d: 0, incidents90d: 0,
    previous30d: 0,
  }]));
  let clusterSuggestion: { zoneId: string; zoneName: string; category: string; reportCount: number } | null = null;
  for (const group of reportGroups) {
    const zone = byZone.get(group.zoneId);
    if (!zone) continue;
    zone.reports7d += group.reports7d;
    zone.previous30d += group.previous30d;
    if (group.category === "near_miss") {
      zone.nearMisses30d += group.reports30d;
    } else {
      zone.violations30d += group.reports30d;
    }
    if (group.reports7d > (clusterSuggestion?.reportCount ?? 0)) {
      clusterSuggestion = {
        zoneId: zone.zoneId, zoneName: zone.name, category: group.category, reportCount: group.reports7d,
      };
    }
  }
  for (const incident of incidentChronologies90d) {
    const zone = byZone.get(incident.zoneId);
    if (!zone) continue;
    zone.incidents90d++;
    if (incident.occurredAt >= thirtyDaysAgo) {
      zone.incidents30d++;
    } else if (incident.occurredAt >= sixtyDaysAgo) {
      zone.previous30d++;
    }
  }

  const zoneStats = [...byZone.values()];
  const heatmapZones = zoneStats.map(({ zoneId, code, name, isToolZone, density, reports7d, incidents90d }) =>
    ({ zoneId, code, name, isToolZone, density, reports7d, incidents90d }));
  const dangerZones = zoneStats
    .map(({ zoneId, name, violations30d, nearMisses30d, incidents30d, incidents90d, previous30d }) => {
      const current30d = violations30d + nearMisses30d + incidents30d;
      const trend = current30d > previous30d ? "up" : current30d < previous30d ? "down" : "flat";
      return {
        zoneId, zoneName: name, violations30d, nearMisses30d, incidents30d, incidents90d, trend,
        score: violations30d + nearMisses30d + incidents90d,
      };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.zoneId.localeCompare(b.zoneId))
    .map(({ score: _score, ...zone }) => zone);

  return c.json({
    kpis: {
      workersInArea: presence.reduce((total, { workers }) => total + workers, 0),
      ppePassCount: ppe.passed,
      ppePassPct: percent(ppe.passed, ppe.total),
      inductionPassedCount: induction.passed,
      inductionPct: percent(induction.passed, induction.total),
      pendingReports: pending.total,
      activeStopWork: stopWork.total,
      openAppeals: openAppeals.total,
      blockedUsers: blocked.total,
    },
    trends7d,
    heatmapZones,
    dangerZones,
    incidentChronologies90d,
    inductionDrafts: { modules, clusterSuggestion },
  });
});

dashboardRoutes.post("/induction-modules/:id/approve", requireAuth(["hsse"]), async (c) => {
  const db = createD1(c.env.DB);
  const id = c.req.param("id");
  const module = await db.update(inductionModules).set({ status: "approved" })
    .where(and(eq(inductionModules.id, id), eq(inductionModules.status, "draft")))
    .returning().get();
  if (module) return c.json({ module });

  const existing = await db.select({ id: inductionModules.id }).from(inductionModules)
    .where(eq(inductionModules.id, id)).get();
  return existing
    ? c.json({ error: "MODULE_NOT_DRAFT" }, 409)
    : c.json({ error: "MODULE_NOT_FOUND" }, 404);
});
