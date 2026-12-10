import type { DrizzleD1Database } from "drizzle-orm/d1";
import * as schema from "./schema";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Layers presentation-only demo data on top of `seedDemoDatabase`.
 *
 * Kept separate from the base seed because the API tests assert on the base seed's exact rows
 * (for example "the first sanction" or "no sanctions"). Only `/api/sim/reset` calls this.
 */
export async function seedShowcaseData(
  db: DrizzleD1Database<typeof schema>,
  now: Date = new Date(),
): Promise<void> {
  const incidentAt = new Date(now.getTime() - 26 * HOUR_MS).toISOString();
  const validatedAt = new Date(now.getTime() - 24 * HOUR_MS).toISOString();
  const blockedUntil = new Date(now.getTime() + 2 * DAY_MS).toISOString();

  await db.batch([
    // Andi is seeded as blocked; give the block a validated report and an active sanction
    // so his screen shows the reason and the appeal flow can be demonstrated live.
    db.insert(schema.reports).values({
      id: "report-showcase-andi-phone",
      clientId: "showcase-andi-phone",
      reporterId: "user-gate-01",
      isAnonymous: false,
      reportedTargetUserId: "user-andi",
      incidentTime: incidentAt,
      zoneId: "zone-blok-c3",
      category: "phone_headset",
      description: "Memakai HP sambil mengemudi truk di jalur RTG Blok C3.",
      photoRef: null,
      mergedGroupId: null,
      status: "valid",
      isLateShift: false,
      sanctionSeverity: "medium",
      safeWayTip: "Hentikan kendaraan di area aman sebelum memakai HP.",
      validatedBy: "user-hsse-01",
      validatedAt,
    }),
    db.insert(schema.sanctions).values({
      id: "sanction-showcase-andi",
      userId: "user-andi",
      reportId: "report-showcase-andi-phone",
      severity: "medium",
      level: "3_temp_block",
      blockDays: 3,
      blockedUntil,
      status: "active",
    }),
  ]);
}
