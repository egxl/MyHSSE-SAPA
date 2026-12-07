---
title: "SAPA (Saling Peduli, Aman!) — MVP Design Document"
date: "2026-12-07"
status: "Draft — Pending Approval"
source_spec: "docs/specs/SAPA_Flowchart_Cara_Kerja_v1.0.md"
---

# SAPA (Saling Peduli, Aman!) — MVP Design Document

## 1. Intent & Why

SAPA (*Saling Peduli, Aman!*) is the HSSE gamification and safety-compliance PWA module inside **MyHSSE Pelindo**. It serves two groups across port terminal operations:

- **Field Workers (`Aplikasi HP`):** External/internal port workers — TKBM, truck drivers, PBM crews, and vendors — who complete daily PPE checks (`F2a`), weather/video/quiz induction (`F2b`), work inside operating zones (`F3`), submit hazard/near-miss reports (`F4`), trigger Stop Work Authority (`F5`), track 90-day points/tiers (`F7`), check Info K3 (`F9`), and file sanction appeals (`F6`).
- **Operations & Oversight (`Dashboard K3`):** Gate Officers (resolving uncertain PPE checks within `≤ 5 menit`), HSSE Team (handling active Stop Work, validating reports, issuing weather notes, approving next-day induction modules, deciding appeals), and Safety Committee CSMS (final decision on escalated appeals and CSMS vendor evaluation).

This MVP turns the `v1.0` flowchart specification into an interactive **demo-only pilot** deployed **100% free on Cloudflare Workers + D1 SQLite** (single free account, zero cold-start sleep, single URL serving both Vite PWA assets and Hono `/api/*`). It runs reliably across devices (phone Worker PWA + laptop Dashboard K3) during Pelindo stakeholder demos without requiring external hardware, production ML pipelines, or MyHSSE core SSO.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Implement all **9 flows (`F1`–`F9`)**, **15 mobile screens**, and **10 Dashboard K3 panels** end-to-end across 3 vertical slices.
- Persist all state in **Cloudflare D1 (SQLite)** via Drizzle ORM, with cross-device live Dashboard K3 / Gate updates via **`2–3s` TanStack Query polling** (serverless-safe across Worker isolates), offline `F4`/`F5` queuing via IndexedDB (`idb`), and a one-click **Demo Reset** (`POST /api/sim/reset`) to restore clean v1.0 seed data between demos.
- Support real PWA camera capture (`getUserMedia`) and BMKG weather fetching (with cached fallback), paired with an env-gated **Simulator Sheet** for deterministic AI confidence (`lolos` / `ragu` / `tidak lengkap`), GPS zone overrides, walking/driving motion lock, and headset alerts.
- Deliver Apple HIG (`apple-design`) interaction craft adapted for outdoor port legibility and night-shift dark mode.

### Non-Goals
- Training or hosting production computer-vision models (YOLO PPE detection or biometric face recognition).
- Integrating live MyHSSE Phase 2 SSO, physical ID-card NFC/RFID readers, or physical gate turnstile controllers.
- Native iOS/Android wrappers (Capacitor/React Native) — this is a pure web PWA.

### Anti-Goals
- **Sluggish or cluttered outdoor UI:** Small touch targets, low-contrast text, or animation-blocking transitions that fail under bright port sunlight or on budget Android devices.
- **Hard-coded uncalibrated rules:** Baking point values, tier thresholds, block durations, or wind-gust thresholds into code where HSSE cannot recalibrate them.
- **Friction on Stop Work:** Gating `F5` Stop Work behind network availability or multi-step confirmation walls.
- **Automated AI rejection:** Denying worker gate access on low-confidence AI without routing to the Gate Officer human-in-the-loop queue (`F2a`).

---

## 3. Global System Invariants

All 6 invariants from `docs/specs/SAPA_Flowchart_Cara_Kerja_v1.0.md` are enforced at both API and UI levels:
1. **No phone in operating zone:** SAPA locks automatically (`Sedang berjalan`) when walking/driving motion is detected; interactions happen before entry, after exit, or in safe zones.
2. **Human validation gate for points/sanctions:** Points and sanctions only change after HSSE validation, **except** automatic points from daily induction (`+10`) and Misi Fokus (`+5`).
3. **Mandatory appeal right:** Every sanction has a `3×24 jam` (`72h`) appeal window, escalating `HSSE -> Safety Committee CSMS`.
4. **Human-in-the-loop for low-confidence AI:** Uncertain face/PPE checks (`ragu`) route to the Gate Officer queue (`target ≤ 5 menit`), never auto-rejecting the worker.
5. **Zero new hardware:** Uses worker phones, existing gate kiosks/browser, MyHSSE ID card numbers, and BMKG weather data.
6. **Weather is advisory only:** BMKG + K3 weather notes inform awareness; terminal supervisors make operational stop/go decisions.

