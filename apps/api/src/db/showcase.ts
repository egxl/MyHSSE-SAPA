import { eq, getTableColumns } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { hashPin, DEMO_DEFAULT_PIN } from "./seed";
import * as schema from "./schema";

/*
 * Presentation-only demo data, layered on top of `seedDemoDatabase` by `/api/sim/reset`.
 *
 * Kept out of the base seed because the API tests assert on the base seed's exact rows.
 * The three scripted actors keep their starting states (Joko unverified -> F1, Budi ready for F2a,
 * Andi blocked); everything else here exists so the dashboard and leaderboards look like a
 * working terminal: ~40 workers, today's inductions and PPE checks, a week of history, open
 * queues for Gate / HSSE / Safety Committee, and 90 days of points.
 *
 * Output is deterministic for a given `now` (fixed PRNG seed), so rehearsals look the same.
 */

type Db = DrizzleD1Database<typeof schema>;

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const JAKARTA_OFFSET_MS = 7 * HOUR_MS;
/** D1 rejects statements with more than 100 bound parameters. */
const MAX_BOUND_PARAMS = 99;
const STATEMENTS_PER_BATCH = 40;

type CompanyId = "comp-tkbm-1" | "comp-pbm-a" | "comp-angkutan-b" | "comp-pbm-b" | "comp-vendor-c";

/** Today's state for a generated worker. */
type TodayState = "active" | "quiz" | "review" | "incomplete" | "none";

interface CompanyPlan {
  id: CompanyId;
  workerType: string;
  names: string[];
  /** Today's state per generated worker, same order as `names`. */
  today: TodayState[];
}

// Induction rates per company are chosen so Angkutan B, PBM B and the welding vendor fall under
// the 70% CSMS line, while the two big employers pass.
const COMPANY_PLANS: CompanyPlan[] = [
  {
    id: "comp-tkbm-1",
    workerType: "TKBM",
    names: [
      "Agus Setiawan", "Bambang Prasetyo", "Dedi Kurniawan", "Eko Saputra", "Fajar Nugroho",
      "Hendra Gunawan", "Imam Santoso", "Joni Iskandar", "Kurniawan Hadi", "Lukman Hakim",
      "Muhammad Rizki", "Nanang Suryadi",
    ],
    today: ["active", "active", "active", "active", "active", "active", "active", "active", "active", "active", "active", "quiz"],
  },
  {
    id: "comp-pbm-a",
    workerType: "PBM",
    names: [
      "Oki Setiawan", "Putu Ardana", "Rahmat Hidayat", "Sigit Purnomo", "Teguh Santoso",
      "Udin Saepudin", "Wahyu Pratama", "Yusuf Maulana", "Zainal Arifin",
    ],
    today: ["active", "active", "active", "active", "active", "active", "active", "active", "review"],
  },
  {
    id: "comp-angkutan-b",
    workerType: "Sopir Truk",
    names: ["Ahmad Fauzi", "Bayu Anggara", "Cahyo Wibowo", "Dimas Aditya", "Edi Susanto", "Ferry Hermawan", "Gilang Ramadhan"],
    today: ["active", "active", "active", "active", "quiz", "incomplete", "quiz"],
  },
  {
    id: "comp-pbm-b",
    workerType: "PBM",
    names: ["Hari Sulistyo", "Irfan Maulana", "Jaka Permana", "Komang Wirawan", "Lutfi Hakim", "Made Sudarsana"],
    today: ["active", "active", "active", "active", "review", "quiz"],
  },
  {
    id: "comp-vendor-c",
    workerType: "Vendor Las",
    names: ["Nur Hidayat", "Rudi Hartawan", "Slamet Riyanto", "Taufik Hidayatullah"],
    today: ["active", "incomplete", "quiz", "none"],
  },
];

