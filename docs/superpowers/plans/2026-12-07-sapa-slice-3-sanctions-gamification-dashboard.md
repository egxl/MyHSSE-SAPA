# SAPA Slice 3 — Sanctions, Gamification & Full Dashboard K3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans (or `offload-worker` Codex) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver Slice 3 of SAPA (`F6` Tiered Sanctions & `3×24 jam` Appeals; `F7` Rolling 90-Day Points, Tiers & CSMS Leaderboards; `F8` Full 10-Panel Dashboard K3 & Induction Module Editor; `F9` BMKG Weather, K3 Notes & Worker `Info K3` / `Beranda` / `Peringkat` / `Blokir & banding` UI) on Cloudflare Workers + D1 SQLite.

**Architecture:** Completes the `packages/shared`, `apps/api`, and `apps/web` monorepo deployed at `https://myhsse-sapa.havergalcms.workers.dev`. Reuses `2.5s` TanStack Query polling on Dashboard K3, D1 batch atomicity for sanction/appeal/point restoration, and Apple HIG tokens/primitives across all 15 mobile screens and 10 Dashboard K3 panels.

**Tech Stack:** pnpm workspaces, TypeScript, Zod, Vitest, Hono, Cloudflare Workers + Drizzle D1, React 19, TanStack Query, Tailwind CSS v4 + Apple HIG tokens + Radix UI + `motion` + `vaul`.

**Spec:** `docs/superpowers/specs/2026-12-07-sapa-mvp-design.md` and `docs/specs/SAPA_Flowchart_Cara_Kerja_v1.0.md`.

---

## Global Constraints

- **Hosting & DB:** 100% free Cloudflare Workers + Cloudflare D1 (SQLite); Workers Static Assets serves `apps/web/dist` on the same origin as `/api/*`.
- **Realtime:** `2–3s` TanStack Query polling (`refetchInterval: 2500`) on live ops views; no SSE or WebSockets.
- **Photos:** Compressed `<= 50 KB`, max `480px` JPEG/WebP data URLs stored in D1; list/polling endpoints omit photo payloads and fetch on demand.
- **Global Invariants:**
  - **Immediate block + mandatory `3×24 jam` appeal (`F6`):** Level 3 `Blokir sementara` sets `users.accessStatus = "blocked"` immediately; every sanction has a `72h` appeal window; if HSSE misses `72h` SLA, appeal auto-escalates to `Safety Committee CSMS` with an overdue badge (never silent auto-revoke). Accepted appeal revokes sanction, unblocks user, and restores points.
  - **Rolling 90-day points & tiers (`F7`):** `Bronze (0–199)`, `Silver (200–499)`, `Gold (500–999)`, `Platinum (>= 1.000)`; Company CSMS score = average 90d points of its workers; `< 70%` daily induction flagged red for CSMS coaching.
  - **Weather advisory only & Dashboard-only chronology (`F9`):** BMKG + K3 weather notes never publish automatically; general fallback note shows when no new note is published; `incidents_90d.chronology` is exposed **only** on Dashboard K3, never on Worker `Info K3`.
  - **D1 bind-parameter safety:** Chunk `inArray` queries to `<= 80` items.
- **Apple HIG (`apple-design`):** Native system font stack, `rem` spacing, adaptive Light & Dark mode, Pelindo Maritime Blue tint, K3 semantic Green/Amber/Red, translucent chrome, critically damped springs.

## Review Focus

1. **`F6` `72h` SLA expiry auto-escalation:** When an appeal's `deadlineAt < now` and `hsseDecision === "pending"`, `GET /api/sanctions/appeals` / `POST /api/sanctions/appeals/:id/decide` auto-escalates `hsseDecision = "escalated"` for `Safety Committee CSMS` with `isOverdue: true`, never auto-revoking (pinned to Task 1 & Task 2).
2. **Appeal acceptance atomicity & point restoration (`F6`):** Accepting an appeal (`HSSE` or `Safety Committee`) atomically revokes the sanction, restores `users.accessStatus` from `"blocked"` to `"inactive"` (unless another active level-3 block exists), and inserts an `appeal_restore` `+delta` entry in `point_ledger` once via `db.batch([...])` (pinned to Task 2).
3. **Worker `Info K3` must NEVER leak `incidents_90d.chronology` or violator names (`F9`):** `GET /api/weather/info-k3` returns 7-day anonymized violations (no reporter/target names) and 30d/90d zone counts only (`chronology` omitted), while `GET /api/dashboard/overview` includes `chronology` for HSSE/Gate/SC (pinned to Task 3 & Task 4).
4. **BMKG fetch failure resilience (`F9`):** If `BMKG_FORECAST_URL` is unset, unreachable, or returns invalid JSON, `/api/weather/info-k3` falls back cleanly to the latest seeded `weather_snapshots` row without throwing 500 (pinned to Task 3).
5. **Blocked worker routing (`F6`):** A `blocked` worker logging into `WorkerShell` sees Screen 14 (`Blokir & banding`) with active sanction details, `3×24 jam` countdown, and appeal form instead of normal induction (pinned to Task 5).

