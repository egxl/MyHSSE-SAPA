# SAPA Slice 2 — Operating Zone, Reporting & Stop Work Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver Slice 2 of SAPA (`F3` Operating Zone motion lock, headset alert, aggregate zone pings & `+5` Misi Fokus; `F4` Tegur/Lapor with IndexedDB offline queue, anonymous near-miss, 60-min auto-merge & HSSE validation; `F5` Stop Work Authority with offline queue & live Dashboard K3 red banner).

**Architecture:** Extends the existing Cloudflare Workers + D1 + React PWA monorepo (`packages/shared`, `apps/api`, `apps/web`) deployed at `https://myhsse-sapa.havergalcms.workers.dev`. Both `F4` reports and `F5` Stop Work share an `idb` IndexedDB offline queue with `clientId` idempotency so safety actions never block on poor port signal, while Dashboard K3 polls every `2.5s` for live Stop Work and report validation queues.

**Tech Stack:** pnpm workspaces, TypeScript, Zod, Vitest, Hono, Cloudflare Workers + Drizzle D1, React 19, TanStack Query (`2.5s` polling), `idb` (IndexedDB), Tailwind CSS v4 + Apple HIG tokens + `motion` + `vaul`.

**Spec:** `docs/superpowers/specs/2026-12-07-sapa-mvp-design.md` and `docs/specs/SAPA_Flowchart_Cara_Kerja_v1.0.md`.

---

## Global Constraints

- **Hosting & DB:** 100% free Cloudflare Workers + Cloudflare D1 (SQLite); Workers Static Assets serves `apps/web/dist` on the same origin as `/api/*`.
- **Realtime:** `2–3s` TanStack Query polling (`refetchInterval: 2500`) on live ops views (`Stop Work aktif` banner, `Antrean validasi laporan`); no SSE or WebSockets.
- **Photos:** Compressed `<= 50 KB`, max `480px` JPEG/WebP data URLs stored in D1; list/polling endpoints omit photo payloads and fetch them on demand in detail/review modals.
- **Global Invariants:**
  - **No phone in operating zone:** SAPA locks (`Anda sedang berjalan`) when walking/driving motion is detected; Misi Fokus (`+5`) is awarded automatically on gate exit only if SAPA was not opened in operating zone and had no headset warning (**exempt** when opening `F5` Stop Work).
  - **Human validation gate:** `F4` reports (`+15` or `50%` if `> 1 shift` late; `-20` if `Palsu`) and `F5` Stop Work (`+25` or `0`, **never** sanctions reporter) only award/deduct points after HSSE validation.
  - **Reporting rules:** Unlimited daily reports; `near_miss` may be submitted anonymously (`reporterId = null`) and reporter is never sanctioned; similar reports (`zoneId` + `category` within `60 min`) auto-merge; offline queue via `idb`.
  - **Demo simulator:** Gated behind `ENABLE_DEMO_SIM=true` (API) and `VITE_ENABLE_DEMO_SIM=true` (Web).
- **Apple HIG (`apple-design`):** Native system font stack, `rem` spacing, adaptive Light & Dark mode, K3 semantic Green/Amber/Red, translucent chrome, critically damped springs, and frame-synced `navigator.vibrate` haptics on headset warning (`F3`) and Stop Work confirmation (`F5`).

## Review Focus

1. **`F5` Stop Work in operating zone must NOT fail Misi Fokus:** Opening/submitting Stop Work while inside an operating zone is exempt from failing Misi Fokus (`F3`), whereas opening normal tabs or triggering a headset warning fails it (pinned to Task 1 & Task 2).
2. **Offline `clientId` idempotency for `F4` & `F5`:** Re-flushing the same `clientId` from IndexedDB on flaky reconnects returns the existing record without creating duplicate reports, duplicate Stop Work banners, or duplicate merged entries (pinned to Task 3 & Task 4).
3. **Anonymous `near_miss` protection (`F4`):** Submitting `isAnonymous: true` is allowed **only** for `category === "near_miss"` (non-near-miss anonymous returns `400`), stores `reporterId = null`, and never deducts `-20` even if marked `invalid` (pinned to Task 3).
4. **Auto-merge fan-out (`F4`):** When HSSE marks a merged group `Valid` or `Palsu`, all non-anonymous reporters in that `mergedGroupId` receive their respective `+15` (`×50%` if `isLateShift`) or `-20` once, and re-validating returns `409 ALREADY_VALIDATED` (pinned to Task 3).
5. **Offline queue survives offline -> online recovery (`F4` & `F5`):** Submitting `Lapor` or `Stop Work` while `navigator.onLine === false` (or on network failure) persists to `idb` and auto-flushes in FIFO order when `online` fires without losing photos or `clientId` (pinned to Task 5).