// Weights make Lapangan C and Blok C3 the hot spots, matching the active induction module's
// "Kluster laporan area Lapangan C & Blok C3".
const ZONE_WEIGHTS: Array<[string, number]> = [
  ["zone-lapangan-c", 6], ["zone-blok-c3", 6], ["zone-blok-c2", 2], ["zone-lapangan-b", 2],
  ["zone-dermaga-a", 2], ["zone-dermaga-b", 2], ["zone-dermaga-c", 1], ["zone-lapangan-a", 1],
  ["zone-blok-c1", 1], ["zone-gate-1", 1], ["zone-gate-2", 1],
];
// Where people stand right now (density), weighted the same way plus the gates and rest area.
const PRESENCE_WEIGHTS: Array<[string, number]> = [...ZONE_WEIGHTS, ["zone-istirahat", 2]];
// Live density uses fixed quotas, not draws, so Lapangan C and Blok C3 are the busiest zones after
// every reset. Hot zones first, so extra workers beyond one full round land there too.
const PRESENCE_SLOTS: string[] = PRESENCE_WEIGHTS.flatMap(([zone, weight]) => Array<string>(weight).fill(zone));
// Older history is spread evenly, so the hot zones trend "up" in the last 30 days.
const OLD_ZONE_WEIGHTS: Array<[string, number]> = ZONE_WEIGHTS.map(([zone]) => [zone, 1]);

type ReportCategory = "ppe_incomplete" | "tool_lane_walk" | "phone_headset" | "near_miss";
const CATEGORY_WEIGHTS: Array<[ReportCategory, number]> = [
  ["ppe_incomplete", 3], ["tool_lane_walk", 3], ["phone_headset", 2], ["near_miss", 2],
];
const REPORT_TEXT: Record<ReportCategory, string[]> = {
  ppe_incomplete: [
    "Pekerja tanpa rompi reflektif di area tumpukan.",
    "Helm tidak dipakai saat lashing kontainer.",
    "Sepatu safety diganti sandal saat istirahat lalu kembali kerja.",
  ],
  tool_lane_walk: [
    "Pekerja berjalan di lajur RTG, bukan jalur pejalan kaki.",
    "Menyeberang di belakang reach stacker yang sedang mundur.",
    "Memotong jalur truk di antara blok kontainer.",
  ],
  phone_headset: [
    "Memakai headset saat melintas dekat RTG.",
    "Sopir memakai HP saat antre bongkar muat.",
    "Menelepon sambil berjalan di dermaga.",
  ],
  near_miss: [
    "Kontainer berayun dekat pekerja saat angin kencang.",
    "Forklift hampir menyenggol pejalan kaki di tikungan blok.",
    "Lantai licin oli di dekat tangga crane, pekerja hampir terpeleset.",
  ],
};
const STOP_WORK_HAZARDS = ["blind_spot", "unstable_load", "severe_weather", "other_life_threat"] as const;

const INCIDENTS: Array<{ zoneId: string; daysAgo: number; summary: string; chronology: string }> = [
  {
    zoneId: "zone-blok-c3",
    daysAgo: 12,
    summary: "Pekerja tersenggol spreader saat lashing di Blok C3",
    chronology:
      "Spreader RTG bergerak saat pekerja masih di sisi kontainer; operator tidak melihat karena titik buta. Luka ringan di bahu, operasi blok dihentikan 40 menit untuk briefing ulang komunikasi radio.",
  },
  {
    zoneId: "zone-gate-2",
    daysAgo: 21,
    summary: "Truk mundur menabrak pembatas jalur pejalan kaki di Gate 2",
    chronology:
      "Sopir mundur tanpa pemandu saat antrean padat. Tidak ada korban; pembatas diganti dan pemandu wajib ditempatkan pada jam sibuk.",
  },
  {
    zoneId: "zone-dermaga-b",
    daysAgo: 47,
    summary: "Tali tambat putus saat sandar kapal di Dermaga B",
    chronology:
      "Tali tambat putus akibat hentakan gelombang; pekerja sudah berada di luar zona snap-back sehingga tidak ada korban. Inspeksi tali tambat dijadwalkan mingguan.",
  },
  {
    zoneId: "zone-lapangan-c",
    daysAgo: 71,
    summary: "Kaki pekerja terlindas roda forklift di Lapangan C",
    chronology:
      "Pekerja berjalan di luar jalur hijau saat forklift berbelok. Cedera kaki, 5 hari tidak bekerja. Jalur hijau dicat ulang dan cermin cembung dipasang di tikungan.",
  },
];

