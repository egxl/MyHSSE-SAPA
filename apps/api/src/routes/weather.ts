import { selectWeatherTemplate, WeatherTemplateKeySchema } from "@sapa/shared";
import { and, between, count, desc, eq, isNotNull, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { createD1, schema } from "../db";
import { requireAuth, type AuthEnv } from "../middleware/auth";
import { loadCalibration, startOfJakartaDay } from "./points";

const DAY_MS = 24 * 60 * 60 * 1000;
const { weatherSnapshots, weatherNotes, reports, incidents90d, zones } = schema;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonemptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isMeasurement(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function decodeJson(raw: string | null): unknown {
  try {
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function presentNote(note: typeof weatherNotes.$inferSelect) {
  const precautions = decodeJson(note.precautionsJson);
  return {
    id: note.id,
    templateKey: note.templateKey,
    meaningText: note.meaningText,
    precautions: Array.isArray(precautions) ? precautions.filter(isNonemptyString) : [],
    quizQuestion: decodeJson(note.quizQuestionJson),
    publishedAt: note.publishedAt,
  };
}

async function fetchSnapshot(
  url: string | undefined,
  fetchedAt: string,
): Promise<typeof weatherSnapshots.$inferSelect | null> {
  if (!url) return null;

  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2500) });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    if (!isRecord(data)) return null;

    const { windKnots, gustKnots, windDir, condition, waveMeters, visibilityKm } = data;
    if (!isMeasurement(windKnots) || !isMeasurement(gustKnots) ||
        !isNonemptyString(windDir) || !isNonemptyString(condition) ||
        !isMeasurement(waveMeters) || !isMeasurement(visibilityKm)) return null;

    return {
      id: crypto.randomUUID(), source: "bmkg", windKnots, gustKnots,
      windDir, condition, waveMeters, visibilityKm, fetchedAt,
    };
  } catch {
    return null;
  }
}

export async function getActiveWeatherNote(db: ReturnType<typeof createD1>, now: Date) {
  const note = await db.select().from(weatherNotes).where(and(
    eq(weatherNotes.isDraft, false), isNotNull(weatherNotes.publishedAt),
    or(
      eq(weatherNotes.templateKey, "general_fallback"),
      between(weatherNotes.publishedAt, startOfJakartaDay(now), now.toISOString()),
    ),
  )).orderBy(sql`case when ${weatherNotes.templateKey} = 'general_fallback' then 1 else 0 end`,
    desc(weatherNotes.publishedAt), desc(weatherNotes.id)).get();
  return note ? presentNote(note) : null;
}

export async function getCurrentWeather(db: ReturnType<typeof createD1>, url: string | undefined, now: Date) {
  const [snapshot, activeNote] = await Promise.all([
    fetchSnapshot(url, now.toISOString()).then(async (live) =>
      live ?? await db.select().from(weatherSnapshots).orderBy(desc(weatherSnapshots.fetchedAt)).get() ?? null,
    ),
    getActiveWeatherNote(db, now),
  ]);
  return { snapshot, activeNote, isGeneralFallback: !activeNote || activeNote.templateKey === "general_fallback" };
}

export const weatherRoutes = new Hono<AuthEnv>();

weatherRoutes.get("/info-k3", requireAuth(), async (c) => {
  const db = createD1(c.env.DB);
  const now = new Date();
  const nowIso = now.toISOString();
  const cutoff = (days: number) => new Date(now.getTime() - days * DAY_MS).toISOString();
  const thirtyDaysAgo = cutoff(30);

  const [weather, calibration, violations7d, incidentCounts, reportCounts, zoneRows] = await Promise.all([
    getCurrentWeather(db, c.env.BMKG_FORECAST_URL, now),
    loadCalibration(db),
    db.select({
      id: reports.id, zoneId: reports.zoneId, zoneName: zones.name,
      category: reports.category, incidentTime: reports.incidentTime,
      safeWayTip: reports.safeWayTip, validatedAt: reports.validatedAt,
    }).from(reports).innerJoin(zones, eq(zones.id, reports.zoneId))
      .where(and(eq(reports.status, "valid"), between(reports.incidentTime, cutoff(7), nowIso)))
      .orderBy(desc(reports.incidentTime), desc(reports.id)),
    db.select({
      zoneId: incidents90d.zoneId,
      incidents30d: sql<number>`sum(case when ${incidents90d.occurredAt} >= ${thirtyDaysAgo} then 1 else 0 end)`,
      incidents90d: count(),
    }).from(incidents90d).where(between(incidents90d.occurredAt, cutoff(90), nowIso))
      .groupBy(incidents90d.zoneId),
    db.select({
      zoneId: reports.zoneId,
      violations30d: sql<number>`sum(case when ${reports.category} <> 'near_miss' then 1 else 0 end)`,
      nearMisses30d: sql<number>`sum(case when ${reports.category} = 'near_miss' then 1 else 0 end)`,
    }).from(reports).where(and(eq(reports.status, "valid"), between(reports.incidentTime, thirtyDaysAgo, nowIso)))
      .groupBy(reports.zoneId),
    db.select({ zoneId: zones.id, zoneName: zones.name }).from(zones),
  ]);

  const incidentsByZone = new Map(incidentCounts.map((row) => [row.zoneId, row]));
  const reportsByZone = new Map(reportCounts.map((row) => [row.zoneId, row]));
  const dangerZones = zoneRows
    .filter(({ zoneId }) => incidentsByZone.has(zoneId) || reportsByZone.has(zoneId))
    .map((zone) => {
      const incidents = incidentsByZone.get(zone.zoneId);
      const counts = reportsByZone.get(zone.zoneId);
      return {
        ...zone, incidents30d: incidents?.incidents30d ?? 0, incidents90d: incidents?.incidents90d ?? 0,
        violations30d: counts?.violations30d ?? 0, nearMisses30d: counts?.nearMisses30d ?? 0,
      };
    })
    .sort((a, b) =>
      (b.violations30d + b.nearMisses30d + b.incidents90d) -
      (a.violations30d + a.nearMisses30d + a.incidents90d) || a.zoneId.localeCompare(b.zoneId),
    );

  return c.json({
    ...weather,
    suggestedTemplate: weather.snapshot
      ? selectWeatherTemplate(weather.snapshot, calibration.gustKnotsAlert)
      : "general_fallback",
    violations7d,
    dangerZones,
  });
});

weatherRoutes.post("/notes", requireAuth(["hsse"]), async (c) => {
  const body: unknown = await c.req.json().catch(() => null);
  if (!isRecord(body)) return c.json({ error: "INVALID_INPUT" }, 400);

  const templateKey = WeatherTemplateKeySchema.safeParse(body.templateKey);
  const { meaningText, precautions, quizQuestion } = body;
  if (!templateKey.success || !isNonemptyString(meaningText) ||
      !Array.isArray(precautions) || precautions.length === 0 || !precautions.every(isNonemptyString) ||
      (quizQuestion != null && !isRecord(quizQuestion))) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }

  const note = {
    id: crypto.randomUUID(),
    templateKey: templateKey.data,
    meaningText: meaningText.trim(),
    precautionsJson: JSON.stringify(precautions.map((item) => item.trim())),
    quizQuestionJson: quizQuestion == null ? null : JSON.stringify(quizQuestion),
    isDraft: false,
    publishedBy: c.get("user").id,
    publishedAt: new Date().toISOString(),
  };
  const db = createD1(c.env.DB);
  await db.insert(weatherNotes).values(note);
  return c.json({ note: presentNote(note) }, 201);
});
