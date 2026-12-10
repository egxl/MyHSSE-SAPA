import { useEffect } from "react";

interface WakeLockSentinelLike {
  release(): Promise<void>;
}

/** Keeps the screen awake while `active` (kiosk autoplay). A no-op where the Wake Lock API is missing. */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    const wakeLock = (navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<WakeLockSentinelLike> } })
      .wakeLock;
    if (!active || !wakeLock) return;
    let sentinel: WakeLockSentinelLike | null = null;
    let cancelled = false;

    const acquire = async () => {
      try {
        const next = await wakeLock.request("screen");
        if (cancelled) void next.release();
        else sentinel = next;
      } catch {
        // Denied (for example page hidden or low battery): autoplay still works, the screen may sleep.
      }
    };
    // The lock is dropped when the tab is hidden; take it again when it comes back.
    const onVisible = () => {
      if (document.visibilityState === "visible") void acquire();
    };

    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void sentinel?.release();
    };
  }, [active]);
}
