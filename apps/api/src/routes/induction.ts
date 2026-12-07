import {
  CalibrationConfigSchema,
  DEFAULT_CALIBRATION,
  PpeScoresSchema,
  computePpeOutcome,
  isInductionActive,
  type CalibrationConfig,
  type PpeScores,
} from "@sapa/shared";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { createD1, schema } from "../db";
import { requireAuth, toPublicUser, type AuthEnv } from "../middleware/auth";
import { getActiveWeatherNote, getCurrentWeather } from "./weather";

interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation?: string;
}

function buildF2bQuiz(quiz: QuizQuestion[], note: Awaited<ReturnType<typeof getActiveWeatherNote>>): QuizQuestion[] {
  const question = note?.quizQuestion;
  if (!quiz.length || !note || !question || typeof question !== "object") return quiz;

  const { id, prompt, question: legacyPrompt, options, correctIndex, answerIndex, explanation } =
    question as Record<string, unknown>;
  const text = prompt ?? legacyPrompt;
  const answer = correctIndex ?? answerIndex;
  if (typeof text !== "string" || !text.trim() || !Array.isArray(options) || options.length < 2 ||
      !options.every((option) => typeof option === "string" && option.trim()) ||
      typeof answer !== "number" || !Number.isInteger(answer) || answer < 0 || answer >= options.length) {
    return quiz;
  }

  const weatherQuestion: QuizQuestion = {
    id: typeof id === "string" && id.length > 0 && !quiz.some((item) => item.id === id) ? id : `weather-${note.id}`,
    question: text,
    options,
    correctIndex: answer,
    explanation: typeof explanation === "string" ? explanation : undefined,
  };
  return [...(quiz.length >= 3 ? quiz.slice(0, -1) : quiz), weatherQuestion];
}

const MAX_PHOTO_DATA_URL_BYTES = 100 * 1024; // 50 KB target with base64/header headroom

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

function deriveDefaultPpeScores(checklist: Record<string, unknown>): PpeScores {
  const scoreFor = (key: string): number => (checklist[key] === false ? 0.3 : 0.9);
  return {
    face: scoreFor("face"),
    helmet: scoreFor("helmet"),
    vest: scoreFor("vest"),
    boots: scoreFor("boots"),
  };
}

function isQuizAllCorrect(
  quiz: QuizQuestion[],
  answers: unknown,
): { validFormat: boolean; allCorrect: boolean; correctCount: number } {
  if (Array.isArray(answers)) {
    if (answers.length !== quiz.length || answers.some((a) => typeof a !== "number")) {
      return { validFormat: false, allCorrect: false, correctCount: 0 };
    }
    let correctCount = 0;
    for (let i = 0; i < quiz.length; i += 1) {
      if (answers[i] === quiz[i]?.correctIndex) {
        correctCount += 1;
      }
    }
    return { validFormat: true, allCorrect: correctCount === quiz.length, correctCount };
  }

  if (answers && typeof answers === "object") {
    const record = answers as Record<string, unknown>;
    let correctCount = 0;
    for (const q of quiz) {
      if (typeof record[q.id] !== "number") {
        return { validFormat: false, allCorrect: false, correctCount: 0 };
      }
      if (record[q.id] === q.correctIndex) {
        correctCount += 1;
      }
    }
    return { validFormat: true, allCorrect: correctCount === quiz.length, correctCount };
  }

  return { validFormat: false, allCorrect: false, correctCount: 0 };
}

export const inductionRoutes = new Hono<AuthEnv>();