---

## File Structure Map

- `packages/shared/` — `@sapa/shared`: `src/schemas.ts` (extend with `ReportCategory`, `StopWorkHazardType`, `ReportDecision`), `src/rules.ts` (`computeReportPoints`, `shouldMergeReports`, `evaluateFocusMission`), `src/__tests__/rules.test.ts`
- `apps/api/` — `@sapa/api`: `src/routes/zones.ts` (`/api/zones`), `src/routes/reports.ts` (`/api/reports`), `src/routes/stop-work.ts` (`/api/stop-work`), `src/index.ts`, `src/__tests__/field-ops.test.ts`
- `apps/web/` — `@sapa/web`: `src/lib/offlineQueue.ts`, `src/components/SimulatorSheet.tsx` (extend with zone/motion/headset/gate-exit), `src/components/MotionLockOverlay.tsx`, `src/shells/WorkerShell.tsx` (motion lock + headset alert banner), `src/pages/LaporPage.tsx`, `src/pages/StopWorkPage.tsx`, `src/pages/DashboardGateQueuePage.tsx` (or `DashboardPage.tsx` integrating top red `Stop Work aktif` banner + `Antrean validasi laporan` + Gate APD queue), `src/App.tsx`

---

### Task 1: `@sapa/shared` Slice 2 Schemas & Pure Rule Helpers

**Files:**
- Modify: `packages/shared/src/schemas.ts`, `packages/shared/src/rules.ts`, `packages/shared/src/index.ts`, `packages/shared/src/__tests__/rules.test.ts`

**Interfaces:**
- Consumes: `DEFAULT_CALIBRATION`, `CalibrationConfig` from Task 1 of Slice 1
- Produces:
  - `ReportCategory` (`"ppe_incomplete"` | `"tool_lane_walk"` | `"phone_headset"` | `"near_miss"`), `StopWorkHazardType` (`"blind_spot"` | `"unstable_load"` | `"severe_weather"` | `"other_life_threat"`), `ReportDecision` (`"valid"` | `"invalid"` | `"fake"`)
  - `computeReportPoints(decision: ReportDecision, isLateShift: boolean, config?: CalibrationConfig["points"]): number` (`+15`, `7.5` rounded to `8` or `Math.round(15 * 0.5)` = `8` if late; `0` if invalid; `-20` if fake)
  - `shouldMergeReports(a: { zoneId: string; category: ReportCategory; createdAt: string }, b: { zoneId: string; category: ReportCategory; createdAt: string }, windowMinutes?: number): boolean`
  - `evaluateFocusMission(input: { openedInOperatingZone: boolean; headsetWarned: boolean; stopWorkExempted: boolean }): boolean`

- [ ] **Step 1: Write failing tests in `packages/shared/src/__tests__/rules.test.ts`**

Test `computeReportPoints` (`valid` = `15`, late `valid` = `8`, `invalid` = `0`, `fake` = `-20`), `shouldMergeReports` (`<= 60 min` same zone/category = `true`, `> 60 min` or different category = `false`), and `evaluateFocusMission` (Stop Work exempt = `true` when no headset/normal-open violation; headset = `false`).

- [ ] **Step 2: Run `pnpm --filter @sapa/shared test` to verify FAIL**

- [ ] **Step 3: Implement schemas & helpers in `schemas.ts`, `rules.ts`, `index.ts`**

