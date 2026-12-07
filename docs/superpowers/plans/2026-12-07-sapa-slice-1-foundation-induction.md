# SAPA Slice 1 — Foundation, Auth & Gate Induction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the working Slice 1 vertical slice of SAPA (`F1` Registration & Face Verification, `F2a` PPE Check + Gate Officer Review Queue, `F2b` Weather Briefing + Video + Quiz) on Cloudflare Workers + D1 SQLite with the Apple HIG design system.

**Architecture:** Feature-sliced TypeScript monorepo (`packages/shared` Zod schemas & pure rules, `apps/api` Hono on Cloudflare Workers + Drizzle D1 + Workers Static Assets, `apps/web` React 19 + Vite PWA + TanStack Query `2–3s` polling). Demo-only pilot deployed 100% free on a single Cloudflare Workers URL with `POST /api/sim/reset` seed reset and an env-gated `SimulatorSheet` for deterministic AI/camera/sensor demos.

**Tech Stack:** pnpm workspaces, TypeScript, Zod, Vitest, Hono, Cloudflare Workers (`wrangler`), Drizzle ORM (`drizzle-orm/d1`), React 19, Vite, `vite-plugin-pwa`, Tailwind CSS v4, Radix UI, `motion`, `vaul`, TanStack Query.

**Spec:** `docs/superpowers/specs/2026-12-07-sapa-mvp-design.md` and `docs/specs/SAPA_Flowchart_Cara_Kerja_v1.0.md`.

---

## Global Constraints

- **Hosting & DB:** 100% free Cloudflare Workers + Cloudflare D1 (SQLite); Workers Static Assets serves `apps/web/dist` on the same origin as `/api/*`.
- **Realtime:** `2–3s` TanStack Query polling on live ops views (Gate APD review queue); no SSE or WebSockets.
- **Photos:** Compressed `<= 50 KB`, max `480px` JPEG/WebP data URLs stored in D1; list/polling endpoints omit photo payloads and fetch them on demand in detail/review modals.
- **Global Invariants:**
  - Human-in-the-loop for low-confidence AI (`ragu` routes to Gate Officer queue, target `<= 5 menit`; never auto-reject).
  - Human validation gate for points/sanctions except automatic `+10` induction (`F2b`) and `+5` Misi Fokus (`F3`).
  - Weather is advisory only (terminal supervisor decides operations).
  - Demo simulator & demo account switcher gated behind `ENABLE_DEMO_SIM=true` (API) and `VITE_ENABLE_DEMO_SIM=true` (Web).
- **Apple HIG (`apple-design`):** Native system font stack (`-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`), `rem` spacing, adaptive Light & Dark mode, Pelindo Maritime Blue primary tint, K3 semantic Green/Amber/Red, translucent chrome (`backdrop-filter: blur(20px) saturate(180%)`), critically damped springs (`damping: 1.0`, `response: 0.3–0.4`), and `@media (prefers-reduced-motion)`, `(prefers-reduced-transparency)`, `(prefers-contrast: more)`.

## Review Focus

1. **Blocked worker attempting `F2a`:** API `POST /api/induction/ppe-check` returns `403` (`ACCESS_BLOCKED`) and UI routes to Blocked state instead of starting induction (pinned to Task 4 & Task 6).
2. **`F1` face liveness failing twice:** 2nd failure in `POST /api/induction/f1/verify` automatically sets `escalatedToGate = true` for Gate Officer manual verification instead of infinite retry (pinned to Task 4).
3. **Already-active daily induction:** Worker with `status = "active"` and `expiresAt > now` calling `POST /api/induction/ppe-check` short-circuits to `Akses tetap aktif (maks. 24 jam)` without duplicating `+10` points (pinned to Task 4).
4. **Gate Officer double-click / race on APD review:** `POST /api/induction/gate-queue/:checkId/decide` rejects already-decided checks with `409 Conflict` without double-mutating session state (pinned to Task 4).
5. **Camera permission denied or missing webcam:** `CameraCapture` catches `NotAllowedError` / `NotFoundError` and offers one-tap `SimulatorSheet` sample capture so demos never dead-end (pinned to Task 6).

