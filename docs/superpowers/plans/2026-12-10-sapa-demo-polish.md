# SAPA demo polish: data, bugs, visuals, motion, 3D

Date: 2026-12-10
Status: 3D approach decided (option A); ready to build from Phase 1
Scope: presentation demo of the worker PWA (`apps/web` `/worker`, `/f1`–`/f2b`) and the K3 dashboard (`/dashboard`).

## 1. Why

The demo looks empty. A click-through on 2026-12-10 (local `wrangler dev` + Vite, fresh `/api/sim/reset`) showed that the
app logic mostly works. The emptiness comes from three things:

1. **Thin seed data.** `apps/api/src/db/seed.ts` inserts companies, 6 users, zones, weather and modules only. There are
   no reports, presence, PPE checks, sanctions, appeals, incidents or points history. Every KPI starts at `0` / `0%`.
2. **Flat empty states.** Each one is a single grey line (`type-subhead text-[var(--text-secondary)]`) on a black card.
3. **Almost no motion.** `motion` is installed but used in 2 files (`main.tsx`, `MotionLockOverlay.tsx`). Points,
   success moments and live dashboard changes update with no transition.

Goals: every screen in the demo script shows believable, living data. Key moments (induction done, report validated,
Stop Work) feel like events. The dashboard has a centrepiece visual.

Non-goals: production hardening (auth, PIN hashing, rate limits). Those are deferred until after the demo.

Anti-goals: motion on high-frequency UI (tab bar, form fields), decoration on data people read, and anything that
makes the phone flow feel slower than it is now.

## 2. Audit: buttons and state

### Verified working

| Flow | Result |
| --- | --- |
| Login, wrong PIN | Error "ID MyHSSE atau PIN tidak sesuai." shown |
| Login, correct PIN (Joko) | Routes to `/f1` |
| F1 simulated photo + consent | Routes to `/f2a` |
| F2a 2 photos + 3 checklist + declaration | Submit enables only when all are done; preset `lolos` routes to `/f2b` |
| F2b wrong quiz answer | Stays, asks to review marked answers |
| F2b correct answers | Routes to `/worker`, +10 points, "Akses aktif hingga …" |
| Lapor with `user-andi` | "Laporan terkirim", shows on Beranda as "Menunggu validasi HSSE" |
| Dashboard report "Valid · pelapor +15" | Queue drops to 0, Joko +15 |
| Stop Work (blind spot) | Dashboard banner appears with reporter, zone and GPS |
| "Konfirmasi aman" then "+25 Tervalidasi" | Joko reaches 50 points (10 + 15 + 25) |
| Role switch Gate / HSSE / Safety Committee | `/api/auth/me` role changes, panels change per role |
| Heat map tabs | Switch between density, reports and incidents |
| Reset Demo | KPIs return to seed values |

### Bugs and gaps found

| # | Where | Problem | Fix |
| --- | --- | --- | --- |
| B1 | `seed.ts:112` | Andi is `accessStatus: "blocked"` with no `sanctions` row. His screen says "Rincian sanksi belum tersedia". | Seed a sanction (level, severity, linked report, `blockedUntil`) so the appeal flow can run live. |
| B2 | `LaporPage.tsx:167-173` | The violator field only accepts internal IDs (`user-andi`). A real MyHSSE ID (`MH-27-06219`) gives "ID pelanggar tidak ditemukan". The datalist is hardcoded. | Accept `myhsseId` server-side, or show a name picker (name + MyHSSE ID) fed by an API list. |
| B3 | `DashboardStopWorkBanner.tsx:144-179` | Stop Work mutations invalidate `["stop-work"]` only, not `DASHBOARD_OVERVIEW_QUERY_KEY`. The KPI "Stop Work aktif" stayed `1` after the API already returned `0`. | Also invalidate the overview key, as the appeal mutation does (`api.ts:699`). |
| B4 | `DashboardStopWorkBanner.tsx:246,288` | After "Konfirmasi aman" the heading still reads "Stop Work aktif (1)" with "Siaga K3", while the subtitle says "0 aktif … 1 menunggu validasi". | Count by status. Title "Menunggu validasi (1)" once nothing is active; drop "Siaga K3" then. |
| B5 | `DashboardShell.tsx:156`, `SimulatorSheet.tsx:405` | Reset Demo wipes the database on one click, with no confirm. The last success banner ("Stop Work di Gate 1 tervalidasi…") survives the reset and role switches. | Confirm dialog (or hold-to-confirm), and clear transient banners on reset and role switch. |
| B6 | `StopWorkPage.tsx` | The most serious action ends with one small green line, and the hazard choice clears. | Full confirmation state: what was sent, who was told, the time, the live status. See M3. |
| B7 | `F2aPpeCheckPage.tsx` | AI result `lolos` jumps straight to F2b with no result shown. | Show the verdict (pass / review / incomplete) for about 1.2 s before routing. See M2. |
| B8 | `SimulatorSheet.tsx` | Presets show raw codes next to labels ("lolos · passed", "tidak_lengkap · incomplete"). | Show the Indonesian label only. |
| B9 | many | Unnamed controls: login quick-login buttons, dashboard icon buttons, bottom-nav links. Stop Work radios are named `blind_spot`, etc. | Add `aria-label`s; name radios by their visible label. |
| B10 | seed `companies` | `workerCount` (148, 40, 62…) far exceeds seeded users, so CSMS induction is always `0%`. | Make `workerCount` match the seeded workers per company. |
| B11 | `CameraCapture.tsx` | The simulated photo is a grey card with "SAPA SIMULASI". | Use 3 bundled illustrated or stock PPE images (selfie, shoes, incident). |