---

## 4. Approaches Considered & Chosen

| Approach | Summary | Trade-offs | Decision |
| :--- | :--- | :--- | :--- |
| **A. Feature-Sliced Modular Monolith + Unified Apple HIG Layer** | `packages/shared` (Zod + rules) + `apps/api` (Hono on Cloudflare Workers + Drizzle D1) + `apps/web` (`WorkerShell` + `DashboardShell` sharing `src/ui/` Apple HIG tokens, served via Workers Static Assets). | Zero-cost single-URL deploy; fast iteration across 3 slices; cross-device live demo without persistent SSE sockets; shells can split later if needed. | **Chosen** |
| **B. Separate `packages/ui` Workspace + XState Machines** | Extract UI primitives into `packages/ui` and model `F1`–`F6` as XState statecharts. | Stronger formal state guarantees, but adds workspace build overhead and XState boilerplate that slows pilot delivery. | Rejected |
| **C. Minimalist Page-Level Fetch** | Direct `fetch` per screen, local CSS, no shared query cache or token layer. | Least setup upfront, but brittle for `F4` offline sync, `2–3s` polling invalidation across 10 dashboard panels, and Apple HIG consistency. | Rejected |

---

## 5. System Architecture & Stack

### Monorepo Layout
- `packages/shared` (`@sapa/shared`): Zod validation schemas, TypeScript domain types, default `CalibrationConfig`, and pure functions for rolling 90-day point totals, tier resolution, late-report `50%` calculation, and `3×24 jam` appeal SLA.
- `apps/api` (`@sapa/api`): Hono on **Cloudflare Workers** (`wrangler` for local dev & free deploy), **Drizzle ORM + Cloudflare D1** (`drizzle-orm/d1`, replacing the initial `better-sqlite3` / `@hono/node-server` scaffold in Slice 1), **Workers Static Assets** serving `apps/web/dist` from the same origin, cookie/JWT session auth + env-gated demo switcher, BMKG weather fetcher with D1 cache/fallback, and feature routers:
  - `/api/auth` — MyHSSE ID + PIN login, session check, env-gated `/api/auth/demo-switch`
  - `/api/induction` — `F1` UU PDP consent & face verification, `F2a` PPE check + Gate Officer review queue, `F2b` weather briefing + video + 3-question quiz
  - `/api/zones` — `F3` zone presence pings (aggregate), shift exit, Misi Fokus evaluation
  - `/api/reports` — `F4` Tegur/Lapor submit (idempotent `clientId`), auto-merge similar reports, HSSE validation (`valid` / `invalid` / `fake`)
  - `/api/stop-work` — `F5` trigger Stop Work, supervisor dispatch status, HSSE `Konfirmasi aman, lanjut kerja` & validation
  - `/api/sanctions` — `F6` sanction ledger, `3×24 jam` appeal submission, HSSE & Safety Committee decisions
  - `/api/points` — `F7` rolling 90-day ledger, individual & company CSMS leaderboards
  - `/api/weather` — `F9` BMKG forecast + cache, HSSE K3 weather note templates & publish, 7-day anonymized violations, 30d/90d danger zones
  - `/api/dashboard` — `F8` KPI strip, 12-zone heat map (`density` / `reports_7d` / `incidents_90d`), induction module draft editor
  - `/api/config` & `/api/sim` — calibration config CRUD (HSSE) + simulator state triggers & `POST /api/sim/reset` seed reset (env-gated)
- `apps/web` (`@sapa/web`): React + Vite + `vite-plugin-pwa`, React Router with two shells:
  - `WorkerShell` (`/`): Mobile-first PWA with persistent header (`SAPA` + status pill) and translucent bottom tab bar (`Beranda`, `Info K3`, `Lapor`, `Peringkat`, `Stop Work`).
  - `DashboardShell` (`/dashboard`): Desktop/tablet K3 operations console for Gate Officers, HSSE, and Safety Committee.
  - Shared data layer: TanStack Query with `2–3s` polling on live ops views (Stop Work banner, Gate APD queue, Dashboard K3); `idb` IndexedDB offline queue for `F4` & `F5` with `online` event auto-flush.
  - Camera & Simulator: Real `navigator.mediaDevices.getUserMedia` camera capture for `F1` liveness & `F2a` half-body/boots photos (compressed `<= 50 KB` JPEG/WebP data URLs stored in D1), plus an env-gated `SimulatorSheet` (`VITE_ENABLE_DEMO_SIM=true`) to simulate AI confidence (`lolos` / `ragu` / `tidak lengkap`), active GPS zone, walking/driving motion lock, and headset connection.

