import { eq } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import * as schema from "./schema";
import { seedDemoDatabase } from "./seed";
import { seedShowcaseData } from "./showcase";

type Db = DrizzleD1Database<typeof schema>;

export const SCENARIO_NAMES = [
  "fresh",
  "induction",
  "gate-review",
  "on-shift",
  "stop-work",
  "appeal",
] as const;
export type ScenarioName = (typeof SCENARIO_NAMES)[number];

export function isScenarioName(value: string): value is ScenarioName {
  return (SCENARIO_NAMES as readonly string[]).includes(value);
}

const JOKO = "user-joko";
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** Joko has passed F1: consent and face verified, but access not active yet. */
async function verifyJoko(db: Db, nowIso: string): Promise<void> {
  await db
    .update(schema.users)
    .set({ uuPdpConsentAt: nowIso, faceVerifiedAt: nowIso, accessStatus: "inactive" })
    .where(eq(schema.users.id, JOKO));
}

async function insertJokoPpe(db: Db, outcome: "passed" | "review", nowMs: number): Promise<void> {
  await db.insert(schema.ppeChecks).values({
    id: "scenario-ppe-joko",
    userId: JOKO,
    selfiePhotoRef: null,
    bootsPhotoRef: null,
    faceScore: 0.92,
    helmetScore: outcome === "review" ? 0.62 : 0.91,
    vestScore: outcome === "review" ? 0.58 : 0.9,
    bootsScore: 0.85,
    checklistJson: JSON.stringify({ face: true, helmet: true, vest: true, boots: true }),
    declarationAccepted: true,
    aiOutcome: outcome,
    gateReviewerId: null,
    gateDecision: null,
    reviewedAt: null,
    createdAt: new Date(nowMs - 60 * 1000).toISOString(),
  });
}

async function putJokoOnShift(db: Db, nowMs: number): Promise<void> {
  const nowIso = new Date(nowMs).toISOString();
  const activatedIso = new Date(nowMs - 10 * MINUTE_MS).toISOString();
  await verifyJoko(db, nowIso);
  await db.update(schema.users).set({ accessStatus: "active" }).where(eq(schema.users.id, JOKO));
  await insertJokoPpe(db, "passed", nowMs - 12 * MINUTE_MS);
  await db.insert(schema.inductionSessions).values({
    id: "scenario-ind-joko",
    userId: JOKO,
    zoneId: "zone-gate-1",
    ppeCheckId: "scenario-ppe-joko",
    weatherBriefingAckAt: activatedIso,
    videoCompletedAt: activatedIso,
    quizScore: 3,
    status: "active",
    activatedAt: activatedIso,
    expiresAt: new Date(nowMs + DAY_MS).toISOString(),
    exitedAt: null,
    focusMissionFailedReason: null,
  });
  await db.insert(schema.pointLedger).values({
    id: "scenario-pl-joko-induction",
    userId: JOKO,
    sourceType: "induction",
    sourceId: "scenario-ind-joko",
    delta: 10,
    occurredAt: activatedIso,
  });
  await db.insert(schema.zonePresence).values({
    id: "scenario-zp-joko",
    userId: JOKO,
    zoneId: "zone-lapangan-c",
    recordedAt: new Date(nowMs - 20 * 1000).toISOString(),
  });
}

/**
 * Resets to the deterministic showcase, then adds a few rows for the chosen demo moment.
 * Scenarios only add rows after the showcase, so showcase KPIs stay as they are for `fresh`.
 */
export async function applyScenario(db: Db, name: ScenarioName, now: Date = new Date()): Promise<void> {
  await seedDemoDatabase(db);
  await seedShowcaseData(db, now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  switch (name) {
    case "fresh":
    case "induction":
      // Joko is unverified straight after the seed: F1 is ready to start.
      return;
    case "gate-review":
      await verifyJoko(db, nowIso);
      await insertJokoPpe(db, "review", nowMs);
      await db.insert(schema.inductionSessions).values({
        id: "scenario-ind-joko",
        userId: JOKO,
        zoneId: null,
        ppeCheckId: "scenario-ppe-joko",
        status: "in_progress",
      });
      return;
    case "on-shift":
      await putJokoOnShift(db, nowMs);
      return;
    case "stop-work":
      await putJokoOnShift(db, nowMs);
      await db.insert(schema.stopWorkEvents).values({
        id: "scenario-stop-work-joko",
        clientId: "scenario-stop-work-joko",
        reporterId: JOKO,
        zoneId: "zone-blok-c3",
        hazardType: "unstable_load",
        gpsDetected: true,
        status: "active",
        createdAt: nowIso,
      });
      return;
    case "appeal":
      await db.insert(schema.appeals).values({
        id: "scenario-appeal-andi",
        sanctionId: "sanction-showcase-andi",
        userId: "user-andi",
        reason: "Headset saya terhubung otomatis saat melewati zona alat; saya langsung melepasnya begitu diingatkan.",
        evidencePhotoRef: null,
        witnessNote: "Rekan satu regu melihat saya melepas headset.",
        deadlineAt: new Date(nowMs + 66 * 60 * MINUTE_MS).toISOString(),
        hsseDecision: "pending",
        scDecision: "pending",
        decidedAt: null,
      });
      await db
        .update(schema.sanctions)
        .set({ status: "appealed" })
        .where(eq(schema.sanctions.id, "sanction-showcase-andi"));
      return;
  }
}