inductionRoutes.post("/f1/lookup", requireAuth(), async (c) => {
  const user = c.get("user");
  const raw = await readJsonBody(c);
  const myhsseId =
    raw && typeof raw === "object" && typeof (raw as Record<string, unknown>).myhsseId === "string"
      ? ((raw as Record<string, unknown>).myhsseId as string).trim()
      : "";

  if (!myhsseId) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }

  if (user.role === "worker" && myhsseId !== user.myhsseId) {
    return c.json(
      {
        error: "FORBIDDEN",
        message: "Pekerja hanya dapat melihat data ID miliknya sendiri.",
      },
      403,
    );
  }

  const db = createD1(c.env.DB);
  const userRow = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.myhsseId, myhsseId))
    .get();

  if (!userRow) {
    return c.json({ error: "USER_NOT_FOUND" }, 404);
  }

  const companyRow = userRow.companyId
    ? await db
        .select()
        .from(schema.companies)
        .where(eq(schema.companies.id, userRow.companyId))
        .get()
    : null;

  return c.json({
    user: toPublicUser(userRow),
    company: companyRow ?? null,
  });
});

inductionRoutes.post("/f1/verify", requireAuth(), async (c) => {
  const user = c.get("user");
  if (user.faceFailCount >= 2 && user.accessStatus === "unverified") {
    return c.json(
      {
        error: "GATE_VERIFICATION_REQUIRED",
        escalatedToGate: true,
        message:
          "Verifikasi wajah otomatis gagal 2 kali. Silakan temui Petugas Gate untuk verifikasi manual.",
      },
      403,
    );
  }

  const raw = await readJsonBody(c);
  if (!raw || typeof raw !== "object") {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }
  const body = raw as Record<string, unknown>;

  if (body.uuPdpConsent !== true) {
    return c.json({ error: "UU_PDP_CONSENT_REQUIRED" }, 400);
  }
  if (typeof body.livenessPassed !== "boolean") {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }

  let effectivePassed = body.livenessPassed;
  if (c.env.ENABLE_DEMO_SIM === "true" && body.simOutcome !== undefined) {
    if (body.simOutcome !== "pass" && body.simOutcome !== "fail") {
      return c.json({ error: "INVALID_INPUT" }, 400);
    }
    effectivePassed = body.simOutcome === "pass";
  }

  const db = createD1(c.env.DB);
  const nowIso = new Date().toISOString();
  const uuPdpConsentAt = user.uuPdpConsentAt ?? nowIso;

  if (effectivePassed) {
    const nextAccessStatus = user.accessStatus === "unverified" ? "inactive" : user.accessStatus;
    await db
      .update(schema.users)
      .set({
        uuPdpConsentAt,
        faceVerifiedAt: nowIso,
        faceFailCount: 0,
        accessStatus: nextAccessStatus,
      })
      .where(eq(schema.users.id, user.id));

    const updated = await db.select().from(schema.users).where(eq(schema.users.id, user.id)).get();
    return c.json({
      verified: true,
      escalatedToGate: false,
      faceFailCount: 0,
      user: updated ? toPublicUser(updated) : { ...user, uuPdpConsentAt, faceVerifiedAt: nowIso, faceFailCount: 0, accessStatus: nextAccessStatus },
    });
  }

  const nextFailCount = user.faceFailCount + 1;
  const escalatedToGate = nextFailCount >= 2;
  await db
    .update(schema.users)
    .set({
      uuPdpConsentAt,
      faceFailCount: nextFailCount,
    })
    .where(eq(schema.users.id, user.id));

  const updated = await db.select().from(schema.users).where(eq(schema.users.id, user.id)).get();
  return c.json({
    verified: false,
    escalatedToGate,
    faceFailCount: nextFailCount,
    user: updated ? toPublicUser(updated) : { ...user, uuPdpConsentAt, faceFailCount: nextFailCount },
  });
});

