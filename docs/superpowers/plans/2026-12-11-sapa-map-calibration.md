# SAPA map calibration: line the zones up with the real quay

## Context
The real map is built: commits `87a1470`..`813dae0` on `claude/exciting-ramanujan-218994`. The 12 zone polygons come from `ZONE_LAYOUT` (`apps/web/src/components/terminalMap/zoneLayout.ts`) through `worldToLngLat` (`terminalMap/geo.ts:55`). They are placed by one anchor, `DEFAULT_ANCHOR` (`geo.ts:19`): `lng 106.8868, lat -6.1058, bearingDeg 0, metersPerUnit 45`. That anchor is an untuned guess near Tanjung Priok, so today the polygons float over land or water instead of sitting on a terminal. On stage, a shape that is visibly off makes the map look fake.

Goal: dock zones on the real quay edge, yard and blocks behind them, gates and the rest area on the land side. Keep a repeatable way to re-fit for another terminal.

The layout's world frame:
- x runs -10..10, which is 20 units.
- z runs about -8.3 (dock row, `z -7`, depth 2.6) to 7.8 (gate row, `z 6.6`), which is about 16 units.
- Docks are at negative z. With bearing 0, negative z points north, so the dock row must face the water.

## Target terminal
The default is **JICT (Jakarta International Container Terminal), Tanjung Priok**, a Pelindo joint venture and the area the current guess points at. Another terminal (Koja, NPCT1, Terminal 3, or another port) is a one-value change: rerun the fit script with a different OSM name or ID.

## Steps
1. **Get the real geometry from OpenStreetMap.** Add the repeatable script `apps/web/scripts/fit-terminal-anchor.mjs` (Node, no new deps).
   - It runs a single Overpass API query by terminal name inside the Tanjung Priok bounding box. The query returns the terminal area polygon (`landuse=industrial` / `port` / `man_made=works` named for the terminal) and its `man_made=quay` ways.
   - It computes:
     - the quay azimuth, from the longest quay way;
     - the usable rectangle: the terminal polygon's minimum-area bounding rectangle, clipped to the land side of the quay;
     - which side of the quay is water.
2. **Fit the anchor.** This is a pure function `fitAnchor(quay, rect)` exported from `geo.ts`.
   - `bearingDeg`: rotate so world +x runs along the quay and world -z points to the water.
   - `metersPerUnit`: `min(quayLength / 20, landDepth / 16.1)`, so the whole layout fits inside the terminal.
   - `lng/lat`: world (0, 0), placed so the dock row's outer edge (`z ≈ -8.3`) sits on the quay line, centred along it.
   - The script prints a `VITE_TERMINAL_ANCHOR` string using the existing `formatAnchor`.
3. **Check by eye and nudge.** Open `/dashboard?view=map&calibrate=1` in the browser preview, using the existing `CalibrateOverlay.tsx`.
   - Turn on the satellite layer locally for this check only. It stays off by default.
   - Confirm the docks are on the quay edge with water beyond, the blocks sit on the stacking yard, and the gates are at the landside entrance.
   - Adjust with the sliders where the OSM fit is off, then use "copy config".
4. **Save the result.**
   - Set `DEFAULT_ANCHOR` in `geo.ts` to the final values, so a build without the env var is still correct. Rewrite its comment to name the terminal, the OSM source and the date.
   - Add `VITE_TERMINAL_ANCHOR=<value>` to `apps/web/.env.production`.
   - Grep for any other hard-coded centre or zoom, such as `106.88` or the initial `zoom` in `GeoTerminalMap.tsx` and `GeoMiniMap.tsx`, and derive it from the anchor instead. The initial view should fit the layout bounds.
5. **Tests.**
   - Add `fitAnchor` cases to `apps/web/src/__tests__/geo.test.ts`:
     - an east-west quay with water to the north gives bearing about 0;
     - a north-south quay with water to the east gives bearing about 90;
     - the scale is limited by whichever of length or depth is smaller;
     - the dock edge lands on the quay line within 1 m.
   - Update any test that asserts the old default anchor.
6. **Commit.** One commit: `fix(map): calibrate terminal anchor to JICT quay`, plus the script.

## Verification
- `pnpm typecheck` and `pnpm -r test` pass.
- Preview screenshots, saved to the scratchpad and sent to the user:
  - `/dashboard?view=map` (whole terminal fits the view, docks on the quay);
  - the worker mini map on Beranda;
  - `/demo?scenario=stop-work` flying to Blok C3 on the stacking yard.
- Check that `zoneAtPoint` returns the expected zone for a point taken from the basemap inside Dermaga B.

## Out of scope / needs your go-ahead
- **Deploying.** The live sites still run the version without the map. Deploying this branch (Worker plus Pages, as before) is a separate yes.
- **Surveyed boundaries.** The 12 zones keep the layout's rectangular shapes, so they are a fitted approximation, not Pelindo's real zone boundaries. The on-screen "ilustratif" label stays.
- **Overpass fallback.** If the public Overpass API is unavailable or the terminal has no usable OSM tags, skip steps 1–2 and calibrate by eye only in step 3.


## Calibration result (2026-12-11)

- Saved `VITE_TERMINAL_ANCHOR=106.89725,-6.100672,2,42` in production and as the in-code default.
- The live Overpass query failed, so the anchor was fitted visually to the JICT north quay using the OpenStreetMap shoreline and Esri imagery. The dock edge follows the shoreline, the yard and block rows cover container stacks, and the gate and rest zones sit behind them on land.
- The repeatable script accepts an exact name within Tanjung Priok or an OSM way ID for a closed terminal outline. A tagged, nearby quay is required for automatic fitting.
- Both map views already used layout-derived bounds for their initial camera. The calibration view now has a development-only imagery toggle that starts off.
