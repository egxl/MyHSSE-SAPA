# SAPA real map: free map tiles in the worker app and the K3 dashboard

## Context
Zones are only abstract today. The 12 seeded zones (`apps/api/src/db/seed.ts:165`) have no coordinates. The dashboard shows a stylised 3D terminal (`components/terminalMap/TerminalScene3D.tsx`), and `zoneLayout.ts` holds a hand-made grid (`ZONE_LAYOUT`, x/z/w/d per zone code). The worker's "GPS" is a zone picked in the SimulatorSheet (`useSimState`, which pings `/api/zones/ping`).

The goal is a real basemap of the port, with zone polygons, people density, Stop Work and hazard reports placed geographically, in both shells. The demo kit (`/demo`, script, scenarios, autoplay, QR join) must keep working.

**It is feasible to keep the demo kit, and no API or schema change is required.** The map reads the same data the 3D map already uses. Zone geometry stays client-side, like `ZONE_LAYOUT`, so there are no migrations and `showcase.test.ts` is not touched.

## Stack (free, no API key)
- **MapLibre GL JS:** open-source (BSD) WebGL map renderer, through `react-map-gl/maplibre` for React bindings.
- **OpenFreeMap vector tiles:** free, no key, no registration, no usage cap. Use the `positron` style for light theme and a dark style for dark theme (check which dark style is currently offered and fall back to a recoloured `positron`). Show the © OpenStreetMap attribution, which is required.
- **Optional satellite toggle:** Esri World Imagery raster, labelled "demo only". Its terms are stricter, so it is off by default and must be reviewed before any production use.
- **Offline / bad-wifi fallback:** if tiles fail, the map still draws the zone polygons on a plain background (blank MapLibre style). Workbox runtime caching (CacheFirst, 7 days, at most 500 entries) on the tile host means a rehearsed demo works even if the venue wifi drops.

## Geometry: one source of truth
- New `apps/web/src/components/terminalMap/geo.ts`:
  - `TERMINAL_ANCHOR = {lng, lat, bearingDeg, metersPerUnit}`.
  - `layoutToGeoJSON(ZONE_LAYOUT)` turns every zone rectangle into a polygon with an affine transform (rotate by the quay bearing, scale, offset from the anchor). The 3D map and the real map therefore always agree.
- The default anchor is a Pelindo container terminal, Tanjung Priok, set through `VITE_TERMINAL_ANCHOR` so another terminal is a config change. The docks are lined up along the real quay line by tuning `bearingDeg` and `metersPerUnit` once against the basemap.
- A small dev-only `?calibrate=1` overlay on the dashboard map has sliders for anchor, bearing and scale, plus "copy config". This tunes the fit visually, with no hand-typed coordinates.
- `zoneAtPoint(lng, lat)` does point-in-polygon. Real phone GPS uses it (below).

## Dashboard (K3)
- `DashboardHeatmapZonePanels.tsx:149` currently renders `<TerminalMap>`. Add a segmented control with **3D | Peta**, reusing `SegmentedControl`. The choice is kept in the URL as `?view=map`, so the demo script and scenario links can pick it.
- New `components/terminalMap/GeoTerminalMap.tsx`, lazy-loaded like the 3D scene. It takes the same `zones`, `selectedId` and `onSelect` props as `TerminalMap`:
  - Zone polygons are filled by density and criticality, using the colours from `palette.ts`. Selecting a zone highlights it and opens the existing zone panel.
  - People are dots scattered deterministically inside each polygon, matching the 3D map's per-zone count. Guests from QR join appear the same way.
  - An active Stop Work shows as a pulsing red marker at its zone centroid, read from `/api/stop-work/active`. The camera flies to it when a new one appears.
  - New hazard reports show as pins from the report queue data.
  - A gentle idle camera orbit in autoplay or kiosk mode.

## Worker app (phone)
- **Beranda:** a mini map card (about 180 px tall, non-interactive until tapped) shows the worker's current zone highlighted, nearby zone alerts (data already on `BerandaPage`), and the worker as a "you are here" dot. Tapping opens a full-screen map sheet.
- **Lapor and Stop Work:** a small map confirms the zone being reported, so the presenter can point at it.
- **SimulatorSheet:** the zone dropdown gets a "pick on map" option. Tapping a polygon sets `useSimState().zoneId`, and the existing ping effect sends it. This is the "worker walks into Dermaga B" moment on stage.
- **Real GPS (optional, off in demo):** with `navigator.geolocation` and `zoneAtPoint`, the zone is set automatically. It is only used when the device is actually inside the terminal polygons, so demo phones keep the simulated zone.
- MapLibre is about 250 KB gzipped. Load it lazily on first map render and keep it out of the PWA precache, so the phone's first load stays light.

## Demo-kit compatibility
- Panes are iframes, so maps render inside them unchanged. Map containers use relative positioning, so nothing escapes the phone frame.
- `demo/script.ts`: steps may set `dashboard: {path: "/dashboard?view=map"}` and a `focusZone` the dashboard map flies to. The Zone ping, Lapor and Stop Work steps switch to the map view. The steps and the reducer otherwise stay the same.
- Scenarios are unchanged, and `?scenario=stop-work` lands on the map with the marker in focus.
- Autoplay uses the idle orbit plus flies to each step's zone.
- The QR join overlay is unchanged. Guests appear as dots on the real map.
- BroadcastChannel refresh still drives updates, so markers appear in under 1 s.

## Phases (one commit each)
1. Geometry: `geo.ts` with `layoutToGeoJSON`, `zoneAtPoint` and the anchor config, plus unit tests in node vitest.
2. Dashboard `GeoTerminalMap` and the 3D | Peta toggle, with polygons, density, selection and attribution.
3. Live overlays: Stop Work marker and fly-to, report pins, people dots.
4. Worker mini map on Beranda, the Lapor and Stop Work map, and the SimulatorSheet map picker.
5. Tile caching and offline fallback, the calibration overlay, and the theme-aware style.
6. Demo-kit wiring: `?view=map`, `focusZone` in the script steps, and the autoplay orbit.

## Verification
- `pnpm typecheck` and `pnpm -r test` pass, with new tests for `layoutToGeoJSON` (polygon count and closed rings) and `zoneAtPoint`.
- Browser preview checks:
  - `/dashboard?view=map` shows the basemap with 12 polygons aligned to the quay.
  - A Stop Work on the worker pane in `/demo` puts a marker on the dashboard map in under 1 s.
  - The map picker in the SimulatorSheet moves the worker's zone.
  - A guest from `/join` appears as a dot.
  - `/demo?autoplay=1` flies through the steps.
- Offline check: block `tiles.openfreemap.org` in the preview and confirm the polygons still render.
- Screenshots of the dashboard map, phone mini map and `/demo` with the map view.

## Risks
- The zone polygons are illustrative: aligned to the real quay, but not surveyed boundaries. Label them as such on screen.
- Free tile hosts carry no SLA, which is why the cache and fallback are part of the work.
- Esri satellite stays off unless its terms are confirmed for this use.
