import { useEffect, useState, type ButtonHTMLAttributes, type HTMLAttributes } from "react";
import { Moon, Sun } from "lucide-react";
import type { AccessStatus, TierName } from "@sapa/shared";

/**
 * Critically damped Apple HIG spring preset (damping: 1.0 / bounce: 0, response: 0.35s).
 */
export const APPLE_SPRING = {
  type: "spring" as const,
  bounce: 0,
  duration: 0.35,
};

export type AppleButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type AppleButtonSize = "sm" | "md" | "lg";

export interface AppleButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: AppleButtonVariant;
  size?: AppleButtonSize;
  fullWidth?: boolean;
  loading?: boolean;
}

const BUTTON_SIZE_CLASSES: Record<AppleButtonSize, string> = {
  sm: "h-9 px-3.5 text-sm rounded-xl gap-1.5",
  md: "h-11 px-4 text-base rounded-2xl gap-2",
  lg: "h-12 px-5 text-base rounded-2xl gap-2",
};

function getButtonVariantStyle(variant: AppleButtonVariant): React.CSSProperties {
  switch (variant) {
    case "primary":
      return {
        backgroundColor: "var(--tint-primary)",
        color: "var(--text-on-tint)",
      };
    case "danger":
      return {
        backgroundColor: "var(--k3-danger)",
        color: "var(--text-on-tint)",
      };
    case "secondary":
      return {
        backgroundColor: "var(--bg-surface-secondary)",
        color: "var(--text-primary)",
        border: "1px solid var(--border-subtle)",
      };
    case "ghost":
      return {
        backgroundColor: "transparent",
        color: "var(--tint-primary)",
      };
  }
}

/**
 * Tactile Apple HIG button with instant pointer-down `scale(0.97)` feedback.
 */
export function AppleButton({
  variant = "primary",
  size = "md",
  fullWidth = false,
  loading = false,
  disabled,
  className = "",
  style,
  type = "button",
  children,
  ...rest
}: AppleButtonProps) {
  const isDisabled = Boolean(disabled || loading);

  return (
    <button
      type={type}
      disabled={isDisabled}
      className={[
        "apple-pressable inline-flex items-center justify-center font-semibold tracking-tight",
        "select-none cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tint-primary)]",
        BUTTON_SIZE_CLASSES[size],
        fullWidth ? "w-full" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{
        ...getButtonVariantStyle(variant),
        ...style,
      }}
      {...rest}
    >
      {loading ? (
        <span
          aria-hidden="true"
          className="inline-block h-4 w-4 rounded-full border-2 border-current border-t-transparent animate-spin"
        />
      ) : null}
      {children}
    </button>
  );
}

const ACCESS_STATUS_META: Record<
  AccessStatus,
  {
    label: string;
    fgVar: string;
    bgVar: string;
  }
> = {
  unverified: {
    label: "Belum terverifikasi",
    fgVar: "var(--k3-neutral)",
    bgVar: "var(--k3-neutral-soft)",
  },
  inactive: {
    label: "Akses belum aktif",
    fgVar: "var(--k3-warn)",
    bgVar: "var(--k3-warn-soft)",
  },
  active: {
    label: "Akses aktif",
    fgVar: "var(--k3-safe)",
    bgVar: "var(--k3-safe-soft)",
  },
  blocked: {
    label: "Akses diblokir",
    fgVar: "var(--k3-danger)",
    bgVar: "var(--k3-danger-soft)",
  },
};

export interface StatusPillProps {
  status: AccessStatus;
  size?: "sm" | "md";
  className?: string;
}

/**
 * Semantic K3 access status badge (`Belum terverifikasi`, `Akses belum aktif`, `Akses aktif`, `Akses diblokir`).
 */
export function StatusPill({ status, size = "sm", className = "" }: StatusPillProps) {
  const meta = ACCESS_STATUS_META[status];
  const sizeClass =
    size === "sm" ? "px-2.5 py-1 text-xs gap-1.5" : "px-3 py-1.5 text-sm gap-2";

  return (
    <span
      className={[
        "inline-flex items-center rounded-full font-semibold tracking-tight whitespace-nowrap",
        sizeClass,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{
        color: meta.fgVar,
        backgroundColor: meta.bgVar,
        border: "1px solid var(--border-subtle)",
      }}
    >
      <span
        aria-hidden="true"
        className="h-2 w-2 rounded-full shrink-0"
        style={{ backgroundColor: meta.fgVar }}
      />
      <span>{meta.label}</span>
    </span>
  );
}

const TIER_META: Record<TierName, { fgVar: string; bgVar: string }> = {
  Bronze: { fgVar: "var(--k3-warn)", bgVar: "var(--k3-warn-soft)" },
  Silver: { fgVar: "var(--k3-neutral)", bgVar: "var(--k3-neutral-soft)" },
  Gold: { fgVar: "var(--k3-warn)", bgVar: "var(--k3-warn-soft)" },
  Platinum: { fgVar: "var(--tint-primary)", bgVar: "var(--tint-primary-soft)" },
};

export interface TierBadgeProps {
  tier: TierName;
  className?: string;
}

/**
 * Compact K3 gamification tier pill (`Bronze` | `Silver` | `Gold` | `Platinum`).
 */
export function TierBadge({ tier, className = "" }: TierBadgeProps) {
  const meta = TIER_META[tier];
  return (
    <span
      className={[
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-tight",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{
        color: meta.fgVar,
        backgroundColor: meta.bgVar,
        border: "1px solid var(--border-subtle)",
      }}
    >
      {tier}
    </span>
  );
}

export interface GlassCardProps extends HTMLAttributes<HTMLDivElement> {
  padding?: "none" | "sm" | "md" | "lg";
}

const CARD_PADDING_CLASSES: Record<NonNullable<GlassCardProps["padding"]>, string> = {
  none: "",
  sm: "p-3",
  md: "p-4 sm:p-5",
  lg: "p-5 sm:p-6",
};

/**
 * Translucent Apple HIG material card with hairline border and layered elevation.
 */
export function GlassCard({
  padding = "md",
  className = "",
  children,
  ...rest
}: GlassCardProps) {
  return (
    <div
      className={["apple-glass rounded-2xl", CARD_PADDING_CLASSES[padding], className]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    >
      {children}
    </div>
  );
}

type ThemeMode = "light" | "dark";
const THEME_STORAGE_KEY = "sapa-theme";

function resolveInitialTheme(): ThemeMode {
  if (typeof window === "undefined") {
    return "light";
  }
  const attr = document.documentElement.dataset.theme;
  if (attr === "light" || attr === "dark") {
    return attr;
  }
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === "light" || saved === "dark") {
    return saved;
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * Applies the persisted theme preference (or system default) to `document.documentElement`.
 */
export function applySavedTheme(): ThemeMode {
  const mode = resolveInitialTheme();
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = mode;
  }
  return mode;
}

export interface ThemeToggleProps {
  className?: string;
}

/**
 * Adaptive Light/Dark mode toggle syncing `data-theme` and `localStorage`.
 */
export function ThemeToggle({ className = "" }: ThemeToggleProps) {
  const [theme, setTheme] = useState<ThemeMode>(() => resolveInitialTheme());

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  const isDark = theme === "dark";

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label={isDark ? "Ubah ke mode terang" : "Ubah ke mode gelap"}
      title={isDark ? "Mode Terang" : "Mode Gelap"}
      className={[
        "apple-pressable inline-flex h-9 w-9 items-center justify-center rounded-full cursor-pointer",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tint-primary)]",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{
        backgroundColor: "var(--bg-surface-secondary)",
        color: "var(--text-primary)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}