---

## File Structure Map

- `packages/shared/` — `@sapa/shared`: `src/schemas.ts` (`SanctionSeverity`, `SanctionLevel`, `AppealDecision`, `WeatherTemplateKey`), `src/rules.ts` (`suggestSanctionLevel`, `isAppealSlaExpired`, `selectWeatherTemplate`), `src/__tests__/rules.test.ts`
- `apps/api/` — `@sapa/api`: `src/routes/sanctions.ts` (`/api/sanctions`), `src/routes/points.ts` (`/api/points`), `src/routes/weather.ts` (`/api/weather`), `src/routes/dashboard.ts` (`/api/dashboard`), `src/routes/config.ts` (`/api/config`), `src/routes/reports.ts` (hook `F4 Valid` -> sanction creation when `reportedTargetUserId` is present), `src/index.ts`, `src/__tests__/sanctions-dashboard.test.ts`
- `apps/web/` — `@sapa/web`: `src/pages/BerandaPage.tsx` (Screen 5), `src/pages/InfoK3Page.tsx` (Screens 6/7/8/15), `src/pages/PeringkatPage.tsx` (Screen 11), `src/pages/BlockedAppealPage.tsx` (Screen 14), `src/components/DashboardKpiWeatherPanels.tsx`, `src/components/DashboardHeatmapZonePanels.tsx`, `src/components/DashboardCsmsAppealsPanels.tsx`, `src/pages/DashboardGateQueuePage.tsx` (compose all 10 panels), `src/App.tsx`

---

### Task 1: `@sapa/shared` Slice 3 Schemas & Pure Rule Helpers

**Files:**
- Modify: `packages/shared/src/schemas.ts`, `packages/shared/src/rules.ts`, `packages/shared/src/__tests__/rules.test.ts`

**Interfaces:**
- Consumes: `DEFAULT_CALIBRATION`, `CalibrationConfig`
- Produces:
  - `SanctionSeveritySchema` (`"light"` | `"medium"` | `"heavy"`), `SanctionLevelSchema` (`"1_warning"` | `"2_coaching"` | `"3_temp_block"`), `AppealDecisionSchema` (`"accepted"` | `"rejected"` | `"escalated"`), `WeatherTemplateKeySchema` (`"calm"` | `"moderate"` | `"strong_wind"` | `"heavy_rain"` | `"low_visibility"` | `"general_fallback"`)
  - `suggestSanctionLevel(severity: SanctionSeverity, priorViolations90d: number, config?: CalibrationConfig): { level: SanctionLevel; blockDays: number | null; pointDelta: number }` (`light` -> `1_warning` or `2_coaching` if `>= 2` prior; `medium` -> `2_coaching` or `3_temp_block` (`3` days) if `>= 2` prior; `heavy` -> `3_temp_block` (`3` days first, `7` days if `>= 1` prior))
  - `isAppealSlaExpired(deadlineAt: string, now?: Date): boolean`
  - `selectWeatherTemplate(snapshot: { gustKnots: number; windKnots: number; condition: string; visibilityKm: number }, gustThreshold?: number): WeatherTemplateKey` (`gustKnots >= 25` -> `"strong_wind"`)

