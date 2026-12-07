import { APP_NAME } from "@sapa/shared";
import { Hono } from "hono";
import { authRoutes } from "./routes/auth";
import { inductionRoutes } from "./routes/induction";
import { reportRoutes } from "./routes/reports";
import { sanctionRoutes } from "./routes/sanctions";
import { simRoutes } from "./routes/sim";
import { stopWorkRoutes } from "./routes/stop-work";
import { zoneRoutes } from "./routes/zones";

export type Env = {
  DB: D1Database;
  ASSETS: Fetcher;
  SESSION_SECRET: string;
  ENABLE_DEMO_SIM: string;
};

export function getSessionSecret(
  env: Pick<Env, "SESSION_SECRET" | "ENABLE_DEMO_SIM">,
): string {
  if (env.SESSION_SECRET) {
    return env.SESSION_SECRET;
  }
  if (env.ENABLE_DEMO_SIM === "true") {
    return "dev-secret-change-in-prod";
  }
  throw new Error("SESSION_SECRET must be configured when ENABLE_DEMO_SIM is disabled");
}

const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", (c) => c.json({ ok: true, app: APP_NAME }));

app.route("/api/auth", authRoutes);
app.route("/api/induction", inductionRoutes);
app.route("/api/reports", reportRoutes);
app.route("/api/sanctions", sanctionRoutes);
app.route("/api/sim", simRoutes);
app.route("/api/stop-work", stopWorkRoutes);
app.route("/api/zones", zoneRoutes);

app.all("*", (c) => {
  if (c.req.path === "/api" || c.req.path.startsWith("/api/")) {
    return c.json({ error: "NOT_FOUND" }, 404);
  }
  if (!c.env.ASSETS) {
    return c.text("Not Found", 404);
  }
  return c.env.ASSETS.fetch(c.req.raw);
});

export default app;
