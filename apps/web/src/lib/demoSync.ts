/**
 * Instant cross-pane refresh for the split-screen stage. There is no realtime server channel, so
 * after any successful mutation the page posts on a BroadcastChannel; every other same-origin
 * page (the stage and its iframes) invalidates its queries. Polling stays as the fallback.
 */

export const DEMO_SYNC_CHANNEL = "sapa-demo";

export interface DemoSyncMessage {
  type: "changed";
  /** True when the change was a demo reset or scenario switch (panes drop local state). */
  reset?: boolean;
}

let channel: BroadcastChannel | null | undefined;

function getChannel(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(DEMO_SYNC_CHANNEL);
  return channel;
}

export function broadcastChanged(message: Omit<DemoSyncMessage, "type"> = {}): void {
  getChannel()?.postMessage({ type: "changed", ...message } satisfies DemoSyncMessage);
}

/** Pure: should a finished request announce a change to other panes? */
export function shouldBroadcast(path: string, method: string | undefined, ok: boolean): DemoSyncMessage | null {
  if (!ok) return null;
  const verb = (method ?? "GET").toUpperCase();
  if (verb === "GET" || verb === "HEAD") return null;
  const reset = path.startsWith("/api/sim/");
  return reset ? { type: "changed", reset: true } : { type: "changed" };
}

/** Subscribes to changes from other pages. Returns an unsubscribe function. */
export function onDemoChanged(handler: (message: DemoSyncMessage) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const listener = new BroadcastChannel(DEMO_SYNC_CHANNEL);
  listener.onmessage = (event: MessageEvent<DemoSyncMessage>) => {
    if (event.data?.type === "changed") handler(event.data);
  };
  return () => listener.close();
}