### Not covered by this audit

Gate APD review queue (`ragu` preset), filing an appeal and the SC decision, weather note publishing, the induction
module editor, the offline queue, and zone simulator events (headset, end shift). Section 3 seeds data for each, so
check them in the rehearsal pass (Phase 6).

## 3. Showcase seed data

Approach: keep `seedDemoDatabase` as the base, because the API tests depend on its exact state. Add
`seedShowcaseData(db, now)` and have `/api/sim/reset` call both. Tests keep calling the base seed only.

Keep the three scripted actors exactly as they are, so the live flows still start from the same place:

- Joko: unverified, runs F1.
- Budi: ready for F2a.
- Andi: blocked (plus the B1 sanction).

Add around them:

| Data | Amount | Purpose |
| --- | --- | --- |
| Workers | ~40 across the 5 companies, Indonesian names, mixed TKBM / PBM / truck / vendor | Leaderboard depth, heat map density |
| Points ledger | Spread over 90 days; ~25 Bronze, ~10 Silver, ~4 Gold, 1 Platinum | Tiers look earned; Joko starts mid-table so the climb is visible |
| Induction sessions today | ~75% of workers | KPI "Induksi hari ini" ≈ 75% |
| PPE checks today | ~85% pass, 2 in `review` | Gate queue is not empty at start |
| Zone presence now | ~25 workers, skewed to Lapangan C and Blok C3 | Matches the induction focus text "Kluster laporan area Lapangan C & Blok C3" |
| Reports, 7 days | ~30 validated, 3 pending (1 with photo), 2 rejected | Queue, heat map "Laporan 7 hari", 7-day trends |
| Stop Work history | 4 resolved this week, 0 active | The live Stop Work stays the dramatic one |
| Sanctions and appeals | Andi (B1) + 1 worker with an appeal escalated to SC | Appeals queue and SC view have content |
| Incidents, 90 days | 4–5 across docks and blocks | Chronology and "Kecelakaan 90 hari" |
| Companies | `workerCount` = seeded workers (B10) | Real CSMS percentages, some under 70% to show "Pembinaan CSMS" |

All timestamps are relative to `now`, so the data looks fresh after every reset.

## 4. Visual design (no motion)

1. **Empty states.** Icon in a tinted circle, title, one line of help, and a CTA where an action exists. Example:
   "Belum ada laporan hari ini" → "Tegur / lapor". One shared `EmptyState` primitive in `ui/primitives.tsx`.
2. **Dashboard depth.** Replace flat black with a subtle radial gradient behind the KPI strip and a 1px top highlight
   on `GlassCard`. Keep the dark theme.
3. **KPI tiles with 7-day sparklines.** Static SVG polyline, no library. Needs a `trend7d` array per KPI from
   `/api/dashboard/overview`.
4. **Worker home.** Progress ring to the next tier around the points number. `TierLabel` gets a tier color
   (bronze / silver / gold / platinum).
5. **Peringkat.** Top-3 podium above the list. "Anda" row pinned at the bottom when the user is outside the top 10.

## 5. Motion

Uses the `motion` package already installed, the existing `.apple-pressable` press style, and
`MotionConfig reducedMotion="user"` (`main.tsx:25`). Only `transform` and `opacity` animate.

Curves: `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` and `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)`. Add both to
`tokens.css`; the file has no easing tokens yet.

