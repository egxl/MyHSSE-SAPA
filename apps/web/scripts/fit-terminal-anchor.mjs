// Run with Node after installing the web workspace dependencies.
// Usage: node apps/web/scripts/fit-terminal-anchor.mjs ["terminal name" | OSM way ID]
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const DEFAULT_TERMINAL = "Jakarta International Container Terminal";
const BOUNDS = "-6.12,106.87,-6.09,106.91";
const OVERPASS = "https://overpass-api.de/api/interpreter";
const ALIGNMENT_TOLERANCE = 5;
const QUAY_BOUNDARY_TOLERANCE = 30;

const dot = ([ax, ay], [bx, by]) => ax * bx + ay * by;
const subtract = ([ax, ay], [bx, by]) => [ax - bx, ay - by];
const distance = (a, b) => Math.hypot(...subtract(a, b));
const leftNormal = ([x, y]) => [-y, x];

async function loadGeometry(terminal) {
  const selector = /^\d+$/.test(terminal)
    ? `way(${terminal})`
    : `way["name"=${JSON.stringify(terminal)}][~"^(landuse|industrial|port|man_made)$"~"^(industrial|port|works|yes)$"](${BOUNDS})`;
  const url = new URL(OVERPASS);
  url.searchParams.set("data", `[out:json][timeout:20];${selector}->.terminal;(.terminal;way(around.terminal:${QUAY_BOUNDARY_TOLERANCE})["man_made"="quay"];);out geom;`);
  const response = await fetch(url, {
    headers: { "User-Agent": "TerminalMapCalibration/1.0" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Overpass returned HTTP ${response.status}`);
  const { elements, remark } = await response.json();
  if (remark) throw new Error(remark);
  return elements.filter(({ geometry }) => geometry?.length >= 2);
}

function localProjection({ lon, lat }) {
  const longitudeScale = 111_320 * Math.cos(lat * Math.PI / 180);
  const latitudeScale = 110_574;
  return {
    project: (point) => [(point.lon - lon) * longitudeScale, (point.lat - lat) * latitudeScale],
    unproject: ([x, y]) => [lon + x / longitudeScale, lat + y / latitudeScale],
  };
}

function convexHull(points) {
  const sorted = points.slice().sort(([ax, ay], [bx, by]) => ax - bx || ay - by);
  const half = (ordered) => {
    const hull = [];
    for (const point of ordered) {
      while (hull.length > 1) {
        const [a, b] = hull.slice(-2);
        if (dot(leftNormal(subtract(b, a)), subtract(point, a)) > 0) break;
        hull.pop();
      }
      hull.push(point);
    }
    return hull.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

function minimumRectangle(ring) {
  const hull = convexHull(ring.slice(0, -1));
  let best;
  for (const [i, point] of hull.entries()) {
    const edge = subtract(hull[(i + 1) % hull.length], point);
    const length = Math.hypot(...edge);
    if (!length) continue;
    const along = edge.map((value) => value / length);
    const across = leftNormal(along);
    const width = hull.map((p) => dot(p, along));
    const depth = hull.map((p) => dot(p, across));
    const low = Math.min(...width);
    const high = Math.max(...width);
    const near = Math.min(...depth);
    const far = Math.max(...depth);
    const area = (high - low) * (far - near);
    if (best && best.area <= area) continue;
    const corner = (x, y) => along.map((value, index) => x * value + y * across[index]);
    best = { area, corners: [corner(low, near), corner(high, near), corner(high, far), corner(low, far)] };
  }
  return best;
}

function distanceToSegment(point, a, b) {
  const edge = subtract(b, a);
  const lengthSquared = dot(edge, edge);
  if (!lengthSquared) return distance(point, a);
  const t = Math.max(0, Math.min(1, dot(subtract(point, a), edge) / lengthSquared));
  return distance(point, a.map((value, i) => value + t * edge[i]));
}

function boundaryDistance(point, ring) {
  return Math.min(...ring.slice(1).map((end, i) => distanceToSegment(point, ring[i], end)));
}

function selectQuay(ways, ring) {
  const length = (points) => points.slice(1).reduce((total, end, i) => total + distance(points[i], end), 0);
  const candidates = ways.filter((points) => points.some((point) => boundaryDistance(point, ring) <= QUAY_BOUNDARY_TOLERANCE));
  candidates.sort((a, b) => length(b) - length(a));
  for (const points of candidates) {
    let best;
    // A way may wrap around a corner. Use its longest straight span near the terminal boundary.
    for (const [i, start] of points.entries()) {
      for (let j = i + 1; j < points.length; j++) {
        const end = points[j];
        const span = distance(start, end);
        if (span <= (best?.span ?? 0)) continue;
        if (points.slice(i + 1, j).some((p) => distanceToSegment(p, start, end) > ALIGNMENT_TOLERANCE)) continue;
        const middle = start.map((value, index) => (value + end[index]) / 2);
        if ([start, middle, end].some((p) => boundaryDistance(p, ring) > QUAY_BOUNDARY_TOLERANCE)) continue;
        best = { start, end, span };
      }
    }
    if (best) return best;
  }
}

function landSide(corners, { start, end, span }) {
  const normal = leftNormal(subtract(end, start)).map((value) => value / span);
  const offsets = corners.map((point) => dot(subtract(point, start), normal));
  const landOnLeft = offsets.reduce((sum, offset) => sum + offset, 0) > 0;
  const landOffsets = offsets.map((offset) => landOnLeft ? offset : -offset);
  // Clipping against the quay adds intersection vertices at zero depth.
  const landDepth = Math.max(0, ...landOffsets);
  return { waterSide: landOnLeft ? "right" : "left", landDepth };
}

async function main() {
  const terminal = process.argv[2] ?? DEFAULT_TERMINAL;
  const ways = await loadGeometry(terminal);
  const areas = ways.filter(({ id, tags, geometry }) =>
    (String(id) === terminal || tags?.name === terminal)
    && geometry.length >= 4
    && geometry[0].lon === geometry.at(-1).lon
    && geometry[0].lat === geometry.at(-1).lat,
  );
  if (areas.length !== 1) throw new Error("Expected one closed terminal way. Specify its OSM way ID");
  const [area] = areas;
  const { project, unproject } = localProjection(area.geometry[0]);
  const ring = area.geometry.map(project);
  const rect = minimumRectangle(ring);
  if (!rect?.area) throw new Error("The terminal way has no usable area");
  const quay = selectQuay(
    ways.filter(({ tags }) => tags?.man_made === "quay").map(({ geometry }) => geometry.map(project)),
    ring,
  );
  if (!quay) throw new Error("No usable man_made=quay way borders the terminal");

  const { waterSide, landDepth } = landSide(rect.corners, quay);
  // Use the existing Vite dependency to load the same TypeScript used by the app, including on Node 20.
  const vite = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  try {
    const { fitAnchor, formatAnchor } = await vite.ssrLoadModule(
      "/src/components/terminalMap/geo.ts",
    );
    const anchor = fitAnchor({ start: unproject(quay.start), end: unproject(quay.end), waterSide }, { landDepth });
    console.log(`VITE_TERMINAL_ANCHOR=${formatAnchor(anchor)}`);
  } finally {
    await vite.close();
  }
}

main().catch((error) => {
  console.error(`Unable to fit the terminal: ${error.message}. Use the calibration overlay for a visual fit.`);
  process.exitCode = 1;
});
