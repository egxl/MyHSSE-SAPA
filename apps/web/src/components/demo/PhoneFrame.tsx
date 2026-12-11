import { useEffect, useRef, useState, type ReactNode } from "react";

export const PHONE_WIDTH = 390;
export const PHONE_HEIGHT = 844;

/** Largest scale (≤ 1) at which a phone of the given size fits the available box. */
export function fitScale(availW: number, availH: number, w = PHONE_WIDTH, h = PHONE_HEIGHT): number {
  if (availW <= 0 || availH <= 0) return 1;
  return Math.min(1, availW / w, availH / h);
}

/**
 * CSS-only phone bezel, about 390×844, scaled down to fit its container.
 * Children render inside the screen (an iframe, so `position: fixed` chrome stays in the frame).
 */
export function PhoneFrame({ children }: { children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setScale(fitScale(el.clientWidth - 24, el.clientHeight - 24));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={boxRef} className="grid h-full w-full place-items-center overflow-hidden">
      <div
        style={{
          width: PHONE_WIDTH * scale + 20 * scale,
          height: PHONE_HEIGHT * scale + 20 * scale,
        }}
      >
        <div
          style={{
            width: PHONE_WIDTH + 20,
            height: PHONE_HEIGHT + 20,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            padding: 10,
            borderRadius: 52,
            background: "#111",
            boxShadow: "0 0 0 2px #333, 0 24px 60px rgba(0,0,0,.45)",
          }}
        >
          <div
            className="relative overflow-hidden bg-[var(--bg-canvas)]"
            style={{ width: PHONE_WIDTH, height: PHONE_HEIGHT, borderRadius: 42 }}
          >
            {children}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-2 h-[22px] w-[96px] -translate-x-1/2 rounded-full bg-black"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