---

## File Structure Map

- `packages/shared/` — `@sapa/shared`: `src/schemas.ts`, `src/rules.ts`, `src/index.ts`, `vitest.config.ts`, `src/__tests__/rules.test.ts`
- `apps/api/` — `@sapa/api`: `wrangler.jsonc`, `drizzle.config.ts`, `src/db/schema.ts`, `src/db/seed.ts`, `src/lib/session.ts`, `src/middleware/auth.ts`, `src/routes/auth.ts`, `src/routes/induction.ts`, `src/routes/sim.ts`, `src/index.ts`, `src/__tests__/auth-induction.test.ts`
- `apps/web/` — `@sapa/web`: `src/ui/tokens.css`, `src/ui/primitives.tsx`, `src/shells/WorkerShell.tsx`, `src/shells/DashboardShell.tsx`, `src/lib/api.ts`, `src/components/CameraCapture.tsx`, `src/components/SimulatorSheet.tsx`, `src/pages/LoginPage.tsx`, `src/pages/F1RegistrationPage.tsx`, `src/pages/F2aPpeCheckPage.tsx`, `src/pages/F2bBriefingQuizPage.tsx`, `src/pages/DashboardGateQueuePage.tsx`, `src/App.tsx`

---

### Task 1: `@sapa/shared` Domain Schemas, Calibration Defaults & Pure Rule Calculators

**Files:**
- Modify: `packages/shared/package.json`, `packages/shared/src/index.ts`
- Create: `packages/shared/src/schemas.ts`, `packages/shared/src/rules.ts`, `packages/shared/vitest.config.ts`, `packages/shared/src/__tests__/rules.test.ts`

**Interfaces:**
- Consumes: none
- Produces:
  - `UserRole`, `AccessStatus`, `PpeAiOutcome`, `TierName`, `CalibrationConfig`, `DEFAULT_CALIBRATION` (`schemas.ts`)
  - `computePpeOutcome(scores: { face: number; helmet: number; vest: number; boots: number }, thresholds?: { pass: number; review: number }): PpeAiOutcome`
  - `resolveTier(points90d: number, thresholds?: CalibrationConfig["tiers"]): TierName`
  - `computeRolling90dPoints(entries: Array<{ delta: number; occurredAt: string }>, now?: Date): number`
  - `isInductionActive(session: { status: string; expiresAt: string | null } | null, now?: Date): boolean`

- [ ] **Step 1: Write the failing tests in `packages/shared/src/__tests__/rules.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import {
  computePpeOutcome,
  computeRolling90dPoints,
  isInductionActive,
  resolveTier,
} from "../rules";

describe("SAPA shared rules", () => {
  it("classifies PPE outcomes as passed, review, or incomplete", () => {
    expect(computePpeOutcome({ face: 0.97, helmet: 0.96, vest: 0.91, boots: 0.88 })).toBe("passed");
    expect(computePpeOutcome({ face: 0.9, helmet: 0.85, vest: 0.52, boots: 0.88 })).toBe("review");
    expect(computePpeOutcome({ face: 0.9, helmet: 0.9, vest: 0.2, boots: 0.85 })).toBe("incomplete");
  });

  it("resolves rolling 90-day points and tiers per v1.0 thresholds", () => {
    const now = new Date("2026-12-07T08:00:00Z");
    const total = computeRolling90dPoints(
      [
        { delta: 640, occurredAt: "2026-11-01T00:00:00Z" },
        { delta: 500, occurredAt: "2026-08-01T00:00:00Z" }, // > 90 days ago
      ],
      now
    );
    expect(total).toBe(640);
    expect(resolveTier(199)).toBe("Bronze");
    expect(resolveTier(200)).toBe("Silver");
    expect(resolveTier(640)).toBe("Gold");
    expect(resolveTier(1000)).toBe("Platinum");
  });

  it("checks active 24h induction window", () => {
    const now = new Date("2026-12-07T08:00:00Z");
    expect(isInductionActive({ status: "active", expiresAt: "2026-12-08T07:00:00Z" }, now)).toBe(true);
    expect(isInductionActive({ status: "active", expiresAt: "2026-12-07T07:00:00Z" }, now)).toBe(false);
    expect(isInductionActive({ status: "exited", expiresAt: "2026-12-08T07:00:00Z" }, now)).toBe(false);
  });
});
```