| # | Location | Today | Purpose | Frequency | Motion |
| --- | --- | --- | --- | --- | --- |
| M1 | `BerandaPage.tsx:101-120` (arrival with `justActivated`) and after a validated report | Points change with no event | Delight / state | Rare | Number counts up over 600 ms with `--ease-out`. A "+10" chip rises 12px and fades over 900 ms. The tier ring fills over 600 ms. A tier-up adds a one-time 0.5 s spring (bounce 0.25) on the badge. Reduced motion: no count-up, chip fades only. |
| M2 | `F2aPpeCheckPage.tsx` submit, `F2bBriefingQuizPage.tsx` finish | Route jumps instantly | Feedback | Once per day | Verdict card scales in from 0.96 with opacity over 240 ms `--ease-out`. A check stroke draws over 320 ms. Hold about 1.2 s, then route. |
| M3 | `StopWorkPage.tsx` "Kirim Stop Work" | Plain click; a weak success line | Feedback, preventing slips | Rare | Hold-to-confirm: red fill wipes across the button with `clip-path: inset(0 100% 0 0)` → `inset(0)`, 1.5 s linear; releases snap back in 200 ms `--ease-out`. On send, a full-card confirmation enters (opacity and y 8px, 300 ms) with a status chip that pulses (opacity only) until a supervisor confirms. |
| M4 | `DashboardStopWorkBanner.tsx` | Banner appears instantly | Preventing a jarring change, state | Rare | Enters from y −12px with opacity over 320 ms `--ease-drawer`. A danger ring pulses twice, then stops: no endless loop on a screen people read. |
| M5 | `DashboardKpiStrip`, `DashboardKpiWeatherPanels.tsx:31-50` | Polled values swap silently | State indication | Only when a value changes | Value tweens to the new number over 400 ms. The tile background tints `--k3-warn` / `--k3-danger` at 12% for 800 ms, then fades. No motion when the value is unchanged. |
| M6 | Report and gate queues (`DashboardReportQueuePanel.tsx`, `DashboardGateQueuePage.tsx`) | Items appear and vanish | Spatial consistency | Occasional | `AnimatePresence` with `layout`: enter opacity + y 8px over 220 ms; exit opacity + x 24px over 180 ms (toward "done"); siblings close the gap with a layout transition over 220 ms. |
| M7 | Peringkat list | Rank changes re-render | State indication | Rare | `layout` reorder, spring duration 0.45, bounce 0.15. The current user's row highlights for 1 s after it moves. |

### Rejected

- **Bottom tab bar and route transitions** (`WorkerShell.tsx`): tens of times a day; would make navigation feel slow.
- **Heat map bars growing on tab switch** (`DashboardHeatmapZonePanels.tsx:96-104`): data people read; animating it
  only delays reading.
- **Press scale on buttons**: already there (`.apple-pressable`, `tokens.css:226-233`).
- **Staggered entrance of all dashboard cards on load**: the dashboard is open the whole presentation and polls every
  2.5 s; a stagger would replay on remounts and feel showy.
- **Login background parallax**: decoration on a functional form.

## 6. 3D

Where 3D earns its place: the **terminal map** on the HSSE dashboard. The data is spatial (docks, yards, blocks,
gates), and the audience understands a port at a glance. Nowhere else in the app is 3D a good fit: forms, lists and
KPIs read worse in 3D.

### 3D terminal map ("Peta Terminal Live")

- Isometric scene of the 12 zones: docks along the water edge, yards A–C, blocks C1–C3, 2 gates, rest area. Zones are
  low extruded tiles with 3 to 4 low-poly container stacks, and RTG cranes as simple box frames.
- The existing heat map tabs color the tiles with the same `--k3-safe/warn/danger` scale. The 2D grid stays as the
  accessible table under the map.
- Worker dots (instanced spheres) sit in their zone from `zonePresence`; they drift slightly within the tile.
- An active Stop Work raises a red beacon column over its zone with a ring pulse, and the camera eases toward it
  over 800 ms. This is the demo moment, together with M4.
- Clicking a zone shows its counts, open reports and incidents in the existing panels.
- Interaction: limited orbit (yaw ±30°, fixed pitch), zoom clamped, no free fly.

Zones have no coordinates in the schema. Add a static layout map in the web app (`zoneLayout.ts`, zone code → grid
x/z, size), so the backend needs no change.

### Approach options

| Option | What | Cost | Pick |
| --- | --- | --- | --- |
| A. `@react-three/fiber` + `@react-three/drei`, lazy chunk | Real lighting, shadows, camera easing, instancing | About 150–200 kB gzip, loaded only on `/dashboard` via `React.lazy` | **Chosen.** It's the "wow" piece and the dashboard runs on a laptop. |
| B. CSS 3D isometric (`rotateX(55deg) rotateZ(-45deg)` grid of divs) | Flat tiles with depth, no WebGL | 0 kB, simple | Fallback when there's no WebGL or with `prefers-reduced-motion` |
| C. Pre-rendered image + SVG hotspots | Static art with live overlays | Needs an art asset | Not worth it: no motion, still needs layout work |

