import { UserRoleSchema, type UserRole } from "@sapa/shared";
import { eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import { createD1, schema } from "../db";
import { verifyPin } from "../db/seed";
import { getSessionSecret } from "../index";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signSessionCookie,
} from "../lib/session";
import { requireAuth, toPublicUser, type AuthEnv } from "../middleware/auth";
import { requirePresenter } from "../middleware/demo";

interface LoginBody {
  myhsseId: string;
  pin: string;
}

interface DemoSwitchBody {
  userId?: string;
  myhsseId?: string;
  role?: UserRole;
}

function parseLoginBody(raw: unknown): LoginBody | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const record = raw as Record<string, unknown>;
  if (typeof record.myhsseId !== "string" || typeof record.pin !== "string") {
    return null;
  }
  const myhsseId = record.myhsseId.trim();
  if (!myhsseId || !record.pin) {
    return null;
  }
  return { myhsseId, pin: record.pin };
}

function parseDemoSwitchBody(raw: unknown): DemoSwitchBody | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const userId =
    typeof record.userId === "string" && record.userId.trim()
      ? record.userId.trim()
      : undefined;
  const myhsseId =
    typeof record.myhsseId === "string" && record.myhsseId.trim()
      ? record.myhsseId.trim()
      : undefined;
  let role: UserRole | undefined;
  if (record.role !== undefined) {
    const parsedRole = UserRoleSchema.safeParse(record.role);
    if (!parsedRole.success) {
      return null;
    }
    role = parsedRole.data;
  }
  if (!userId && !myhsseId && !role) {
    return null;
  }
  return { userId, myhsseId, role };
}

function isHttpsRequest(c: Context<AuthEnv>): boolean {
  try {
    return new URL(c.req.url).protocol === "https:";
  } catch {
    return false;
  }
}

export async function issueSessionCookie(
  c: Context<AuthEnv>,
  userRow: typeof schema.users.$inferSelect,
): Promise<void> {
  const token = await signSessionCookie(
    { userId: userRow.id, role: userRow.role },
    getSessionSecret(c.env),
  );
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
    secure: isHttpsRequest(c),
  });
}

async function readJsonBody(c: Context<AuthEnv>): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

export const authRoutes = new Hono<AuthEnv>();

authRoutes.post("/login", async (c) => {
  const input = parseLoginBody(await readJsonBody(c));
  if (!input) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }

  const db = createD1(c.env.DB);
  const userRow = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.myhsseId, input.myhsseId))
    .get();

  if (!userRow || !(await verifyPin(input.pin, userRow.pinHash))) {
    return c.json({ error: "INVALID_CREDENTIALS" }, 401);
  }

  await issueSessionCookie(c, userRow);
  return c.json({ user: toPublicUser(userRow) });
});

authRoutes.post("/logout", (c) => {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    path: "/",
    httpOnly: true,
    sameSite: "Lax",
    secure: isHttpsRequest(c),
  });
  return c.json({ ok: true });
});

authRoutes.get("/me", requireAuth(), (c) => {
  return c.json({ user: c.get("user") });
});

authRoutes.post("/demo-switch", async (c) => {
  if (c.env.ENABLE_DEMO_SIM !== "true") {
    return c.json({ error: "DEMO_SIM_DISABLED" }, 403);
  }
  const denied = requirePresenter(c);
  if (denied) return denied;

  const input = parseDemoSwitchBody(await readJsonBody(c));
  if (!input) {
    return c.json({ error: "INVALID_INPUT" }, 400);
  }

  const db = createD1(c.env.DB);
  const condition = input.userId
    ? eq(schema.users.id, input.userId)
    : input.myhsseId
      ? eq(schema.users.myhsseId, input.myhsseId)
      : eq(schema.users.role, input.role!);

  const targetUser = await db.select().from(schema.users).where(condition).get();
  if (!targetUser) {
    return c.json({ error: "USER_NOT_FOUND" }, 404);
  }

  await issueSessionCookie(c, targetUser);
  return c.json({ user: toPublicUser(targetUser) });
});