inductionRoutes.get("/status", requireAuth(), async (c) => {
  const user = c.get("user");
  const db = createD1(c.env.DB);

  const sessions = await db
    .select()
    .from(schema.inductionSessions)
    .where(eq(schema.inductionSessions.userId, user.id))
    .orderBy(desc(sql`rowid`));

  const activeSession = sessions.find((s) => isInductionActive(s)) ?? null;
  const currentSession = activeSession ?? sessions[0] ?? null;

  let latestPpeCheck: {
    id: string;
    aiOutcome: string;
    gateDecision: string | null;
    reviewedAt: string | null;
    createdAt: string;
  } | null = null;

  if (currentSession?.ppeCheckId) {
    const check = await db
      .select({
        id: schema.ppeChecks.id,
        aiOutcome: schema.ppeChecks.aiOutcome,
        gateDecision: schema.ppeChecks.gateDecision,
        reviewedAt: schema.ppeChecks.reviewedAt,
        createdAt: schema.ppeChecks.createdAt,
      })
      .from(schema.ppeChecks)
      .where(eq(schema.ppeChecks.id, currentSession.ppeCheckId))
      .get();
    latestPpeCheck = check ?? null;
  }

  const [weather, activeModules] = await Promise.all([
    getCurrentWeather(db, c.env.BMKG_FORECAST_URL, new Date()),
    db
      .select()
      .from(schema.inductionModules)
      .where(eq(schema.inductionModules.status, "active"))
      .orderBy(schema.inductionModules.id),
  ]);
  const modules = activeModules.map((m) => ({
    id: m.id,
    title: m.title,
    videoUrl: m.videoUrl,
    durationSec: m.durationSec,
    sourceClusterNote: m.sourceClusterNote,
    scheduledForDate: m.scheduledForDate,
    quiz: safeParseJson<QuizQuestion[]>(m.quizJson, []),
  }));

  return c.json({
    accessStatus: user.accessStatus,
    active: Boolean(activeSession),
    expiresAt: activeSession?.expiresAt ?? currentSession?.expiresAt ?? null,
    session: currentSession,
    latestPpeCheck,
    weather: {
      ...weather,
      notes: weather.activeNote ? [weather.activeNote] : [],
    },
    activeModules: modules,
    f2bQuiz: buildF2bQuiz(modules[0]?.quiz ?? [], weather.activeNote),
  });
});