- [ ] **Step 4: Run `pnpm --filter @sapa/shared test; pnpm --filter @sapa/shared typecheck`**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/shared
git commit -m "feat(shared): add F3-F5 schemas, report merge, late-shift, and Misi Fokus rules"
```

---

### Task 2: `F3` Operating Zone API (`/api/zones`)

**Files:**
- Create: `apps/api/src/routes/zones.ts`, `apps/api/src/__tests__/field-ops.test.ts`
- Modify: `apps/api/src/index.ts`

**Interfaces:**
- Consumes: `requireAuth`, `createD1`, `evaluateFocusMission`, `DEFAULT_CALIBRATION`
- Produces:
  - `GET /api/zones` → lists all 12 seeded zones (`id`, `code`, `name`, `isToolZone`)
  - `POST /api/zones/ping` (`{ zoneId, openedInOperatingZone?, headsetConnected? }`) → records aggregate `zone_presence` row; if `headsetConnected` in tool zone or `openedInOperatingZone` (non-Stop-Work), records `focusMissionFailedReason` on active `induction_sessions`
  - `POST /api/zones/exit` → ends active `induction_sessions` (`status = "exited"`, `exitedAt = now`), sets `users.accessStatus = "inactive"` (unless `"blocked"`), evaluates `evaluateFocusMission` (exempting `stop_work_events` opened by this user during the session), and atomically awards `+5` in `point_ledger` via `db.batch([...])`

- [ ] **Step 1: Write failing tests in `apps/api/src/__tests__/field-ops.test.ts` (including Review Focus #1: `F5` Stop Work does NOT fail Misi Fokus, while headset warning DOES)**

- [ ] **Step 2: Run `pnpm --filter @sapa/api test` to verify FAIL**

- [ ] **Step 3: Implement `apps/api/src/routes/zones.ts` and mount `/api/zones` in `apps/api/src/index.ts`**

- [ ] **Step 4: Run `pnpm --filter @sapa/api test; pnpm --filter @sapa/api typecheck`**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src
git commit -m "feat(api): add F3 operating zone pings, headset/motion tracking, and Misi Fokus exit"
```

---

### Task 3: `F4` Tegur & Lapor API (`/api/reports`)

**Files:**
- Create: `apps/api/src/routes/reports.ts`
- Modify: `apps/api/src/index.ts`, `apps/api/src/__tests__/field-ops.test.ts`

**Interfaces:**
- Consumes: `requireAuth`, `createD1`, `shouldMergeReports`, `computeReportPoints`, `DEFAULT_CALIBRATION`
- Produces:
  - `POST /api/reports` (`{ clientId, zoneId, category, incidentTime, description, isAnonymous?, reportedTargetUserId?, photoDataUrl?, isLateShift? }`) → idempotent on `clientId` (returns existing `200`), enforces `isAnonymous` only for `near_miss` (`400` otherwise), auto-merges into existing pending `mergedGroupId` within 60 min for same `zoneId` + `category`
  - `GET /api/reports/queue` (`hsse` only) → pending & recent reports grouped by `mergedGroupId`, **omitting** `photoRef` (returns `hasPhoto: boolean`)
  - `GET /api/reports/:id/photo` (`hsse` only) → on-demand `photoRef`
  - `POST /api/reports/:id/validate` (`hsse` only, `{ decision: "valid" | "invalid" | "fake", reportedTargetUserId?, sanctionSeverity?, safeWayTip? }`) → atomic `409 ALREADY_VALIDATED` guard; updates all reports in `mergedGroupId`; awards `+15` (`8` if late) or `-20` (for `fake`, never on anonymous `near_miss`) to each non-anonymous reporter in group via `point_ledger`

- [ ] **Step 1: Add failing tests in `field-ops.test.ts` covering Review Focus #2, #3, and #4**

- [ ] **Step 2: Run `pnpm --filter @sapa/api test` to verify FAIL**

- [ ] **Step 3: Implement `apps/api/src/routes/reports.ts` and mount `/api/reports` in `apps/api/src/index.ts`**

- [ ] **Step 4: Run `pnpm --filter @sapa/api test; pnpm --filter @sapa/api typecheck`**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src
git commit -m "feat(api): implement F4 Tegur/Lapor idempotent submit, 60m auto-merge, and HSSE validation"
```

---

### Task 4: `F5` Stop Work Authority API (`/api/stop-work`)

**Files:**
- Create: `apps/api/src/routes/stop-work.ts`
- Modify: `apps/api/src/index.ts`, `apps/api/src/__tests__/field-ops.test.ts`

**Interfaces:**
- Consumes: `requireAuth`, `createD1`, `DEFAULT_CALIBRATION`
- Produces:
  - `POST /api/stop-work` (`{ clientId, zoneId, hazardType, gpsDetected? }`) → idempotent on `clientId`, creates `status = "active"` Stop Work event
  - `GET /api/stop-work/active` → active & recently cleared events awaiting validation (for Dashboard K3 `2.5s` polling)
  - `POST /api/stop-work/:id/clear` (`hsse` only) → transitions `active -> cleared` (`Konfirmasi aman, lanjut kerja`), `409` if not `active`
  - `POST /api/stop-work/:id/validate` (`hsse` only, `{ validated: boolean }`) → transitions `cleared -> validated` (`+25` in `point_ledger`) or `unvalidated` (`0` points, **no sanction**), `409` if already validated

- [ ] **Step 1: Add failing tests in `field-ops.test.ts` for `clientId` idempotency, `clear`, and `validate` (`+25` vs `0` protected)**

- [ ] **Step 2: Run `pnpm --filter @sapa/api test` to verify FAIL**

- [ ] **Step 3: Implement `apps/api/src/routes/stop-work.ts` and mount `/api/stop-work` in `apps/api/src/index.ts`**

- [ ] **Step 4: Run `pnpm --filter @sapa/api test; pnpm --filter @sapa/api typecheck`**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src
git commit -m "feat(api): implement F5 Stop Work Authority trigger, clear, and protected validation"
```