- [ ] **Step 2: Add `zod` and `vitest` to `packages/shared/package.json`, install, and run `pnpm --filter @sapa/shared test` to confirm FAIL**

Run: `pnpm install; pnpm --filter @sapa/shared test`
Expected: FAIL (`Cannot find module '../rules'`).

- [ ] **Step 3: Implement `packages/shared/src/schemas.ts`, `packages/shared/src/rules.ts`, and re-export from `packages/shared/src/index.ts`**

Pin `DEFAULT_CALIBRATION` to spec v1.0 numbers: `induction: 10`, `focusMission: 5`, `reportValid: 15`, `stopWorkValid: 25`, `violationLight: -10`, `violationMedium: -25`, `violationHeavy: -50`, `fakeReport: -20`, `tiers: { silver: 200, gold: 500, platinum: 1000 }`, `ppeThresholds: { pass: 0.75, review: 0.45 }`, `gustKnotsAlert: 25`, `csmsInductionMinPct: 70`.

- [ ] **Step 4: Run `pnpm --filter @sapa/shared test && pnpm --filter @sapa/shared typecheck`**

Expected: PASS (3/3 tests, 0 TS errors).

- [ ] **Step 5: Commit**

```bash
git add packages/shared pnpm-lock.yaml
git commit -m "feat(shared): add SAPA domain schemas, calibration defaults, and rule calculators"
```

---

### Task 2: Cloudflare Workers + D1 Setup, Drizzle Schema & v1.0 Seed / Reset Endpoint

**Files:**
- Modify: `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/drizzle.config.ts`, `apps/api/src/db/schema.ts`, `apps/api/src/db/index.ts`, `apps/api/src/index.ts`
- Create: `apps/api/wrangler.jsonc`, `apps/api/src/db/seed.ts`, `apps/api/src/routes/sim.ts`, `apps/api/drizzle/0000_init.sql`

**Interfaces:**
- Consumes: `DEFAULT_CALIBRATION` from `@sapa/shared`
- Produces:
  - `Env` type (`DB: D1Database`, `ASSETS: Fetcher`, `SESSION_SECRET: string`, `ENABLE_DEMO_SIM: string`)
  - `createD1(d1: D1Database)` returning `DrizzleD1Database<typeof schema>`
  - `seedDemoDatabase(db: DrizzleD1Database<typeof schema>): Promise<void>` (idempotent reset seeding v1.0 prototype data: companies `PBM A`, `Koperasi TKBM 1`, `Angkutan B`, `PBM B`, `Vendor las C`; users including `MH-27-04812` Joko S., Gate Officer, HSSE Officer, Safety Committee; 12 port zones; `calibration_config`; sample `induction_modules`; sample `weather_snapshots` + `weather_notes`)
  - `POST /api/sim/reset` (env-gated by `ENABLE_DEMO_SIM === "true"`)

- [ ] **Step 1: Update `apps/api/package.json` to Cloudflare Workers + D1**

Replace `@hono/node-server`, `better-sqlite3`, `@types/better-sqlite3`, `tsx` with `wrangler`, `@cloudflare/workers-types`, and `vitest` (`@cloudflare/vitest-pool-workers` or in-memory D1/SQLite test helper — use `wrangler` + `drizzle-orm/d1`). Update `apps/api/tsconfig.json` `types` to `["@cloudflare/workers-types"]`.

