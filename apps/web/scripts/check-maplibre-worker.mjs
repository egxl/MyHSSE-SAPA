import { readFile, readdir } from "node:fs/promises";

const assetsDir = new URL("../dist/assets/", import.meta.url);
const assets = await readdir(assetsDir);
const workers = assets.filter((name) => /^maplibre-gl-worker-.+\.mjs$/.test(name));
if (workers.length === 0) {
  throw new Error("Build is missing the hashed MapLibre worker module");
}

const mapChunks = assets.filter((name) => /^(maplibre-gl|GeoTerminalMap|GeoMiniMap|maplibreWorker|geo)-.+\.js$/.test(name));
for (const name of mapChunks) {
  const chunk = await readFile(new URL(name, assetsDir), "utf8");
  const worker = workers.find((file) => chunk.includes(`/assets/${file}`));
  if (worker) {
    console.log(`MapLibre worker verified: ${name} references ${worker}`);
    process.exit(0);
  }
}

throw new Error("Built map chunks do not reference the hashed MapLibre worker module");