---

### Task 5: Offline Queue (`idb`), `F3` Zone Guards, `F4` Lapor & `F5` Stop Work Worker UI

**Files:**
- Modify: `apps/web/package.json`, `apps/web/src/components/SimulatorSheet.tsx`, `apps/web/src/shells/WorkerShell.tsx`, `apps/web/src/App.tsx`
- Create: `apps/web/src/lib/offlineQueue.ts`, `apps/web/src/components/MotionLockOverlay.tsx`, `apps/web/src/pages/LaporPage.tsx`, `apps/web/src/pages/StopWorkPage.tsx`

**Interfaces:**
- Consumes: Task 2 `/api/zones/*`, Task 3 `/api/reports`, Task 4 `/api/stop-work`, `CameraCapture`, `AppleButton`, `GlassCard`
- Produces:
  - `offlineQueue.ts` (`enqueueOfflineAction`, `flushOfflineQueue`, `useOfflineQueueCount`): `idb` store queuing `F4` and `F5` payloads with `clientId` and auto-flushing on `window` `"online"` event.
  - `SimulatorSheet.tsx`: Extended with GPS zone selector (12 zones), `Sedang berjalan/berkendara` toggle, `Headset tersambung` toggle, and `Keluar Gate (Akhiri Shift)` button calling `POST /api/zones/exit`.
  - `MotionLockOverlay.tsx` (Screen 12) + red `Lepas headset sekarang` banner with `navigator.vibrate` (Screen 13) inside `WorkerShell.tsx` (note: Stop Work emergency link remains accessible from safe-stop).
  - `LaporPage.tsx` (`/worker/lapor`, Screen 9) & `StopWorkPage.tsx` (`/worker/stop-work`, Screen 10) wired in `App.tsx`.

- [ ] **Step 1: Add `idb` to `apps/web/package.json` and implement `offlineQueue.ts`**

- [ ] **Step 2: Extend `SimulatorSheet.tsx` & `WorkerShell.tsx` with `F3` motion lock, headset alert + vibration, and gate exit**

- [ ] **Step 3: Implement `LaporPage.tsx` & `StopWorkPage.tsx` and wire routes in `App.tsx`**

- [ ] **Step 4: Run `pnpm --filter @sapa/web typecheck; pnpm --filter @sapa/web build`**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web pnpm-lock.yaml
git commit -m "feat(web): add idb offline queue, F3 zone lock/headset alerts, F4 Lapor, and F5 Stop Work UI"
```

---

### Task 6: Dashboard K3 Live Stop Work Banner, Report Validation Queue & Slice 2 Verification

**Files:**
- Modify: `apps/web/src/pages/DashboardGateQueuePage.tsx` (or extract shared `DashboardConsolePage.tsx` composing Stop Work banner + Gate APD queue + Report validation queue), `apps/web/src/App.tsx`

**Interfaces:**
- Consumes: `/api/stop-work/active`, `/api/stop-work/:id/clear`, `/api/stop-work/:id/validate`, `/api/reports/queue`, `/api/reports/:id/photo`, `/api/reports/:id/validate`
- Produces:
  - Top red `Stop Work aktif` banner (`2.5s` polling) with `Sembunyikan Stop Work` toggle, `Konfirmasi aman, lanjut kerja`, and `+25` / `0` validation buttons.
  - `Antrean validasi laporan` panel (`2.5s` polling) showing merged group counts, on-demand photo modal, optional violator picker, `Cara aman` tip input, and `Valid · pelapor +15` / `Tidak valid` / `Laporan palsu · −20` actions.

- [ ] **Step 1: Implement Stop Work live banner and Report Validation Queue panel on `/dashboard`**

- [ ] **Step 2: Run full workspace verification**

Run: `pnpm typecheck; pnpm -r test; pnpm build`
Expected: 0 TS errors, all shared + API tests pass, `apps/web` builds cleanly.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src
git commit -m "feat(web): add Dashboard K3 live Stop Work banner and report validation queue"
```
