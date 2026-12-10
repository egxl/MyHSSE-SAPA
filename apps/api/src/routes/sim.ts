import { Hono } from "hono";
import { createD1 } from "../db";
import { applyScenario, isScenarioName, SCENARIO_NAMES } from "../db/scenarios";
import { seedDemoDatabase } from "../db/seed";
import { seedShowcaseData } from "../db/showcase";
import type { Env } from "../index";
import { presenterGuard } from "../middleware/demo";

export const simRoutes = new Hono<{ Bindings: Env }>();

simRoutes.use("*", presenterGuard);

simRoutes.post("/reset", async (c) => {
  if (c.env.ENABLE_DEMO_SIM !== "true") {
    return c.json({ error: "DEMO_SIM_DISABLED" }, 403);
  }

  const db = createD1(c.env.DB);
  await seedDemoDatabase(db);
  await seedShowcaseData(db);
  return c.json({ ok: true, reset: true });
});

simRoutes.post("/scenario/:name", async (c) => {
  if (c.env.ENABLE_DEMO_SIM !== "true") {
    return c.json({ error: "DEMO_SIM_DISABLED" }, 403);
  }
  const name = c.req.param("name");
  if (!isScenarioName(name)) {
    return c.json({ error: "UNKNOWN_SCENARIO", scenarios: SCENARIO_NAMES }, 404);
  }

  await applyScenario(createD1(c.env.DB), name);
  return c.json({ ok: true, reset: true, scenario: name });
});