/** Mulberry32: small seeded PRNG so each reset produces the same showcase. */
function createRandom(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    between: (min: number, max: number) => min + next() * (max - min),
    int: (min: number, maxInclusive: number) => Math.floor(min + next() * (maxInclusive - min + 1)),
    chance: (p: number) => next() < p,
    pick: <T>(items: readonly T[]) => items[Math.floor(next() * items.length)],
    weighted: <T>(entries: ReadonlyArray<readonly [T, number]>) => {
      const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
      let roll = next() * total;
      for (const [value, weight] of entries) {
        roll -= weight;
        if (roll < 0) return value;
      }
      return entries[entries.length - 1][0];
    },
  };
}

function startOfJakartaDayMs(nowMs: number): number {
  return Math.floor((nowMs + JAKARTA_OFFSET_MS) / DAY_MS) * DAY_MS - JAKARTA_OFFSET_MS;
}

/** Splits a multi-row insert so no statement exceeds D1's bound-parameter limit. */
function chunkedInserts<TTable extends SQLiteTable>(db: Db, table: TTable, rows: Array<TTable["$inferInsert"]>) {
  const columnCount = Object.keys(getTableColumns(table)).length;
  const perStatement = Math.max(1, Math.floor(MAX_BOUND_PARAMS / columnCount));
  const statements = [];
  for (let i = 0; i < rows.length; i += perStatement) {
    statements.push(db.insert(table).values(rows.slice(i, i + perStatement) as never));
  }
  return statements;
}

interface Worker {
  id: string;
  name: string;
  companyId: CompanyId;
  today: TodayState;
  targetPoints: number;
}

/**
 * Layers presentation-only demo data on top of `seedDemoDatabase`. Only `/api/sim/reset` calls this.
 */