- [ ] **Step 2: Create `apps/api/wrangler.jsonc` and update `apps/api/drizzle.config.ts`**

Configure `wrangler.jsonc` with `name: "myhsse-sapa"`, `main: "src/index.ts"`, `compatibility_date: "2025-12-01"`, `assets: { directory: "../web/dist", binding: "ASSETS", not_found_handling: "single-page-application" }`, `d1_databases: [{ binding: "DB", database_name: "sapa-db", database_id: "local-dev-db" }]`, and `vars: { ENABLE_DEMO_SIM: "true" }`.

- [ ] **Step 3: Implement all 16 Drizzle D1 tables in `apps/api/src/db/schema.ts` and `createD1` in `apps/api/src/db/index.ts`**

Tables match Design Doc Section 6 (`companies`, `users`, `calibration_config`, `zones`, `induction_modules`, `induction_sessions`, `ppe_checks`, `zone_presence`, `reports`, `stop_work_events`, `sanctions`, `appeals`, `point_ledger`, `weather_snapshots`, `weather_notes`, `incidents_90d`). Generate SQL migration via `pnpm --filter @sapa/api exec drizzle-kit generate`.

- [ ] **Step 4: Implement `seedDemoDatabase` in `apps/api/src/db/seed.ts` and `POST /api/sim/reset` in `apps/api/src/routes/sim.ts`**

Ensure `apps/api/src/index.ts` mounts `/api/health`, `/api/sim`, and falls back to `c.env.ASSETS.fetch(c.req.raw)` for non-`/api/*` requests.

- [ ] **Step 5: Verify migration applies locally in Wrangler D1 and `typecheck` passes**

Run: `pnpm install; pnpm --filter @sapa/api exec wrangler d1 migrations apply sapa-db --local; pnpm --filter @sapa/api typecheck`
Expected: Migration applies cleanly and `tsc --noEmit` exits 0.

- [ ] **Step 6: Commit**

```bash
git add apps/api pnpm-lock.yaml
git commit -m "feat(api): configure Cloudflare Workers, Drizzle D1 schema, and v1.0 demo seed"
```

---

### Task 3: Auth, Signed Cookie Sessions, RBAC Middleware & Demo Switcher (`/api/auth`)

**Files:**
- Create: `apps/api/src/lib/session.ts`, `apps/api/src/middleware/auth.ts`, `apps/api/src/routes/auth.ts`
- Modify: `apps/api/src/index.ts`
- Test: `apps/api/src/__tests__/auth-induction.test.ts`

**Interfaces:**
- Consumes: `Env`, `createD1`, `users` from Task 2; `UserRole` from `@sapa/shared`
- Produces:
  - `signSessionCookie(payload: { userId: string; role: UserRole }, secret: string): Promise<string>` (Web Crypto HMAC-SHA256, Workers-native)
  - `requireAuth(allowedRoles?: UserRole[]): MiddlewareHandler` (sets `c.get("user")`)
  - Routes: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/demo-switch` (gated by `ENABLE_DEMO_SIM === "true"`)

- [ ] **Step 1: Write failing tests in `apps/api/src/__tests__/auth-induction.test.ts` for login, cookie verification, RBAC `403`, and `demo-switch` gating**

Test:
1. `POST /api/auth/login` with `myhsseId: "MH-27-04812"` and valid seeded PIN sets `HttpOnly` cookie and returns user profile.
2. `POST /api/auth/demo-switch` returns `403` when `ENABLE_DEMO_SIM !== "true"` and `200` with switched session cookie when `"true"`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @sapa/api test`
Expected: FAIL (`Cannot find module '../routes/auth'`).

- [ ] **Step 3: Implement `session.ts`, `middleware/auth.ts`, `routes/auth.ts`, and mount `/api/auth` in `apps/api/src/index.ts`**

