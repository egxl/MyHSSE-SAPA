import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const companies = sqliteTable("companies", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  type: text("type", { enum: ["PBM", "vendor", "koperasi_tkbm", "angkutan"] }).notNull(),
  workerCount: integer("worker_count").notNull().default(0),
});

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  myhsseId: text("myhsse_id").notNull().unique(),
  name: text("name").notNull(),
  role: text("role", { enum: ["worker", "gate", "hsse", "safety_committee"] }).notNull(),
  workerType: text("worker_type").notNull(),
  companyId: text("company_id").references(() => companies.id),
  pinHash: text("pin_hash").notNull(),
  photoUrl: text("photo_url"),
  uuPdpConsentAt: text("uu_pdp_consent_at"),
  faceVerifiedAt: text("face_verified_at"),
  faceFailCount: integer("face_fail_count").notNull().default(0),
  accessStatus: text("access_status", {
    enum: ["unverified", "inactive", "active", "blocked"],
  })
    .notNull()
    .default("unverified"),
});

export const calibrationConfig = sqliteTable("calibration_config", {
  key: text("key").primaryKey(),
  valueJson: text("value_json").notNull(),
  updatedBy: text("updated_by"),
  updatedAt: text("updated_at").notNull(),
});

export const zones = sqliteTable("zones", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  isToolZone: integer("is_tool_zone", { mode: "boolean" }).notNull().default(false),
});

export const inductionModules = sqliteTable("induction_modules", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  videoUrl: text("video_url").notNull(),
  durationSec: integer("duration_sec").notNull(),
  quizJson: text("quiz_json").notNull(),
  status: text("status", { enum: ["draft", "approved", "active"] }).notNull().default("draft"),
  sourceClusterNote: text("source_cluster_note"),
  scheduledForDate: text("scheduled_for_date"),
});

export const inductionSessions = sqliteTable("induction_sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  zoneId: text("zone_id").references(() => zones.id),
  ppeCheckId: text("ppe_check_id"),
  weatherBriefingAckAt: text("weather_briefing_ack_at"),
  videoCompletedAt: text("video_completed_at"),
  quizScore: integer("quiz_score"),
  status: text("status", { enum: ["in_progress", "active", "exited", "expired"] })
    .notNull()
    .default("in_progress"),
  activatedAt: text("activated_at"),
  expiresAt: text("expires_at"),
  exitedAt: text("exited_at"),
  focusMissionFailedReason: text("focus_mission_failed_reason"),
});

export const ppeChecks = sqliteTable("ppe_checks", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  selfiePhotoRef: text("selfie_photo_ref"),
  bootsPhotoRef: text("boots_photo_ref"),
  faceScore: real("face_score").notNull(),
  helmetScore: real("helmet_score").notNull(),
  vestScore: real("vest_score").notNull(),
  bootsScore: real("boots_score").notNull(),
  checklistJson: text("checklist_json").notNull(),
  declarationAccepted: integer("declaration_accepted", { mode: "boolean" }).notNull().default(false),
  aiOutcome: text("ai_outcome", { enum: ["passed", "review", "incomplete"] }).notNull(),
  gateReviewerId: text("gate_reviewer_id").references(() => users.id),
  gateDecision: text("gate_decision", { enum: ["approved", "retake"] }),
  reviewedAt: text("reviewed_at"),
  createdAt: text("created_at").notNull(),
});

export const zonePresence = sqliteTable("zone_presence", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  zoneId: text("zone_id")
    .notNull()
    .references(() => zones.id),
  recordedAt: text("recorded_at").notNull(),
});

export const reports = sqliteTable("reports", {
  id: text("id").primaryKey(),
  clientId: text("client_id").notNull().unique(),
  reporterId: text("reporter_id").references(() => users.id),
  isAnonymous: integer("is_anonymous", { mode: "boolean" }).notNull().default(false),
  reportedTargetUserId: text("reported_target_user_id").references(() => users.id),
  incidentTime: text("incident_time").notNull(),
  zoneId: text("zone_id")
    .notNull()
    .references(() => zones.id),
  category: text("category").notNull(),
  description: text("description").notNull(),
  photoRef: text("photo_ref"),
  mergedGroupId: text("merged_group_id"),
  status: text("status", { enum: ["pending", "valid", "invalid", "fake"] })
    .notNull()
    .default("pending"),
  isLateShift: integer("is_late_shift", { mode: "boolean" }).notNull().default(false),
  sanctionSeverity: text("sanction_severity", { enum: ["light", "medium", "heavy"] }),
  safeWayTip: text("safe_way_tip"),
  validatedBy: text("validated_by").references(() => users.id),
  validatedAt: text("validated_at"),
});

