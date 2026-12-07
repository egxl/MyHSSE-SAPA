import { APP_NAME } from "@sapa/shared";
import { Hono } from "hono";
import { authRoutes } from "./routes/auth";
import { inductionRoutes } from "./routes/induction";
import { simRoutes } from "./routes/sim";

export type Env = {
  DB: D1Database;
  ASSETS: Fetcher;
  SESSION_SECRET: string;
  ENABLE_DEMO_SIM: string;
};

export function getSessionSecret(env: Pick<Env, "SESSION_SECRET">): string {
  return env.SESSION_SECRET || "dev-secret-change-in-prod";
}

const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", (c) => c.json({ ok: true, app: APP_NAME }));

app.route("/api/auth", authRoutes);
app.route("/api/induction", inductionRoutes);
app.route("/api/sim", simRoutes);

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