Use `crypto.subtle` HMAC-SHA256 for signed `sapa_session` cookie (no Node `crypto` dependency).

- [ ] **Step 4: Run `pnpm --filter @sapa/api test && pnpm --filter @sapa/api typecheck`**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src
git commit -m "feat(api): add HMAC cookie auth, RBAC middleware, and env-gated demo switcher"
```

---

### Task 4: `F1`, `F2a`, `F2b` Induction & Gate APD Review Queue API (`/api/induction`)

**Files:**
- Create: `apps/api/src/routes/induction.ts`
- Modify: `apps/api/src/index.ts`, `apps/api/src/__tests__/auth-induction.test.ts`

**Interfaces:**
- Consumes: `requireAuth`, `createD1`, `computePpeOutcome`, `isInductionActive`, `DEFAULT_CALIBRATION`
- Produces:
  - `POST /api/induction/f1/lookup` (`myhsseId`) → worker + company info
  - `POST /api/induction/f1/verify` (`uuPdpConsent`, `livenessPassed`, `simOutcome?`) → verifies face or increments `faceFailCount`; on 2nd failure sets `escalatedToGate: true`
  - `GET /api/induction/status` → current user's active session (`F2a`/`F2b` progress, `expiresAt`, `accessStatus`)
  - `POST /api/induction/ppe-check` (`selfieDataUrl`, `bootsDataUrl`, `checklist`, `declarationAccepted`, `simScores?`) → blocks `403 ACCESS_BLOCKED` if `user.accessStatus === "blocked"`; short-circuits if active 24h session exists; computes `passed` / `review` / `incomplete`; creates `ppe_checks` + `induction_sessions`
  - `POST /api/induction/f2b/complete` (`sessionId`, `weatherBriefingAck`, `videoCompleted`, `quizAnswers`) → validates all 3 answers correct, activates session (`expiresAt = now + 24h`), sets `users.accessStatus = "active"`, inserts `+10` into `point_ledger` (only once per session)
  - `GET /api/induction/gate-queue` (`gate`/`hsse` only) → pending `review` checks **omitting** base64 photos (returns `hasPhotos: true`, `createdAt` for `<= 5 menit` SLA timer)
  - `GET /api/induction/gate-queue/:checkId/photos` (`gate`/`hsse` only) → returns `selfiePhotoRef` & `bootsPhotoRef` on demand
  - `POST /api/induction/gate-queue/:checkId/decide` (`gate`/`hsse` only, `{ decision: "approved" | "retake" }`) → returns `409` if already decided; updates check & session state

- [ ] **Step 1: Add failing tests to `apps/api/src/__tests__/auth-induction.test.ts` covering all 4 backend Review Focus cases**

Tests to add:
1. `F1` 2nd face failure sets `escalatedToGate: true`.
2. `F2a` while `accessStatus === "blocked"` returns `403 ACCESS_BLOCKED`.
3. `F2a` while induction already `active` & `expiresAt > now` short-circuits without duplicating `+10` points.
4. `F2b` valid quiz awards `+10` once; Gate `decide` returns `409` on second call; `gate-queue` list omits `selfiePhotoRef`.

- [ ] **Step 2: Run `pnpm --filter @sapa/api test` to verify FAIL**

Expected: FAIL (`404` on `/api/induction/...`).

- [ ] **Step 3: Implement `apps/api/src/routes/induction.ts` and mount `/api/induction` in `apps/api/src/index.ts`**

- [ ] **Step 4: Run `pnpm --filter @sapa/api test && pnpm --filter @sapa/api typecheck`**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src
git commit -m "feat(api): implement F1, F2a, F2b induction flows and Gate APD review queue"
```

---

### Task 5: Apple HIG Design System Tokens, Primitives & Dual Shells