---

## 6. Core Data Model (Drizzle D1 / SQLite)

*(All photo fields store compressed `<= 50 KB`, max `480px` JPEG/WebP data URLs directly in D1 so no ephemeral disk storage is needed; list/polling endpoints omit photo payloads and load them on demand in detail/review modals.)*

| Table | Key Columns & Purpose |
| :--- | :--- |
| `companies` | `id`, `name`, `type` (`PBM` \| `vendor` \| `koperasi_tkbm` \| `angkutan`), `workerCount` |
| `users` | `id`, `myhsseId` (unique), `name`, `role` (`worker` \| `gate` \| `hsse` \| `safety_committee`), `workerType`, `companyId`, `pinHash`, `photoUrl`, `uuPdpConsentAt`, `faceVerifiedAt`, `faceFailCount`, `accessStatus` (`unverified` \| `inactive` \| `active` \| `blocked`) |
| `calibration_config` | `key` (PK), `valueJson`, `updatedBy`, `updatedAt` — seeded with v1.0 defaults (`+10` induction, `+5` Misi Fokus, `+15` report, `+25` Stop Work, `-10/-25/-50` violations, `-20` fake report, tiers `0/200/500/1000`, block `3-7d`, gust threshold `25 kn`, CSMS induction alert `< 70%`) |
| `zones` | `id`, `code`, `name` (12 zones: `Dermaga A/B/C`, `Gate 1/2`, `Lapangan A/B/C`, `Blok C1/C2/C3`, `Area istirahat`), `isToolZone` |
| `induction_modules` | `id`, `title`, `videoUrl`, `durationSec`, `quizJson`, `status` (`draft` \| `approved` \| `active`), `sourceClusterNote`, `scheduledForDate` |
| `induction_sessions` | `id`, `userId`, `zoneId`, `ppeCheckId`, `weatherBriefingAckAt`, `videoCompletedAt`, `quizScore`, `status` (`in_progress` \| `active` \| `exited` \| `expired`), `activatedAt`, `expiresAt` (24h max), `exitedAt`, `focusMissionFailedReason` |
| `ppe_checks` | `id`, `userId`, `selfiePhotoRef`, `bootsPhotoRef`, `faceScore`, `helmetScore`, `vestScore`, `bootsScore`, `checklistJson`, `declarationAccepted`, `aiOutcome` (`passed` \| `review` \| `incomplete`), `gateReviewerId`, `gateDecision` (`approved` \| `retake`), `reviewedAt` |
| `zone_presence` | `id`, `userId`, `zoneId`, `recordedAt` — aggregated per zone for heat map; never exposed per-worker in heat map APIs |
| `reports` | `id`, `clientId` (unique idempotency key for offline queue), `reporterId` (nullable if `isAnonymous` & `near_miss`), `isAnonymous`, `reportedTargetUserId` (nullable), `incidentTime`, `zoneId`, `category`, `description`, `photoRef`, `mergedGroupId`, `status` (`pending` \| `valid` \| `invalid` \| `fake`), `isLateShift`, `sanctionSeverity` (`light` \| `medium` \| `heavy` \| null), `safeWayTip`, `validatedBy`, `validatedAt` |
| `stop_work_events` | `id`, `reporterId`, `zoneId`, `hazardType`, `gpsDetected`, `status` (`active` \| `cleared` \| `validated` \| `unvalidated`), `clearedBy`, `clearedAt`, `validatedBy`, `validatedAt` |
| `sanctions` | `id`, `userId`, `reportId`, `severity` (`light` \| `medium` \| `heavy`), `level` (`1_warning` \| `2_coaching` \| `3_temp_block`), `blockDays`, `blockedUntil`, `status` (`active` \| `appealed` \| `revoked` \| `completed`) |
| `appeals` | `id`, `sanctionId`, `userId`, `reason`, `evidencePhotoRef`, `witnessNote`, `deadlineAt` (`+72h`), `hsseDecision` (`pending` \| `accepted` \| `rejected` \| `escalated`), `scDecision` (`pending` \| `accepted` \| `rejected`), `decidedAt` |
| `point_ledger` | `id`, `userId`, `sourceType` (`induction` \| `focus_mission` \| `report` \| `stop_work` \| `violation` \| `fake_report` \| `appeal_restore`), `sourceId`, `delta`, `occurredAt` — summed over rolling `90 hari terakhir` |
| `weather_snapshots` | `id`, `source` (`bmkg` \| `fallback`), `windKnots`, `gustKnots`, `windDir`, `condition`, `waveMeters`, `visibilityKm`, `fetchedAt` |
| `weather_notes` | `id`, `templateKey` (`calm` \| `moderate` \| `strong_wind` \| `heavy_rain` \| `low_visibility` \| `general_fallback`), `meaningText`, `precautionsJson`, `quizQuestionJson`, `isDraft`, `publishedBy`, `publishedAt` |
| `incidents_90d` | `id`, `zoneId`, `occurredAt`, `summary`, `chronology` (exposed only on Dashboard K3, never on worker Info K3) |

