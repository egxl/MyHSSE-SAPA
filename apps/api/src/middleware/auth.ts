import type { UserRole } from "@sapa/shared";
import { eq } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import { createD1, schema } from "../db";
import { getSessionSecret, type Env } from "../index";
import { SESSION_COOKIE_NAME, verifySessionCookie } from "../lib/session";
import { DEMO_AS_HEADER, isPresenter } from "./demo";

export type AuthUser = Omit<typeof schema.users.$inferSelect, "pinHash">;

export type AuthEnv = {
  Bindings: Env;
  Variables: {
    user: AuthUser;
  };
};

/**
 * Strips `pinHash` before returning or attaching a user record to request context.
 */
export function toPublicUser(row: typeof schema.users.$inferSelect): AuthUser {
  const { pinHash: _pinHash, ...publicUser } = row;
  return publicUser;
}

/**
 * Verifies the signed `sapa_session` cookie, loads the active user from D1 into `c.get("user")`,
 * and optionally enforces RBAC against `allowedRoles`.
 */
export function requireAuth(allowedRoles?: UserRole[]): MiddlewareHandler<AuthEnv> {
  return async (c, next) => {
    const db = createD1(c.env.DB);

    // Demo split-screen: each iframe pane names its own user via `X-Demo-As` (no cookie issued).
    const demoAs = c.req.header(DEMO_AS_HEADER)?.trim();
    let userRow: typeof schema.users.$inferSelect | undefined;
    if (demoAs && c.env.ENABLE_DEMO_SIM === "true") {
      // A pane asking to act as someone needs the presenter key (when one is configured); the
      // 403 makes the stage ask for it instead of failing as "signed out".
      if (!isPresenter(c)) {
        return c.json({ error: "DEMO_KEY_REQUIRED" }, 403);
      }
      userRow = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.myhsseId, demoAs))
        .get();
    } else {
      const token = getCookie(c, SESSION_COOKIE_NAME);
      if (!token) {
        return c.json({ error: "UNAUTHORIZED" }, 401);
      }

      const session = await verifySessionCookie(token, getSessionSecret(c.env));
      if (!session) {
        return c.json({ error: "UNAUTHORIZED" }, 401);
      }

      userRow = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, session.userId))
        .get();
    }

    if (!userRow) {
      return c.json({ error: "UNAUTHORIZED" }, 401);
    }

    const publicUser = toPublicUser(userRow);
    c.set("user", publicUser);

    if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(publicUser.role)) {
      return c.json({ error: "FORBIDDEN" }, 403);
    }

    await next();
  };
}