export async function seedShowcaseData(db: Db, now: Date = new Date()): Promise<void> {
  const random = createRandom(20261210);
  const nowMs = now.getTime();
  const iso = (ms: number) => new Date(Math.min(ms, nowMs)).toISOString();
  // Deadlines and block ends lie ahead of now; `iso` would clamp them to the reset moment.
  const isoAhead = (ms: number) => new Date(ms).toISOString();
  const todayStartMs = startOfJakartaDayMs(nowMs);
  const elapsedTodayMs = nowMs - todayStartMs;
  const pinHash = await hashPin(DEMO_DEFAULT_PIN);

  // A moment earlier today: inside the 07:00 WIB shift when it has started, otherwise spread
  // over whatever part of the day has passed. Always strictly before `now`.
  const shiftStartMs = todayStartMs + 7 * HOUR_MS;
  const earlierToday = (latestBeforeNowMs = 5 * MINUTE_MS) => {
    const end = nowMs - latestBeforeNowMs;
    const start = end > shiftStartMs + 30 * MINUTE_MS ? shiftStartMs : todayStartMs + MINUTE_MS;
    return end > start ? random.between(start, end) : nowMs - MINUTE_MS;
  };

  // ---- Workers -------------------------------------------------------------------------------
  const workers: Worker[] = [];
  let serial = 10001;
  for (const plan of COMPANY_PLANS) {
    plan.names.forEach((name, index) => {
      workers.push({
        id: `user-sc-${serial}`,
        name,
        companyId: plan.id,
        today: plan.today[index],
        targetPoints: 0,
      });
      serial += 1;
    });
  }

  // Tier spread over 90 days: 1 Platinum, 4 Gold, 11 Silver, the rest Bronze (multiples of 5).
  const shuffled = [...workers].sort(() => random.next() - 0.5);
  const roundTo5 = (value: number) => Math.round(value / 5) * 5;
  shuffled.forEach((worker, index) => {
    if (index === 0) worker.targetPoints = 1060;
    else if (index <= 4) worker.targetPoints = roundTo5(random.between(520, 790));
    else if (index <= 15) worker.targetPoints = roundTo5(random.between(210, 470));
    else worker.targetPoints = roundTo5(random.between(25, 185));
  });

  const userRows: Array<typeof schema.users.$inferInsert> = workers.map((worker, index) => {
    const plan = COMPANY_PLANS.find((item) => item.id === worker.companyId)!;
    const verifiedAt = iso(nowMs - (30 + index) * DAY_MS);
    return {
      id: worker.id,
      myhsseId: `MH-27-${worker.id.slice(-5)}`,
      name: worker.name,
      role: "worker",
      workerType: plan.workerType,
      companyId: worker.companyId,
      pinHash,
      photoUrl: null,
      uuPdpConsentAt: verifiedAt,
      faceVerifiedAt: verifiedAt,
      faceFailCount: 0,
      accessStatus: worker.today === "active" ? "active" : "inactive",
    };
  });

  // ---- Inductions and PPE checks: today + the previous 6 days --------------------------------
  const ppeRows: Array<typeof schema.ppeChecks.$inferInsert> = [];
  const sessionRows: Array<typeof schema.inductionSessions.$inferInsert> = [];
  const presenceRows: Array<typeof schema.zonePresence.$inferInsert> = [];
  const ledgerRows: Array<typeof schema.pointLedger.$inferInsert> = [];
  let ledgerSerial = 0;
  const addPoints = (
    userId: string,
    sourceType: (typeof schema.pointLedger.$inferInsert)["sourceType"],
    delta: number,
    atMs: number,
    sourceId: string | null = null,
  ) => {
    ledgerRows.push({ id: `sc-pl-${ledgerSerial++}`, userId, sourceType, sourceId, delta, occurredAt: iso(atMs) });
  };

  const checklist = (complete: boolean) =>
    JSON.stringify({ face: true, helmet: true, vest: complete, boots: true });
  const ppeScores = (outcome: "passed" | "review" | "incomplete") => {
    if (outcome === "passed") {
      return {
        faceScore: random.between(0.86, 0.98), helmetScore: random.between(0.8, 0.97),
        vestScore: random.between(0.78, 0.96), bootsScore: random.between(0.8, 0.97),
      };
    }
    if (outcome === "review") {
      return {
        faceScore: random.between(0.85, 0.95), helmetScore: random.between(0.55, 0.72),
        vestScore: random.between(0.48, 0.7), bootsScore: random.between(0.76, 0.9),
      };
    }
    return {
      faceScore: random.between(0.82, 0.93), helmetScore: random.between(0.3, 0.44),
      vestScore: random.between(0.2, 0.4), bootsScore: random.between(0.6, 0.85),
    };
  };

  let presenceIndex = 0;
  for (const worker of workers) {
    // Previous 6 days: most workers came in most days; ended their shift and earned the
    // induction (+10) and usually the focus mission (+5).
    for (let daysAgo = 6; daysAgo >= 1; daysAgo -= 1) {
      if (!random.chance(worker.today === "none" ? 0.35 : 0.8)) continue;
      const dayStartMs = todayStartMs - daysAgo * DAY_MS;
      const checkMs = dayStartMs + 6.5 * HOUR_MS + random.between(0, 90) * MINUTE_MS;
      const roll = random.next();
      const outcome = roll < 0.88 ? "passed" : roll < 0.95 ? "review" : "incomplete";
      const checkId = `sc-ppe-${worker.id}-${daysAgo}`;
      ppeRows.push({
        id: checkId, userId: worker.id, selfiePhotoRef: null, bootsPhotoRef: null,
        ...ppeScores(outcome), checklistJson: checklist(outcome !== "incomplete"),
        declarationAccepted: true, aiOutcome: outcome,
        gateReviewerId: outcome === "review" ? "user-gate-01" : null,
        gateDecision: outcome === "review" ? "approved" : null,
        reviewedAt: outcome === "review" ? iso(checkMs + 4 * MINUTE_MS) : null,
        createdAt: iso(checkMs),
      });
      if (outcome === "incomplete") continue;
      const activatedMs = checkMs + random.between(12, 25) * MINUTE_MS;
      const sessionId = `sc-ind-${worker.id}-${daysAgo}`;
      sessionRows.push({
        id: sessionId, userId: worker.id, zoneId: random.weighted(PRESENCE_WEIGHTS), ppeCheckId: checkId,
        weatherBriefingAckAt: iso(activatedMs - 8 * MINUTE_MS), videoCompletedAt: iso(activatedMs - 4 * MINUTE_MS),
        quizScore: 3, status: "exited", activatedAt: iso(activatedMs), expiresAt: iso(activatedMs + DAY_MS),
        exitedAt: iso(activatedMs + 8 * HOUR_MS), focusMissionFailedReason: null,
      });
      addPoints(worker.id, "induction", 10, activatedMs, sessionId);
      if (random.chance(0.8)) addPoints(worker.id, "focus_mission", 5, activatedMs + 8 * HOUR_MS, sessionId);
    }

    // Today.
    if (worker.today === "none") continue;
    // Gate review items were sent minutes ago, so the queue looks live (inside or near the 5-minute SLA)
    // rather than hours overdue.
    const checkMs = worker.today === "review"
      ? nowMs - random.between(2 * MINUTE_MS, 4 * MINUTE_MS)
      : earlierToday(worker.today === "active" ? 20 * MINUTE_MS : 3 * MINUTE_MS);
    const outcome = worker.today === "review" ? "review" : worker.today === "incomplete" ? "incomplete" : "passed";
    const checkId = `sc-ppe-${worker.id}-0`;
    ppeRows.push({
      id: checkId, userId: worker.id, selfiePhotoRef: null, bootsPhotoRef: null,
      ...ppeScores(outcome), checklistJson: checklist(outcome !== "incomplete"),
      declarationAccepted: true, aiOutcome: outcome, gateReviewerId: null, gateDecision: null,
      reviewedAt: null, createdAt: iso(checkMs),
    });
    const sessionId = `sc-ind-${worker.id}-0`;
    if (worker.today === "active") {
      const activatedMs = Math.min(checkMs + random.between(8, 15) * MINUTE_MS, nowMs - 2 * MINUTE_MS);
      sessionRows.push({
        id: sessionId, userId: worker.id, zoneId: random.weighted(PRESENCE_WEIGHTS), ppeCheckId: checkId,
        weatherBriefingAckAt: iso(activatedMs - 6 * MINUTE_MS), videoCompletedAt: iso(activatedMs - 3 * MINUTE_MS),
        quizScore: 3, status: "active", activatedAt: iso(activatedMs), expiresAt: new Date(activatedMs + DAY_MS).toISOString(),
        exitedAt: null, focusMissionFailedReason: null,
      });
      addPoints(worker.id, "induction", 10, activatedMs, sessionId);
      // Latest GPS ping, after activation: this is what the heat map's "Kepadatan orang" counts.
      presenceRows.push({
        id: `sc-zp-${worker.id}`, userId: worker.id, zoneId: PRESENCE_SLOTS[presenceIndex++ % PRESENCE_SLOTS.length]!,
        recordedAt: iso(random.between(activatedMs + MINUTE_MS, nowMs - 30 * 1000)),
      });
    } else {
      // Still between the PPE check and the end of F2b (quiz, Gate review, or a retake).
      sessionRows.push({
        id: sessionId, userId: worker.id, zoneId: null, ppeCheckId: checkId,
        weatherBriefingAckAt: worker.today === "quiz" ? iso(checkMs + 2 * MINUTE_MS) : null,
        videoCompletedAt: null, quizScore: null, status: "in_progress", activatedAt: null, expiresAt: null,
        exitedAt: null, focusMissionFailedReason: null,
      });
    }
  }

  // ---- Reports ----------------------------------------------------------------------------------
  const reportRows: Array<typeof schema.reports.$inferInsert> = [];
  const reporters = workers.filter((worker) => worker.today !== "none");
  const addReport = (
    id: string,
    incidentMs: number,
    status: "pending" | "valid" | "invalid",
    zoneId: string,
    category: ReportCategory,
    reporterId: string,
    extra: Partial<typeof schema.reports.$inferInsert> = {},
  ) => {
    const validatedMs = incidentMs + random.between(40, 180) * MINUTE_MS;
    reportRows.push({
      id, clientId: id, reporterId, isAnonymous: false, reportedTargetUserId: null,
      incidentTime: iso(incidentMs), zoneId, category, description: random.pick(REPORT_TEXT[category]),
      photoRef: null, mergedGroupId: id, status, isLateShift: false, sanctionSeverity: null, safeWayTip: null,
      validatedBy: status === "pending" ? null : "user-hsse-01",
      validatedAt: status === "pending" ? null : iso(validatedMs),
      ...extra,
    });
    if (status === "valid") addPoints(reporterId, "report", 15, validatedMs, id);
  };

  // Last 6 days: ~30 validated reports concentrated in the hot zones, plus 2 rejected.
  let reportSerial = 0;
  for (let daysAgo = 6; daysAgo >= 1; daysAgo -= 1) {
    const dayStartMs = todayStartMs - daysAgo * DAY_MS;
    const perDay = random.int(4, 6);
    for (let i = 0; i < perDay; i += 1) {
      // One report a day is pinned to each focus zone so they stay the clear hot spots.
      const zoneId = i === 0 ? "zone-lapangan-c" : i === 1 ? "zone-blok-c3" : random.weighted(ZONE_WEIGHTS);
      addReport(
        `sc-rep-${reportSerial++}`, dayStartMs + random.between(7.5, 16) * HOUR_MS, "valid",
        zoneId, random.weighted(CATEGORY_WEIGHTS), random.pick(reporters).id,
      );
    }
  }
  for (const daysAgo of [2, 5]) {
    addReport(
      `sc-rep-${reportSerial++}`, todayStartMs - daysAgo * DAY_MS + 10 * HOUR_MS, "invalid",
      random.weighted(ZONE_WEIGHTS), random.weighted(CATEGORY_WEIGHTS), random.pick(reporters).id,
    );
  }
  // 8-60 days ago: a thinner, evenly spread history so the 30-day trend reads "up" in hot zones.
  for (let i = 0; i < 22; i += 1) {
    addReport(
      `sc-rep-${reportSerial++}`, nowMs - random.between(8, 60) * DAY_MS, "valid",
      random.weighted(OLD_ZONE_WEIGHTS), random.weighted(CATEGORY_WEIGHTS), random.pick(reporters).id,
    );
  }
  // Waiting in the HSSE queue now: a merged pair in Blok C3 and a single in Lapangan C.
  const pairGroup = "sc-rep-pending-pair";
  addReport(pairGroup, nowMs - 42 * MINUTE_MS, "pending", "zone-blok-c3", "tool_lane_walk", "user-sc-10002");
  addReport("sc-rep-pending-pair-2", nowMs - 27 * MINUTE_MS, "pending", "zone-blok-c3", "tool_lane_walk", "user-sc-10015", {
    mergedGroupId: pairGroup,
  });
  addReport("sc-rep-pending-single", nowMs - 11 * MINUTE_MS, "pending", "zone-lapangan-c", "ppe_incomplete", "user-sc-10005");

  // ---- Sanctions and appeals ---------------------------------------------------------------------
  // Andi (base actor): blocked for 3 days after a validated phone-use report; he can appeal live.
  addReport("report-showcase-andi-phone", nowMs - 26 * HOUR_MS, "valid", "zone-blok-c3", "phone_headset", "user-gate-01", {
    reportedTargetUserId: "user-andi",
    description: "Memakai HP sambil mengemudi truk di jalur RTG Blok C3.",
    sanctionSeverity: "medium",
    safeWayTip: "Hentikan kendaraan di area aman sebelum memakai HP.",
    validatedAt: iso(nowMs - 24 * HOUR_MS),
  });
  addPoints("user-andi", "violation", -10, nowMs - 24 * HOUR_MS, "report-showcase-andi-phone");
  // An appeal waiting for HSSE, and one escalated to the Safety Committee.
  addReport("sc-rep-sanction-hsse", nowMs - 30 * HOUR_MS, "valid", "zone-lapangan-c", "ppe_incomplete", "user-sc-10003", {
    reportedTargetUserId: "user-sc-10033", sanctionSeverity: "light",
    safeWayTip: "Pastikan rompi reflektif terpasang sebelum masuk Lapangan C.",
  });
  addReport("sc-rep-sanction-sc", nowMs - 60 * HOUR_MS, "valid", "zone-dermaga-a", "tool_lane_walk", "user-sc-10008", {
    reportedTargetUserId: "user-sc-10035", sanctionSeverity: "medium",
    safeWayTip: "Gunakan jalur pejalan kaki bercat hijau di dermaga.",
  });

  // ---- Stop Work history: 4 validated this week --------------------------------------------------
  const stopWorkRows: Array<typeof schema.stopWorkEvents.$inferInsert> = [1, 2, 4, 5].map((daysAgo, index) => {
    const createdMs = todayStartMs - daysAgo * DAY_MS + random.between(9, 15) * HOUR_MS;
    const reporter = random.pick(reporters);
    const id = `sc-sw-${index}`;
    addPoints(reporter.id, "stop_work", 25, createdMs + 70 * MINUTE_MS, id);
    return {
      id, clientId: id, reporterId: reporter.id, zoneId: random.weighted(ZONE_WEIGHTS),
      hazardType: STOP_WORK_HAZARDS[index % STOP_WORK_HAZARDS.length], gpsDetected: true, status: "validated",
      createdAt: iso(createdMs), clearedBy: "user-hsse-01", clearedAt: iso(createdMs + 35 * MINUTE_MS),
      validatedBy: "user-hsse-01", validatedAt: iso(createdMs + 70 * MINUTE_MS),
    };
  });

  // ---- Points: top up each worker to their tier target with entries 8-85 days old ---------------
  // Joko starts just under Silver (200): induction +10, a report +15 and a Stop Work +25 during
  // the demo take him over the line.
  const targets = new Map<string, number>([
    ...workers.map((worker) => [worker.id, worker.targetPoints] as const),
    ["user-joko", 165], ["user-budi", 240], ["user-andi", 95],
  ]);
  const earned = new Map<string, number>();
  for (const row of ledgerRows) earned.set(row.userId, (earned.get(row.userId) ?? 0) + row.delta);
  for (const [userId, target] of targets) {
    let remaining = target - (earned.get(userId) ?? 0);
    while (remaining >= 5) {
      // Mostly inductions and reports, an occasional Stop Work; 5 always fits, so this never stalls.
      const options = ([25, 15, 10, 10, 5] as const)
        .filter((value) => value <= remaining && (value !== 25 || random.chance(0.15)));
      const delta = random.pick(options);
      const sourceType = delta === 25 ? "stop_work" : delta === 15 ? "report" : delta === 10 ? "induction" : "focus_mission";
      addPoints(userId, sourceType, delta, nowMs - random.between(8, 85) * DAY_MS);
      remaining -= delta;
    }
  }

  // ---- Write ---------------------------------------------------------------------------------------
  const companyCounts = new Map<CompanyId, number>();
  for (const worker of workers) companyCounts.set(worker.companyId, (companyCounts.get(worker.companyId) ?? 0) + 1);
  // Base actors belong to TKBM 1 (Joko), PBM A (Budi) and Angkutan B (Andi).
  for (const companyId of ["comp-tkbm-1", "comp-pbm-a", "comp-angkutan-b"] as const) {
    companyCounts.set(companyId, (companyCounts.get(companyId) ?? 0) + 1);
  }

  const statements = [
    ...[...companyCounts].map(([companyId, workerCount]) =>
      db.update(schema.companies).set({ workerCount }).where(eq(schema.companies.id, companyId))),
    ...chunkedInserts(db, schema.users, userRows),
    ...chunkedInserts(db, schema.ppeChecks, ppeRows),
    ...chunkedInserts(db, schema.inductionSessions, sessionRows),
    ...chunkedInserts(db, schema.zonePresence, presenceRows),
    ...chunkedInserts(db, schema.reports, reportRows),
    ...chunkedInserts(db, schema.stopWorkEvents, stopWorkRows),
    ...chunkedInserts(db, schema.pointLedger, ledgerRows),
    db.insert(schema.sanctions).values([
      {
        id: "sanction-showcase-andi", userId: "user-andi", reportId: "report-showcase-andi-phone",
        severity: "medium", level: "3_temp_block", blockDays: 3, blockedUntil: isoAhead(nowMs + 2 * DAY_MS), status: "active",
      },
      {
        id: "sc-sanction-hsse", userId: "user-sc-10033", reportId: "sc-rep-sanction-hsse",
        severity: "light", level: "2_coaching", blockDays: null, blockedUntil: null, status: "appealed",
      },
      {
        id: "sc-sanction-sc", userId: "user-sc-10035", reportId: "sc-rep-sanction-sc",
        severity: "medium", level: "2_coaching", blockDays: null, blockedUntil: null, status: "appealed",
      },
    ]),
    db.insert(schema.appeals).values([
      {
        id: "sc-appeal-hsse", sanctionId: "sc-sanction-hsse", userId: "user-sc-10033",
        reason: "Rompi saya robek tersangkut lashing bar dan sedang saya ganti di pos, bukan sengaja tidak dipakai.",
        evidencePhotoRef: null, witnessNote: "Mandor regu B melihat rompi robek pukul 09.10.",
        deadlineAt: isoAhead(nowMs + 66 * HOUR_MS), hsseDecision: "pending", scDecision: "pending", decidedAt: null,
      },
      {
        id: "sc-appeal-sc", sanctionId: "sc-sanction-sc", userId: "user-sc-10035",
        reason: "Jalur pejalan kaki di Dermaga A tertutup tumpukan material, saya diarahkan pengawas lewat sisi lajur.",
        evidencePhotoRef: null, witnessNote: "Pengawas dermaga shift pagi.",
        // Shown as escalated: HSSE passed it to the Safety Committee before its deadline.
        deadlineAt: isoAhead(nowMs + 12 * HOUR_MS), hsseDecision: "escalated", scDecision: "pending", decidedAt: null,
      },
    ]),
    ...chunkedInserts(db, schema.incidents90d, INCIDENTS.map((incident, index) => ({
      id: `sc-inc-${index}`, zoneId: incident.zoneId, occurredAt: iso(nowMs - incident.daysAgo * DAY_MS),
      summary: incident.summary, chronology: incident.chronology,
    }))),
  ];

  // Several moderate batches instead of one huge one: the base seed already ran in its own batch,
  // so this was never atomic with it, and very large batches are slow and fragile over the
  // local D1 proxy. Order matters (users before rows that reference them).
  for (let i = 0; i < statements.length; i += STATEMENTS_PER_BATCH) {
    const slice = statements.slice(i, i + STATEMENTS_PER_BATCH);
    await db.batch(slice as unknown as Parameters<Db["batch"]>[0]);
  }
}