---

## 7. Design System Direction (`apple-design` / Apple HIG)

- **Component & Styling Stack:** Tailwind CSS v4 + Apple HIG CSS custom properties + Radix/shadcn accessible primitives (tabs, dialogs, selects) + `motion` (Framer Motion springs) + `vaul` (bottom sheets).
- **Theme & Color Tokens:**
  - Adaptive Light & Dark mode (follows OS `prefers-color-scheme` + manual shift toggle in header).
  - Primary tint: **Pelindo Maritime Blue** (`--tint-primary`).
  - Semantic K3 tokens: Green (active access / PPE passed), Amber (weather caution / gate review / pending), Red (Stop Work / blocked / headset alert / missing PPE).
  - Weather briefing card uses a high-contrast dark surface per `v1.0` prototype.
- **Typography & Scale:**
  - Native system font stack (`-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`) for zero-latency rendering and native optical sizing.
  - Size-specific tracking (`-0.02em` on display/tier numbers, `0` on body), comfortable line-height (`1.5` body, `1.1` display), `rem`-based spacing so Dynamic Type / browser font scaling never breaks layouts.
- **Motion, Materials & Accessibility:**
  - Translucent chrome (`backdrop-filter: blur(20px) saturate(180%)`) on sticky header, worker bottom tab bar, and Vaul sheets.
  - Immediate pointer-down feedback (`scale(0.97)` on press); critically damped springs (`damping: 1.0`, `response: 0.3–0.4`) by default; slight bounce (`damping: 0.8`) only on momentum/flick sheets.
  - Frame-synced `navigator.vibrate` haptics for headset warning (`F3`) and Stop Work confirmation (`F5`).
  - Full `@media (prefers-reduced-motion: reduce)`, `(prefers-reduced-transparency: reduce)`, and `(prefers-contrast: more)` fallbacks for outdoor port glare.

---

## 8. Phased Vertical Slices

1. **Slice 1 — Foundation, Auth & Gate Induction (`F1`, `F2a`, `F2b`):**
   - Migrate `apps/api` scaffold to **Cloudflare Workers + D1 (`wrangler`, `drizzle-orm/d1`)** + Workers Static Assets serving `apps/web/dist`; design tokens (`src/ui/`), Drizzle schema + v1.0 prototype seed data (Joko S., PBM A, Koperasi TKBM 1, 12 zones, sample modules) + `POST /api/sim/reset`, Auth + Demo Switcher.
   - Worker: `F1` ID card + UU PDP consent + liveness selfie; `F2a` camera selfie/boots + checklist + `lolos`/`ragu`/`tidak lengkap` states; `F2b` weather briefing + unskippable video + 3-question quiz (`+10` auto points).
   - Gate Officer (`/dashboard` queue): Live `Cek APD perlu ditinjau` queue (`2–3s` polling) with `≤ 5 menit` target timer and approve/retake actions.
2. **Slice 2 — Operating Zone, Reporting & Stop Work (`F3`, `F4`, `F5`):**
   - `SimulatorSheet` + `F3` motion lock (`Anda sedang berjalan`), headset alert banner + vibration, aggregate zone pings, gate exit & `+5` Misi Fokus evaluation.
   - `F4` Tegur/Lapor with IndexedDB offline queue, anonymous near-miss option, auto-merge similar reports, HSSE validation queue (`Valid +15` / `50%` late, `Tidak valid`, `Palsu -20`).
   - `F5` Stop Work Authority with one-tap emergency trigger (offline-queued if needed), live red `Stop Work aktif` banner across Dashboard K3 (`2–3s` polling), `Konfirmasi aman, lanjut kerja`, and `+25` protected validation.
