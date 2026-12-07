import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { APP_NAME } from "@sapa/shared";

const app = new Hono();

app.get("/health", (c) => c.json({ ok: true, app: APP_NAME }));

const port = Number(process.env.PORT ?? 3001);

if (process.env.NODE_ENV !== "test") {
  serve({ fetch: app.fetch, port }, (info) => {
    console.log(`${APP_NAME} API listening on http://localhost:${info.port}`);
  });
}

export default app;