**Files:**
- Modify: `apps/web/package.json`, `apps/web/vite.config.ts`, `apps/web/src/main.tsx`
- Create: `apps/web/src/ui/tokens.css`, `apps/web/src/ui/primitives.tsx`, `apps/web/src/shells/WorkerShell.tsx`, `apps/web/src/shells/DashboardShell.tsx`, `apps/web/src/lib/api.ts`, `apps/web/src/components/SimulatorSheet.tsx`

**Interfaces:**
- Consumes: `@sapa/shared`
- Produces:
  - `tokens.css`: Tailwind v4 `@import "tailwindcss";` + Apple HIG light/dark CSS variables (`--bg-canvas`, `--bg-surface`, `--bg-chrome`, `--tint-primary`, `--k3-safe`, `--k3-warn`, `--k3-danger`), `@media (prefers-reduced-motion)`, `(prefers-reduced-transparency)`, `(prefers-contrast: more)`.
  - `primitives.tsx`: `AppleButton` (instant pointer-down `scale(0.97)`), `StatusPill` (`Belum terverifikasi` | `Akses belum aktif` | `Akses aktif` | `Akses diblokir`), `GlassCard`, `ThemeToggle`.
  - `WorkerShell`: Sticky translucent header (`SAPA` + `StatusPill` + `ThemeToggle` + Simulator trigger if `VITE_ENABLE_DEMO_SIM === "true"`) + bottom tab bar (`Beranda`, `Info K3`, `Lapor`, `Peringkat`, `Stop Work` — disabled/pre-induction tabs clearly indicated).
  - `DashboardShell`: Desktop/tablet K3 header (`SAPA · Dashboard K3 | Terminal Petikemas`) + Demo role switcher + `Reset Demo` button calling `POST /api/sim/reset`.
  - `SimulatorSheet`: Vaul bottom sheet for switching demo account (`Joko S. (Worker)`, `Petugas Gate`, `Tim HSSE`) and selecting `F1`/`F2a` AI outcome preset (`lolos`, `ragu`, `tidak_lengkap`).

- [ ] **Step 1: Install web dependencies (`tailwindcss`, `@tailwindcss/vite`, `react-router-dom`, `@tanstack/react-query`, `motion`, `vaul`, `lucide-react`, `@radix-ui/react-dialog`, `@radix-ui/react-tabs`) and configure `@tailwindcss/vite` + `/api` proxy in `apps/web/vite.config.ts`**

- [ ] **Step 2: Create `tokens.css`, `primitives.tsx`, `lib/api.ts`, `SimulatorSheet.tsx`, `WorkerShell.tsx`, `DashboardShell.tsx`**

- [ ] **Step 3: Run `pnpm --filter @sapa/web typecheck && pnpm --filter @sapa/web build`**

Expected: 0 TS errors, Vite + PWA manifest/SW builds cleanly.

- [ ] **Step 4: Commit**

```bash
git add apps/web pnpm-lock.yaml
git commit -m "feat(web): add Apple HIG design tokens, primitives, dual shells, and demo simulator"
```

---

### Task 6: Worker Login, `F1` Registration, `F2a` PPE Check & `F2b` Induction Flow UI

**Files:**
- Create: `apps/web/src/components/CameraCapture.tsx`, `apps/web/src/pages/LoginPage.tsx`, `apps/web/src/pages/F1RegistrationPage.tsx`, `apps/web/src/pages/F2aPpeCheckPage.tsx`, `apps/web/src/pages/F2bBriefingQuizPage.tsx`
- Modify: `apps/web/src/App.tsx`