3. **Slice 3 — Sanctions, Gamification & Full Dashboard K3 (`F6`, `F7`, `F8`, `F9`):**
   - `F6` Tiered sanctions (`Teguran`, `Pembinaan`, `Blokir sementara 3–7 hari`), `3×24 jam` appeal form, HSSE & Safety Committee CSMS resolution.
   - `F7` Rolling 90-day point ledger, tier cards (`Bronze` / `Silver` / `Gold` / `Platinum`), Individual & Company CSMS leaderboards (`< 70%` induction red flag).
   - `F8` & `F9` Full 10-panel Dashboard K3 (7-card KPI strip, BMKG weather + K3 note publisher + fallback general note, 30d/90d danger zones + Dashboard-only chronology, 12-zone heat map toggle, Induction Module Draft Editor) + Worker `Beranda` & `Info K3` (`Cuaca`, `Pelanggaran 7 hari`, `Zona rawan`).

---

## 9. Explicitly Left to the Builder

- Exact Tailwind v4 utility class conventions and component file organization inside `apps/web/src/`.
- Local dev ports and Vite `/api` proxy configuration.
- Rich seed copy beyond the v1.0 prototype examples (e.g., video sample asset/placeholder, additional quiz items, sample 90-day incident chronologies).
- Icon library choice (e.g., `lucide-react`) and Vitest test harness configuration.

---

## 10. Builder-Check Resolutions

### Decided with Partner
1. **Sanction & `72h` Appeal SLA (`F6`):** Level-3 `Blokir sementara` sets `users.accessStatus = "blocked"` immediately on sanction creation (`blockedUntil = now + blockDays`, revocable if appeal is accepted). If HSSE misses the `3×24 jam` (`72h`) SLA, the appeal auto-escalates to `Safety Committee CSMS` with an overdue badge (never silent auto-revoke).
2. **Violator Identification (`F4`):** Screen 9 (`Tegur / lapor`) includes an optional `Pelanggar (jika diketahui)` field, and HSSE can assign/confirm `reportedTargetUserId` during Dashboard K3 validation. If no violator is identified, a `Valid` report still awards `+15` (`×50%` if late) to the reporter without creating a `sanctions` row.
3. **Auth, `F1` & Dashboard RBAC:** Pilot accounts use pre-seeded PINs so `F1` remains faithful to the spec (ID card + UU PDP consent + liveness selfie, no extra PIN setup step). `/dashboard` displays all 10 panels for ops roles (`gate`, `hsse`, `safety_committee`) while scoping mutating actions per role (plus env-gated demo switcher).

### Builder Calls (Marked Minor)
4. **Report Auto-Merge (`F4`):** Reports with matching `zoneId` + `category` within a `60-minute` window share a `mergedGroupId`; Dashboard K3 validates the group once, and all reporters in the group receive `+15` (or `50%` late) / `-20` if `Palsu`.
5. **Offline Queue Coverage (`F5` & `F4`):** Both `F4` reports and `F5` Stop Work share the `idb` offline queue + `clientId` idempotency so Stop Work is never blocked offline. On Dashboard K3, `Konfirmasi aman, lanjut kerja` (`cleared`) and `Validasi` (`validated` `+25` / `unvalidated` `0`) are two sequential HSSE actions.
6. **Repeat Escalation & Block Duration (`F6`):** `packages/shared` pre-computes a suggested sanction `level` from `calibration_config` (e.g. `>= 2` prior violations in 90 days escalates one tier) and default `blockDays` (`3` first heavy, `7` repeat), which HSSE can confirm or override in the validation modal.
7. **Misi Fokus Exemption & Sensors (`F3`):** Triggering `F5` Stop Work inside an operating zone is **exempt** from failing Misi Fokus. `SimulatorSheet` is the primary deterministic trigger for motion/headset/GPS in web browsers, with optional `Geolocation`/`DeviceMotionEvent` progressive enhancement.
8. **Photo Storage & BMKG Adapter:** Compressed JPEG/WebP thumbnails (`<= 50 KB`, max `480px`) stored as data URLs directly in D1 (excluded from list/polling payloads and fetched on demand in detail/review modals so `2–3s` polling stays fast). BMKG uses a configurable `BMKG_FORECAST_URL` adapter with automatic fallback to seeded `weather_snapshots`.