A and B share `zoneLayout.ts`, so B is also the fallback for A.

Second, optional 3D use: a **tier medal** on the worker home that turns once on tier-up (M1). It's only worth it if A
is already loaded, which it isn't on the phone, so default to a 2D badge with a CSS shine.

Budget: the main bundle is already 763 kB raw / 229 kB gzip (build warning). Split the dashboard route
(`React.lazy`) in the same phase so the phone app doesn't get heavier.

## 7. Phases

Each phase can be shown on its own.

| Phase | Content | Size |
| --- | --- | --- |
| 1 | Bugs B1–B5, B8 (done 2026-12-10; B10 moved to Phase 2) | Small |
| 2 | Showcase seed (section 3), B10, and `trends7d` in the overview API (done 2026-12-10; Joko starts at 165 points so the demo takes him past Silver) | Medium |
| 3 | Visual design (section 4), B9, B11 (done 2026-12-10; B11 uses drawn canvas scenes, not stock photos) | Medium |
| 4 | Motion M1–M7 (done 2026-12-10; hold-to-confirm fill uses motion, not a CSS transition) | Medium |
| 5 | 3D terminal map (option A + B fallback), dashboard code-split (done 2026-12-10; 3D chunk is 260 kB gzip, over the 150–200 kB estimate; `?map=flat` forces the CSS map) | Large |
| 6 | Rehearsal pass: run the demo script on a phone and a laptop; cover the flows the audit missed (done 2026-12-10; findings in section 9) | Small |

Order rationale: phases 1–2 remove most of the "empty" feeling at low risk. Phase 5 is the biggest wow and the
biggest risk, so it comes after the demo already works well without it.

## 8. Decisions

1. **3D: option A**, `@react-three/fiber` + `@react-three/drei` in a lazy `/dashboard` chunk, with option B (CSS
   isometric) as the fallback for no-WebGL and reduced motion. Decided by the user on 2026-12-10.
2. B2: name picker (name + MyHSSE ID). Builder's default, not yet confirmed by the user.
3. Showcase seed: runs wherever `/api/sim/reset` runs, so it reaches the deployed Worker on the next reset. Builder's
   default, not yet confirmed by the user.

## 9. Rehearsal findings (Phase 6)

Run on 2026-12-10 against local `wrangler dev` + Vite: phone at 375×812, laptop dashboard at 1280×800.

Passed as scripted: Joko F1 → F2a (verdict card) → F2b quiz → Beranda at 175 points; Lapor with the name picker;
hold-to-send Stop Work and its confirmation card; Peringkat podium; Info K3.

Covered for the first time, all working after the fixes below: Gate review queue (`ragu`), photo review and
approval; Andi's appeal → HSSE escalates → Safety Committee accepts → Andi unblocked; weather note publishing; the
induction module approval; walking lock, headset warning and end of shift from the simulator.

| # | Problem | Fix |
| --- | --- | --- |
| R1 | The simulator's "Ragu" and "Tidak lengkap" presets were ignored whenever the photo was simulated, so the Gate queue could not be shown without a camera. | The preset always decides the simulated AI outcome (F1 and F2a). The default stays `lolos`, and Reset Demo restores it. |
| R2 | The heat map put every active worker in one zone (all 28 in Gate 1). The latest-ping subquery used a bare `"user_id"`, which matched `zone_presence` itself. | Qualify the outer columns (`"active_workers"."user_id"`); test added. Live presence also uses fixed quotas, so Lapangan C and Blok C3 are always the busiest. |
| R3 | Andi's block ended at the moment of reset, and appeal deadlines were "now": the seed clamped future times to now. | Block end and appeal deadlines are written as future times; test added. |
| R4 | Seeded Gate review items were hours old, so the SLA timer read "431:13 / 05:00". | Review items are 2–4 minutes old after reset; waits over an hour show as "7j 11m". |
| R5 | Appeal cards showed internal IDs ("Banding 3eba… · Pekerja user-andi"). | Cards show name, MyHSSE ID, category and zone. |
| R6 | The HSSE report queue asked for a user ID ("Contoh: user-andi"). | Same name + MyHSSE ID picker as the phone. |

Left as is, for the presenter to know:

- The Safety Committee's "Kirim ke HSSE untuk disetujui" is a `mailto:` link: clicking it opens the laptop's mail app.
- The simulator preset is kept in the browser, not in the database. After showing "Ragu", use the sheet's Reset Demo
  (or pick "Lolos") before the next F2a.
- The phone and the dashboard must run in different browsers or devices: the demo session is one cookie, so a role
  switch in one tab changes the other.
- Not checked: the offline queue, real camera capture, and reduced motion on a real device.