**Interfaces:**
- Consumes: Task 4 `/api/induction/*` & Task 3 `/api/auth/*`; Task 5 shells & primitives
- Produces:
  - `CameraCapture`: `getUserMedia` live preview + canvas resize/compress to `<= 480px` JPEG data URL (`<= 50 KB`), with graceful fallback button (`Gunakan foto simulasi`) when camera permission is denied or unavailable (Review Focus #5).
  - `LoginPage`: MyHSSE ID + PIN form + quick demo login buttons when `VITE_ENABLE_DEMO_SIM === "true"`.
  - `F1RegistrationPage`: Screen 1 (`ID CARD MYHSSE`, liveness prompt `kedip, lalu toleh`, UU PDP consent checkbox, 2-fail Gate escalation state).
  - `F2aPpeCheckPage`: Screens 2 & 3 (half-body selfie + safety boots capture, `Helm`/`Rompi`/`Sepatu` checklist + `−10` disclaimer, `lolos` → `F2b`, `ragu` → waiting-for-gate polling view, `incomplete` → red alert box + `Foto ulang`).
  - `F2bBriefingQuizPage`: Screen 4 (dark BMKG weather card + amber `CATATAN CUACA K3` if non-calm, unskippable video player with completion gate, 3-question quiz with inline explanation retry, `+10` activation).

- [ ] **Step 1: Implement `CameraCapture.tsx` with canvas compression (`<= 480px`, `<= 50 KB`) and camera-denied fallback**

- [ ] **Step 2: Implement `LoginPage.tsx`, `F1RegistrationPage.tsx`, `F2aPpeCheckPage.tsx`, `F2bBriefingQuizPage.tsx`, and wire routes in `apps/web/src/App.tsx`**

Also render a placeholder `Beranda` summary card once `F2b` completes showing `Akses aktif` + `+10 Induksi harian` (full `Beranda` arrives in Slice 3).

- [ ] **Step 3: Run `pnpm --filter @sapa/web typecheck && pnpm --filter @sapa/web build`**

Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src
git commit -m "feat(web): implement Worker login, F1 registration, F2a PPE check, and F2b induction UI"
```

---

### Task 7: Gate Officer `Cek APD Perlu Ditinjau` Queue Panel & Full Slice 1 Verification

**Files:**
- Create: `apps/web/src/pages/DashboardGateQueuePage.tsx`
- Modify: `apps/web/src/App.tsx`

**Interfaces:**
- Consumes: `GET /api/induction/gate-queue`, `GET /api/induction/gate-queue/:checkId/photos`, `POST /api/induction/gate-queue/:checkId/decide`
- Produces: `/dashboard` route showing live `2–3s` polled `Cek APD perlu ditinjau` queue with `<= 5 menit` elapsed SLA indicator, on-demand photo inspection modal (Radix Dialog), and `APD lengkap · aktifkan akses` / `Belum lengkap · minta foto ulang` buttons.

- [ ] **Step 1: Implement `DashboardGateQueuePage.tsx` and wire `/dashboard` in `apps/web/src/App.tsx`**

- [ ] **Step 2: Run full workspace verification**

Run: `pnpm typecheck; pnpm -r test; pnpm build`
Expected: All packages typecheck cleanly, all unit/API tests pass, `apps/web` builds to `apps/web/dist`.

- [ ] **Step 3: Smoke-test local Cloudflare Worker + D1 end-to-end**

Run `pnpm --filter @sapa/api exec wrangler dev --local` in one command or verify `GET /api/health` and `POST /api/sim/reset` + `F1` → `F2a (ragu)` → Gate approve → `F2b` flow via test/curl.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src
git commit -m "feat(web): add Gate Officer APD review queue panel and complete Slice 1"
```

---

## Self-Review Notes (Checked Against Spec & Guidelines)
- **Spec Coverage:** Covers Slice 1 (`F1`, `F2a`, `F2b`, Gate APD queue, Auth + Demo Switcher, Cloudflare Workers + D1, Apple HIG tokens/shells, `POST /api/sim/reset`). Slices 2 & 3 will be planned after Slice 1 passes verification.
- **Type Consistency:** `computePpeOutcome`, `resolveTier`, `computeRolling90dPoints`, `isInductionActive`, `createD1`, `seedDemoDatabase`, `requireAuth`, `CameraCapture`, `SimulatorSheet` match across Tasks 1–7.
- **Review Focus:** All 5 failure modes are pinned to explicit tests/steps in Task 4 and Task 6.
