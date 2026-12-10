import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { DEMO_KEY_REQUIRED_EVENT } from "../../lib/api";
import type { EmbedMessage } from "./EmbedBridge";

export interface StagePaneHandle {
  /** Client-side navigate inside the iframe (no reload). Queued until the pane reports ready. */
  navigate(path: string): void;
  /** Hide or show the mouse cursor inside the pane (kiosk mode). */
  setCursorHidden(hidden: boolean): void;
}

export interface StagePaneProps {
  /** Initial path, for example "/worker". */
  path: string;
  /** myhsseId the pane acts as. Changing it reloads the iframe. */
  as: string;
  title: string;
  /** Bumped to force a reload (after reset). */
  reloadKey?: number;
  /** Hotkey forwarded from inside the pane. */
  onKey?: (key: string) => void;
  /** Mouse movement or pointer/key input inside the pane. */
  onActivity?: (kind: "move" | "input") => void;
}

export function buildPaneSrc(path: string, as: string): string {
  const joiner = path.includes("?") ? "&" : "?";
  return `${path}${joiner}as=${encodeURIComponent(as)}&embed=1`;
}

/** Same-origin iframe controlled through the `sapa-navigate` / `sapa-ready` postMessage protocol. */
export const StagePane = forwardRef<StagePaneHandle, StagePaneProps>(function StagePane(
  { path, as, title, reloadKey = 0, onKey, onActivity },
  ref,
) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const readyRef = useRef(false);
  const pendingRef = useRef<string | null>(null);
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;
  const onActivityRef = useRef(onActivity);
  onActivityRef.current = onActivity;
  // The initial path only matters when the pane (re)loads; later paths go through navigate().
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const src = useMemo(() => buildPaneSrc(path, as), [as, reloadKey]);

  useImperativeHandle(ref, () => ({
    navigate(next) {
      if (!readyRef.current) {
        pendingRef.current = next;
        return;
      }
      frameRef.current?.contentWindow?.postMessage(
        { type: "sapa-navigate", path: next } satisfies EmbedMessage,
        window.location.origin,
      );
    },
    setCursorHidden(hidden) {
      frameRef.current?.contentWindow?.postMessage(
        { type: "sapa-cursor", hidden } satisfies EmbedMessage,
        window.location.origin,
      );
    },
  }));

  useEffect(() => {
    readyRef.current = false;
  }, [as, reloadKey]);

  useEffect(() => {
    const onMessage = (event: MessageEvent<EmbedMessage>) => {
      if (event.origin !== window.location.origin || event.source !== frameRef.current?.contentWindow) return;
      if (event.data?.type === "sapa-key-required") {
        window.dispatchEvent(new Event(DEMO_KEY_REQUIRED_EVENT));
        return;
      }
      if (event.data?.type === "sapa-activity") {
        onActivityRef.current?.(event.data.kind);
        return;
      }
      if (event.data?.type === "sapa-key") {
        onKeyRef.current?.(event.data.key);
        return;
      }
      if (event.data?.type !== "sapa-ready") return;
      readyRef.current = true;
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (pending) {
        frameRef.current?.contentWindow?.postMessage(
          { type: "sapa-navigate", path: pending } satisfies EmbedMessage,
          window.location.origin,
        );
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <iframe
      key={`${as}:${reloadKey}`}
      ref={frameRef}
      title={title}
      src={src}
      className="h-full w-full border-0 bg-[var(--bg-canvas)]"
    />
  );
});
