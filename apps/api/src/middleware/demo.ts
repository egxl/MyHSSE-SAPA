import type { Context, MiddlewareHandler } from "hono";
import type { Env } from "../index";

/** Minimal context shape so any route env (with or without Variables) can use the guard. */
export interface PresenterCtx {
  env: Env;
  req: { header(name: string): string | undefined };
  json: Context["json"];
}

export const DEMO_KEY_HEADER = "X-Demo-Key";
export const DEMO_AS_HEADER = "X-Demo-As";

/** Constant-time-ish string compare (lengths leak, which is fine for a demo key). */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * True when no presenter key is configured (local dev / tests) or the request
 * carries a matching `X-Demo-Key` header.
 */
export function isPresenter(c: PresenterCtx): boolean {
  const required = c.env.DEMO_PRESENTER_KEY;
  if (!required) return true;
  const provided = c.req.header(DEMO_KEY_HEADER) ?? "";
  return safeEqual(provided, required);
}

/**
 * Returns a 403 `DEMO_KEY_REQUIRED` response when a key is configured and the request lacks it,
 * otherwise `null`.
 */
export function requirePresenter(c: PresenterCtx): Response | null {
  if (isPresenter(c)) return null;
  return c.json({ error: "DEMO_KEY_REQUIRED" }, 403);
}

export const presenterGuard: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const denied = requirePresenter(c);
  if (denied) return denied;
  await next();
};