inductionRoutes.post("/ppe-check", requireAuth(), async (c) => {
  const user = c.get("user");
  if (user.accessStatus === "blocked") {
    return c.json({ error: "ACCESS_BLOCKED" }, 403);
  }
  if (user.accessStatus === "unverified" || !user.faceVerifiedAt) {
    return c.json(
      {
        error: "F1_VERIFICATION_REQUIRED",
        message: "Verifikasi identitas dan liveness F1 diperlukan sebelum pemeriksaan APD.",
      },
      403,
    );
  }

  const db = createD1(c.env.DB);
  const existingSessions = await db
    .select()
    .from(schema.inductionSessions)
    .where(eq(schema.inductionSessions.userId, user.id))
    .orderBy(desc(sql`rowid`));

  const activeSession = existingSessions.find((s) => isInductionActive(s));
  if (activeSession) {
    return c.json({
      shortCircuited: true,
      active: true,
      session: activeSession,
      expiresAt: activeSession.expiresAt,
      accessStatus: user.accessStatus,
    });
  }

  const raw = await readJsonBody(c);
  if (!raw || typeof raw !== "object") {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }
  const body = raw as Record<string, unknown>;

  if (
    typeof body.selfieDataUrl !== "string" ||
    !body.selfieDataUrl.trim() ||
    body.selfieDataUrl.length > MAX_PHOTO_DATA_URL_BYTES ||
    typeof body.bootsDataUrl !== "string" ||
    !body.bootsDataUrl.trim() ||
    body.bootsDataUrl.length > MAX_PHOTO_DATA_URL_BYTES ||
    !body.checklist ||
    typeof body.checklist !== "object" ||
    body.declarationAccepted !== true
  ) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }

  let scores: PpeScores;
  if (c.env.ENABLE_DEMO_SIM === "true" && body.simScores !== undefined) {
    const parsedScores = PpeScoresSchema.safeParse(body.simScores);
    if (!parsedScores.success) {
      return c.json({ error: "INVALID_INPUT" }, 400);
    }
    scores = parsedScores.data;
  } else {
    scores = deriveDefaultPpeScores(body.checklist as Record<string, unknown>);
  }

  const calibration = await loadCalibration(db);
  const aiOutcome = computePpeOutcome(scores, calibration.ppeThresholds);
  const nowIso = new Date().toISOString();
  const ppeCheckId = crypto.randomUUID();

  let zoneId: string | null = null;
  if (body.zoneId !== undefined && body.zoneId !== null) {
    if (typeof body.zoneId !== "string") {
      return c.json({ error: "INVALID_INPUT" }, 400);
    }
    const trimmedZoneId = body.zoneId.trim();
    if (trimmedZoneId) {
      const zoneRow = await db
        .select({ id: schema.zones.id })
        .from(schema.zones)
        .where(eq(schema.zones.id, trimmedZoneId))
        .get();
      if (!zoneRow) {
        return c.json({ error: "INVALID_ZONE" }, 400);
      }
      zoneId = zoneRow.id;
    }
  }

  await db.insert(schema.ppeChecks).values({
    id: ppeCheckId,
    userId: user.id,
    selfiePhotoRef: body.selfieDataUrl,
    bootsPhotoRef: body.bootsDataUrl,
    faceScore: scores.face,
    helmetScore: scores.helmet,
    vestScore: scores.vest,
    bootsScore: scores.boots,
    checklistJson: JSON.stringify(body.checklist),
    declarationAccepted: true,
    aiOutcome,
    createdAt: nowIso,
  });

  let sessionId: string | null = null;
  if (aiOutcome === "passed" || aiOutcome === "review") {
    sessionId = crypto.randomUUID();
    await db.insert(schema.inductionSessions).values({
      id: sessionId,
      userId: user.id,
      zoneId,
      ppeCheckId,
      status: "in_progress",
    });
  }

  return c.json({
    shortCircuited: false,
    active: false,
    aiOutcome,
    ppeCheckId,
    sessionId,
    scores,
  });
});

