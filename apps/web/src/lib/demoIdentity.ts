/**
 * Per-iframe demo identity. The session cookie is shared by the whole origin, so split-screen panes
 * name their own user with `?as=<myhsseId>&embed=1`. The values live in module memory only
 * (never storage) so every iframe keeps its own.
 */

export interface DemoParams {
  /** myhsseId the pane acts as, or null for the normal cookie session. */
  as: string | null;
  /** True when rendered inside a stage iframe (hides account chrome). */
  embed: boolean;
}

/** Pure parser for `?as=…&embed=1`. */
export function parseDemoParams(search: string): DemoParams {
  const params = new URLSearchParams(search);
  const rawAs = params.get("as")?.trim() ?? "";
  // myhsseIds are short alphanumerics with dashes; reject anything else.
  const as = /^[A-Za-z0-9_-]{1,40}$/.test(rawAs) ? rawAs : null;
  const embedValue = params.get("embed");
  const embed = embedValue === "1" || embedValue === "true";
  return { as, embed };
}

let current: DemoParams = { as: null, embed: false };

/** Reads the identity once at boot. Only an embedded page may adopt `as`. */
export function initDemoIdentity(search: string): DemoParams {
  const parsed = parseDemoParams(search);
  current = parsed.embed ? parsed : { as: null, embed: false };
  return current;
}

export function getDemoAs(): string | null {
  return current.as;
}

export function isEmbedded(): boolean {
  return current.embed;
}

/** Test helper. */
export function resetDemoIdentity(): void {
  current = { as: null, embed: false };
}