export const stopWorkEvents = sqliteTable("stop_work_events", {
  id: text("id").primaryKey(),
  clientId: text("client_id").unique(),
  reporterId: text("reporter_id")
    .notNull()
    .references(() => users.id),
  zoneId: text("zone_id")
    .notNull()
    .references(() => zones.id),
  hazardType: text("hazard_type").notNull(),
  gpsDetected: integer("gps_detected", { mode: "boolean" }).notNull().default(true),
  status: text("status", { enum: ["active", "cleared", "validated", "unvalidated"] })
    .notNull()
    .default("active"),
  createdAt: text("created_at"),
  clearedBy: text("cleared_by").references(() => users.id),
  clearedAt: text("cleared_at"),
  validatedBy: text("validated_by").references(() => users.id),
  validatedAt: text("validated_at"),
});

export const sanctions = sqliteTable("sanctions", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  reportId: text("report_id")
    .notNull()
    .references(() => reports.id),
  severity: text("severity", { enum: ["light", "medium", "heavy"] }).notNull(),
  level: text("level", { enum: ["1_warning", "2_coaching", "3_temp_block"] }).notNull(),
  blockDays: integer("block_days"),
  blockedUntil: text("blocked_until"),
  status: text("status", { enum: ["active", "appealed", "revoked", "completed"] })
    .notNull()
    .default("active"),
});

export const appeals = sqliteTable("appeals", {
  id: text("id").primaryKey(),
  sanctionId: text("sanction_id")
    .notNull()
    .references(() => sanctions.id),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  reason: text("reason").notNull(),
  evidencePhotoRef: text("evidence_photo_ref"),
  witnessNote: text("witness_note"),
  deadlineAt: text("deadline_at").notNull(),
  hsseDecision: text("hsse_decision", {
    enum: ["pending", "accepted", "rejected", "escalated"],
  })
    .notNull()
    .default("pending"),
  scDecision: text("sc_decision", { enum: ["pending", "accepted", "rejected"] })
    .notNull()
    .default("pending"),
  decidedAt: text("decided_at"),
});

export const pointLedger = sqliteTable("point_ledger", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  sourceType: text("source_type", {
    enum: [
      "induction",
      "focus_mission",
      "report",
      "stop_work",
      "violation",
      "fake_report",
      "appeal_restore",
    ],
  }).notNull(),
  sourceId: text("source_id"),
  delta: integer("delta").notNull(),
  occurredAt: text("occurred_at").notNull(),
});

export const weatherSnapshots = sqliteTable("weather_snapshots", {
  id: text("id").primaryKey(),
  source: text("source", { enum: ["bmkg", "fallback"] }).notNull(),
  windKnots: real("wind_knots").notNull(),
  gustKnots: real("gust_knots").notNull(),
  windDir: text("wind_dir").notNull(),
  condition: text("condition").notNull(),
  waveMeters: real("wave_meters").notNull(),
  visibilityKm: real("visibility_km").notNull(),
  fetchedAt: text("fetched_at").notNull(),
});

export const weatherNotes = sqliteTable("weather_notes", {
  id: text("id").primaryKey(),
  templateKey: text("template_key", {
    enum: ["calm", "moderate", "strong_wind", "heavy_rain", "low_visibility", "general_fallback"],
  }).notNull(),
  meaningText: text("meaning_text").notNull(),
  precautionsJson: text("precautions_json").notNull(),
  quizQuestionJson: text("quiz_question_json"),
  isDraft: integer("is_draft", { mode: "boolean" }).notNull().default(true),
  publishedBy: text("published_by").references(() => users.id),
  publishedAt: text("published_at"),
});

export const incidents90d = sqliteTable("incidents_90d", {
  id: text("id").primaryKey(),
  zoneId: text("zone_id")
    .notNull()
    .references(() => zones.id),
  occurredAt: text("occurred_at").notNull(),
  summary: text("summary").notNull(),
  chronology: text("chronology").notNull(),
});