inductionRoutes.post("/f2b/complete", requireAuth(), async (c) => {
  const user = c.get("user");
  if (user.accessStatus === "blocked") {
    return c.json({ error: "ACCESS_BLOCKED" }, 403);
  }

  const raw = await readJsonBody(c);
  if (!raw || typeof raw !== "object") {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }
  const body = raw as Record<string, unknown>;

  const sessionId = typeof body.sessionId === "string" ? body.sessionId.trim() : "";
  if (!sessionId) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }
  if (body.weatherBriefingAck !== true || body.videoCompleted !== true) {
    return c.json({ error: "INCOMPLETE_BRIEFING_OR_VIDEO" }, 400);
  }

  const db = createD1(c.env.DB);
  const session = await db
    .select()
    .from(schema.inductionSessions)
    .where(
      and(
        eq(schema.inductionSessions.id, sessionId),
        eq(schema.inductionSessions.userId, user.id),
      ),
    )
    .get();

  if (!session) {
    return c.json({ error: "SESSION_NOT_FOUND" }, 404);
  }

  if (session.ppeCheckId) {
    const ppeCheck = await db
      .select({
        aiOutcome: schema.ppeChecks.aiOutcome,
        gateDecision: schema.ppeChecks.gateDecision,
      })
      .from(schema.ppeChecks)
      .where(eq(schema.ppeChecks.id, session.ppeCheckId))
      .get();

    if (ppeCheck) {
      if (ppeCheck.aiOutcome === "incomplete") {
        return c.json({ error: "PPE_NOT_PASSED" }, 400);
      }
      if (ppeCheck.aiOutcome === "review") {
        if (ppeCheck.gateDecision === "retake") {
          return c.json({ error: "PPE_RETAKE_REQUIRED" }, 400);
        }
        if (ppeCheck.gateDecision !== "approved") {
          return c.json({ error: "PPE_PENDING_GATE_REVIEW" }, 409);
        }
      }
    }
  }

  const now = new Date();
  const [activeModule, activeNote] = await Promise.all([
    db.select().from(schema.inductionModules)
      .where(eq(schema.inductionModules.status, "active"))
      .orderBy(schema.inductionModules.id)
      .get(),
    getActiveWeatherNote(db, now),
  ]);
  const quiz = buildF2bQuiz(safeParseJson<QuizQuestion[]>(activeModule?.quizJson ?? null, []), activeNote);
  if (quiz.length === 0) {
    return c.json({ error: "NO_ACTIVE_MODULE" }, 500);
  }

  const quizResult = isQuizAllCorrect(quiz, body.quizAnswers);
  if (!quizResult.validFormat) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }
  if (!quizResult.allCorrect) {
    return c.json(
      {
        error: "QUIZ_FAILED",
        correctCount: quizResult.correctCount,
        total: quiz.length,
      },
      400,
    );
  }

  const existingPoint = await db
    .select({ id: schema.pointLedger.id })
    .from(schema.pointLedger)
    .where(
      and(
        eq(schema.pointLedger.userId, user.id),
        eq(schema.pointLedger.sourceType, "induction"),
        eq(schema.pointLedger.sourceId, session.id),
      ),
    )
    .get();

  if (isInductionActive(session) || existingPoint) {
    return c.json({
      completed: true,
      alreadyCompleted: true,
      pointsAwarded: 0,
      expiresAt: session.expiresAt,
      accessStatus: user.accessStatus,
    });
  }

  if (session.status !== "in_progress") {
    return c.json({ error: "SESSION_NOT_IN_PROGRESS" }, 409);
  }

  const calibration = await loadCalibration(db);
  const pointsAwarded = calibration.induction;
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const pointLedgerId = crypto.randomUUID();

  const [sessionUpdateResult] = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE induction_sessions
       SET weather_briefing_ack_at = ?, video_completed_at = ?, quiz_score = ?, status = 'active', activated_at = ?, expires_at = ?
       WHERE id = ? AND status = 'in_progress'`,
    ).bind(nowIso, nowIso, quiz.length, nowIso, expiresAt, session.id),
    c.env.DB.prepare(
      `UPDATE users SET access_status = 'active' WHERE id = ? AND access_status != 'blocked'`,
    ).bind(user.id),
    c.env.DB.prepare(
      `INSERT INTO point_ledger (id, user_id, source_type, source_id, delta, occurred_at)
       SELECT ?, ?, 'induction', ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM point_ledger
         WHERE user_id = ? AND source_type = 'induction' AND source_id = ?
       )`,
    ).bind(pointLedgerId, user.id, session.id, pointsAwarded, nowIso, user.id, session.id),
  ]);

  if ((sessionUpdateResult.meta?.changes ?? 0) === 0) {
    return c.json({
      completed: true,
      alreadyCompleted: true,
      pointsAwarded: 0,
      expiresAt: session.expiresAt,
      accessStatus: user.accessStatus,
    });
  }

  return c.json({
    completed: true,
    alreadyCompleted: false,
    pointsAwarded,
    expiresAt,
    accessStatus: "active",
  });
});

inductionRoutes.get("/gate-queue", requireAuth(["gate", "hsse"]), async (c) => {
  const db = createD1(c.env.DB);
  const rows = await db
    .select({
      id: schema.ppeChecks.id,
      userId: schema.ppeChecks.userId,
      workerName: schema.users.name,
      myhsseId: schema.users.myhsseId,
      workerType: schema.users.workerType,
      companyName: schema.companies.name,
      faceScore: schema.ppeChecks.faceScore,
      helmetScore: schema.ppeChecks.helmetScore,
      vestScore: schema.ppeChecks.vestScore,
      bootsScore: schema.ppeChecks.bootsScore,
      aiOutcome: schema.ppeChecks.aiOutcome,
      hasPhotos: sql<number>`CASE WHEN ${schema.ppeChecks.selfiePhotoRef} IS NOT NULL OR ${schema.ppeChecks.bootsPhotoRef} IS NOT NULL THEN 1 ELSE 0 END`,
      createdAt: schema.ppeChecks.createdAt,
    })
    .from(schema.ppeChecks)
    .innerJoin(schema.users, eq(schema.ppeChecks.userId, schema.users.id))
    .leftJoin(schema.companies, eq(schema.users.companyId, schema.companies.id))
    .where(
      and(
        eq(schema.ppeChecks.aiOutcome, "review"),
        isNull(schema.ppeChecks.gateDecision),
      ),
    )
    .orderBy(schema.ppeChecks.createdAt);

  return c.json({
    items: rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      workerName: row.workerName,
      myhsseId: row.myhsseId,
      workerType: row.workerType,
      companyName: row.companyName ?? null,
      faceScore: row.faceScore,
      helmetScore: row.helmetScore,
      vestScore: row.vestScore,
      bootsScore: row.bootsScore,
      aiOutcome: row.aiOutcome,
      hasPhotos: Boolean(row.hasPhotos),
      createdAt: row.createdAt,
    })),
  });
});

inductionRoutes.get("/gate-queue/:checkId/photos", requireAuth(["gate", "hsse"]), async (c) => {
  const checkId = c.req.param("checkId");
  const db = createD1(c.env.DB);
  const row = await db
    .select({
      id: schema.ppeChecks.id,
      selfiePhotoRef: schema.ppeChecks.selfiePhotoRef,
      bootsPhotoRef: schema.ppeChecks.bootsPhotoRef,
    })
    .from(schema.ppeChecks)
    .where(eq(schema.ppeChecks.id, checkId))
    .get();

  if (!row) {
    return c.json({ error: "PPE_CHECK_NOT_FOUND" }, 404);
  }

  return c.json(row);
});

inductionRoutes.post("/gate-queue/:checkId/decide", requireAuth(["gate", "hsse"]), async (c) => {
  const checkId = c.req.param("checkId");
  const raw = await readJsonBody(c);
  const decision =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>).decision : undefined;

  if (decision !== "approved" && decision !== "retake") {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }

  const db = createD1(c.env.DB);
  const existing = await db
    .select({
      id: schema.ppeChecks.id,
      gateDecision: schema.ppeChecks.gateDecision,
    })
    .from(schema.ppeChecks)
    .where(eq(schema.ppeChecks.id, checkId))
    .get();

  if (!existing) {
    return c.json({ error: "PPE_CHECK_NOT_FOUND" }, 404);
  }

  if (existing.gateDecision !== null) {
    return c.json({ error: "ALREADY_DECIDED" }, 409);
  }

  const reviewer = c.get("user");
  const nowIso = new Date().toISOString();

  const updateResult = await db
    .update(schema.ppeChecks)
    .set({
      gateDecision: decision,
      gateReviewerId: reviewer.id,
      reviewedAt: nowIso,
    })
    .where(and(eq(schema.ppeChecks.id, checkId), isNull(schema.ppeChecks.gateDecision)));

  if ((updateResult.meta?.changes ?? 0) === 0) {
    return c.json({ error: "ALREADY_DECIDED" }, 409);
  }

  if (decision === "retake") {
    await db
      .update(schema.inductionSessions)
      .set({ status: "expired" })
      .where(
        and(
          eq(schema.inductionSessions.ppeCheckId, checkId),
          eq(schema.inductionSessions.status, "in_progress"),
        ),
      );
  }

  return c.json({
    id: checkId,
    decision,
    gateReviewerId: reviewer.id,
    reviewedAt: nowIso,
  });
});