- [ ] **Step 1: Write failing tests in `rules.test.ts` (including Review Focus #1 `isAppealSlaExpired`), run `pnpm --filter @sapa/shared test` to verify FAIL**
- [ ] **Step 2: Implement schemas & helpers in `schemas.ts` & `rules.ts`**
- [ ] **Step 3: Run `pnpm --filter @sapa/shared test; pnpm --filter @sapa/shared typecheck` and commit**

---

### Task 2: `F6` Sanctions & `3×24 jam` Appeals API (`/api/sanctions` + `F4` Hook)

**Files:**
- Create: `apps/api/src/routes/sanctions.ts`, `apps/api/src/__tests__/sanctions-dashboard.test.ts`
- Modify: `apps/api/src/routes/reports.ts` (when `decision === "valid"` and `reportedTargetUserId` is set, create `sanctions` row + deduct violation points via `point_ledger`, and set `users.accessStatus = "blocked"` immediately if `level === "3_temp_block"`), `apps/api/src/index.ts`

**Interfaces:**
- Consumes: `requireAuth`, `createD1`, `suggestSanctionLevel`, `isAppealSlaExpired`, `DEFAULT_CALIBRATION`
- Produces:
  - `GET /api/sanctions/my` → current worker's sanctions & appeals
  - `POST /api/sanctions/:id/appeal` (`{ reason, evidencePhotoDataUrl?, witnessNote? }`) → validates ownership, `deadlineAt = created + 72h`, creates `appeals` row & updates `sanctions.status = "appealed"`
  - `GET /api/sanctions/appeals` (`hsse` | `safety_committee`) → lists appeals, auto-escalating any `pending` appeal past `deadlineAt` (`hsseDecision = "escalated"`, `isOverdue: true`)
  - `POST /api/sanctions/appeals/:id/decide` (`hsse` | `safety_committee`, `{ decision }`) → HSSE can choose `accepted` | `rejected` | `escalated`; Safety Committee final `accepted` | `rejected`; `accepted` atomically revokes sanction, unblocks user (if no other active level-3 block), and inserts `appeal_restore` points via `db.batch([...])`

- [ ] **Step 1: Write failing tests in `sanctions-dashboard.test.ts` covering Review Focus #1 & #2**
- [ ] **Step 2: Run `pnpm --filter @sapa/api test` to verify FAIL**
- [ ] **Step 3: Implement `sanctions.ts`, update `reports.ts` sanction hook, mount `/api/sanctions` in `index.ts`**
- [ ] **Step 4: Run `pnpm --filter @sapa/api test; pnpm --filter @sapa/api typecheck` and commit**

---

### Task 3: `F7` Points/Leaderboards & `F9` BMKG Weather / Info K3 API (`/api/points`, `/api/weather`)

**Files:**
- Create: `apps/api/src/routes/points.ts`, `apps/api/src/routes/weather.ts`
- Modify: `apps/api/src/index.ts`, `apps/api/src/__tests__/sanctions-dashboard.test.ts`

**Interfaces:**
- Consumes: `requireAuth`, `createD1`, `computeRolling90dPoints`, `resolveTier`, `selectWeatherTemplate`, `DEFAULT_CALIBRATION`
- Produces:
  - `GET /api/points/me` → rolling 90-day points, `tier`, points to next tier, today's missions (`Induksi harian`, `Misi Fokus`, recent reports)
  - `GET /api/points/leaderboard` → `individual` ranked list + `companies` CSMS leaderboard (average worker 90d points, daily induction `%`, `needsCsmsCoaching: inductionPct < 70`)
  - `GET /api/weather/info-k3` → BMKG forecast (`BMKG_FORECAST_URL` with D1 fallback), suggested template, active K3 weather note (or `general_fallback`), 7-day anonymized validated violations (`Cara aman`, no names), 30d/90d danger zones (**omitting** `incidents_90d.chronology`)
  - `POST /api/weather/notes` (`hsse` only) → publishes K3 weather note + optional weather quiz question

- [ ] **Step 1: Add failing tests in `sanctions-dashboard.test.ts` covering Review Focus #3 & #4 + 90-day leaderboard**
- [ ] **Step 2: Implement `points.ts` & `weather.ts` and mount in `index.ts`**
- [ ] **Step 3: Run `pnpm --filter @sapa/api test; pnpm --filter @sapa/api typecheck` and commit**

---

### Task 4: `F8` Dashboard Overview, Heat Map, Induction Editor & Calibration API (`/api/dashboard`, `/api/config`)

**Files:**
- Create: `apps/api/src/routes/dashboard.ts`, `apps/api/src/routes/config.ts`
- Modify: `apps/api/src/index.ts`, `apps/api/src/__tests__/sanctions-dashboard.test.ts`

**Interfaces:**
- Consumes: `requireAuth`, `createD1`, `CalibrationConfigSchema`, `DEFAULT_CALIBRATION`
- Produces:
  - `GET /api/dashboard/overview` (`gate` | `hsse` | `safety_committee`) → 7 KPI strip metrics, 12-zone aggregate heat map (`density`, `reports7d`, `incidents90d`), 30d/90d danger zones **with** `incidents_90d.chronology`, and draft tomorrow induction module suggestion from validated report clusters
  - `POST /api/dashboard/induction-modules/:id/approve` (`hsse` only) → approves draft module for next-day induction
  - `GET /api/config/calibration` & `PUT /api/config/calibration` (`hsse` only) → read/update `calibration_config`

- [ ] **Step 1: Add failing tests in `sanctions-dashboard.test.ts` for `/api/dashboard/overview` KPIs, chronology presence, module approval, and calibration update**
- [ ] **Step 2: Implement `dashboard.ts` & `config.ts`, mount in `index.ts`**
- [ ] **Step 3: Run `pnpm --filter @sapa/api test; pnpm --filter @sapa/api typecheck` and commit**

---

### Task 5: Worker `Beranda`, `Info K3`, `Peringkat` & `Blokir & Banding` UI

**Files:**
- Create: `apps/web/src/pages/BerandaPage.tsx`, `apps/web/src/pages/InfoK3Page.tsx`, `apps/web/src/pages/PeringkatPage.tsx`, `apps/web/src/pages/BlockedAppealPage.tsx`
- Modify: `apps/web/src/App.tsx`, `apps/web/src/shells/WorkerShell.tsx`

**Interfaces:**
- Consumes: `/api/points/me`, `/api/points/leaderboard`, `/api/weather/info-k3`, `/api/sanctions/my`, `/api/sanctions/:id/appeal`
- Produces:
  - `BerandaPage` (`/worker`, Screen 5): Tier card (`GOLD · 640`, points to next tier), weather summary, active zone alert, `MISI HARI INI`, dual CTAs (`Tegur / lapor`, `Stop Work`).
  - `InfoK3Page` (`/worker/info`, Screens 6/7/8/15): Tabs `Cuaca` | `Pelanggaran` (`Semua` / `Zona saya`, anonymized 7d) | `Zona rawan` (30d/90d ranked).
  - `PeringkatPage` (`/worker/peringkat`, Screen 11): `Individu` / `Perusahaan` (CSMS) tabs.
  - `BlockedAppealPage` (`/worker/blocked`, Screen 14): Shown automatically when `user.accessStatus === "blocked"` (Review Focus #5) with `3×24 jam` countdown, appeal reason + optional photo/witness form, and coaching module link.

- [ ] **Step 1: Implement all 4 worker pages and wire routes + blocked redirect in `App.tsx` / `WorkerShell.tsx`**
- [ ] **Step 2: Run `pnpm --filter @sapa/web typecheck; pnpm --filter @sapa/web build` and commit**

---

### Task 6: Full 10-Panel Dashboard K3 & Slice 3 Verification

**Files:**
- Create: `apps/web/src/components/DashboardKpiWeatherPanels.tsx`, `apps/web/src/components/DashboardHeatmapZonePanels.tsx`, `apps/web/src/components/DashboardCsmsAppealsPanels.tsx`
- Modify: `apps/web/src/pages/DashboardGateQueuePage.tsx`

**Interfaces:**
- Consumes: `/api/dashboard/overview`, `/api/dashboard/induction-modules/:id/approve`, `/api/weather/notes`, `/api/points/leaderboard`, `/api/sanctions/appeals`, `/api/sanctions/appeals/:id/decide`, `/api/config/calibration`
- Produces: Complete 10-panel `SAPA · Dashboard K3` view on `/dashboard` (Stop Work banner, 7-card KPI strip, BMKG Weather & K3 Note Editor, Danger Zones + 90d Chronology, 12-zone Heat Map toggle, Gate APD queue, Report Validation queue, CSMS Company Leaderboard with `< 70%` red flag, `3×24 jam` Appeals Queue with HSSE & Safety Committee actions, Tomorrow Induction Draft Editor).

- [ ] **Step 1: Implement the remaining Dashboard K3 panels and compose all 10 panels in `DashboardGateQueuePage.tsx`**
- [ ] **Step 2: Run `pnpm typecheck; pnpm -r test; pnpm build` and commit**
