import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { DEMO_RESET_EVENT } from "../../lib/api";
import { isEmbedded } from "../../lib/demoIdentity";
import { onDemoChanged } from "../../lib/demoSync";

export type EmbedMessage =
  | { type: "sapa-navigate"; path: string }
  | { type: "sapa-ready" }
  | { type: "sapa-key"; key: string };

/** Keys the stage listens for; embedded panes forward them so hotkeys work while a pane has focus. */
export function isStageHotkey(key: string): boolean {
  return (
    key === "ArrowRight" || key === "ArrowLeft" || key === " " || key === "Escape" ||
    /^[1-9]$/.test(key) || key === "r" || key === "R" || key === "p" || key === "P" || key === "q" || key === "Q"
  );
}

export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
}

/** Only same-app relative paths may be navigated to by the parent. */
export function isSafePath(path: unknown): path is string {
  return typeof path === "string" && path.startsWith("/") && !path.startsWith("//");
}

/**
 * Mounted once at the app root.
 * - Every page: refetches when another pane announces a mutation (BroadcastChannel).
 * - Embedded panes: obey `{type:"sapa-navigate", path}` from the stage and announce `{type:"sapa-ready"}`.
 */
export function EmbedBridge() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    let timer: number | undefined;
    const off = onDemoChanged((message) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (message.reset) window.dispatchEvent(new Event(DEMO_RESET_EVENT));
        void queryClient.invalidateQueries();
      }, 80);
    });
    return () => {
      window.clearTimeout(timer);
      off();
    };
  }, [queryClient]);

  useEffect(() => {
    if (!isEmbedded() || window.parent === window) return;
    const onMessage = (event: MessageEvent<EmbedMessage>) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      if (event.data?.type === "sapa-navigate" && isSafePath(event.data.path)) {
        navigate(event.data.path);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target) || !isStageHotkey(event.key)) return;
      window.parent.postMessage({ type: "sapa-key", key: event.key } satisfies EmbedMessage, window.location.origin);
    };
    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onKeyDown);
    window.parent.postMessage({ type: "sapa-ready" } satisfies EmbedMessage, window.location.origin);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [navigate]);

  return null;
}
