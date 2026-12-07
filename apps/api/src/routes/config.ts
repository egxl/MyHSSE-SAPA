import { CalibrationConfigSchema } from "@sapa/shared";
import { Hono } from "hono";
import { createD1, schema } from "../db";
import { requireAuth, type AuthEnv } from "../middleware/auth";
import { loadCalibration } from "./points";

export const configRoutes = new Hono<AuthEnv>();

configRoutes.get("/calibration", requireAuth(["gate", "hsse", "safety_committee"]), async (c) => {
  const calibration = await loadCalibration(createD1(c.env.DB));
  return c.json({ calibration });
});

configRoutes.put("/calibration", requireAuth(["hsse"]), async (c) => {
  const parsed = CalibrationConfigSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "INVALID_INPUT" }, 400);

  const db = createD1(c.env.DB);
  const values = {
    valueJson: JSON.stringify(parsed.data),
    updatedBy: c.get("user").id,
    updatedAt: new Date().toISOString(),
  };
  await db.insert(schema.calibrationConfig).values({ key: "default", ...values })
    .onConflictDoUpdate({ target: schema.calibrationConfig.key, set: values });

  return c.json({ calibration: parsed.data });
});
