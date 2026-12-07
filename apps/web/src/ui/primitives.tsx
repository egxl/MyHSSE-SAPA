import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from "react";
import { Award, Ban, CheckCircle2, CircleDashed, Clock, Moon, Sun, X } from "lucide-react";
import type { AccessStatus, TierName } from "@sapa/shared";

/**
 * Critically damped Apple HIG spring preset (damping: 1.0 / bounce: 0, response: 0.35s).
 */
export const APPLE_SPRING = {
  type: "spring" as const,
  bounce: 0,
  duration: 0.35,
};

export const FIELD_CLASS =
  "h-11 w-full rounded-[10px] px-3 type-body bg-[var(--fill)] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]";

export const SEGMENTED_LIST_CLASS =
  "inline-flex items-center rounded-[9px] p-0.5 bg-[var(--fill)]";

export const SEGMENTED_TRIGGER_CLASS =
  "apple-pressable rounded-[7px] px-3 py-1.5 type-footnote font-semibold cursor-pointer text-[var(--text-secondary)] data-[state=active]:bg-[var(--segmented-thumb)] data-[state=active]:text-[var(--text-primary)] data-[state=active]:[box-shadow:var(--segmented-thumb-shadow)]";

export type AppleButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type AppleButtonSize = "sm" | "md" | "lg";

export interface AppleButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: AppleButtonVariant;
  size?: AppleButtonSize;
  fullWidth?: boolean;
  loading?: boolean;
}

const BUTTON_SIZE_CLASSES: Record<AppleButtonSize, string> = {
  sm: "h-9 px-3.5 text-[0.9375rem] gap-1.5",
  md: "h-11 px-4 text-[1.0625rem] gap-2",
  lg: "h-[3.125rem] px-5 text-[1.0625rem] gap-2",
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
        backgroundColor: "var(--fill)",
        color: "var(--tint-primary)",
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
        "apple-pressable inline-flex items-center justify-center rounded-xl font-semibold",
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
    Icon: typeof CircleDashed;
  }
> = {
  unverified: {
    label: "Belum terverifikasi",
    fgVar: "var(--text-secondary)",
    Icon: CircleDashed,
  },
  inactive: {
    label: "Akses belum aktif",
    fgVar: "var(--k3-warn)",
    Icon: Clock,
  },
  active: {
    label: "Akses aktif",
    fgVar: "var(--k3-safe)",
    Icon: CheckCircle2,
  },
  blocked: {
    label: "Akses diblokir",
    fgVar: "var(--k3-danger)",
    Icon: Ban,
  },
};

export interface StatusLabelProps {
  status: AccessStatus;
  compact?: boolean;
  className?: string;
}

/**
 * Semantic K3 access status indicator using colored SF-style glyph + plain text.
 */
export function StatusLabel({ status, compact = false, className = "" }: StatusLabelProps) {
  const meta = ACCESS_STATUS_META[status];
  const Icon = meta.Icon;

  return (
    <span
      title={compact ? meta.label : undefined}
      className={[
        "inline-flex items-center gap-1 type-footnote font-semibold whitespace-nowrap",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ color: meta.fgVar }}
    >
      <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
      <span className={compact ? "sr-only" : undefined}>{meta.label}</span>
    </span>
  );
}

export interface TierLabelProps {
  tier: TierName;
  className?: string;
}

/**
 * Compact K3 gamification tier label (`Bronze` | `Silver` | `Gold` | `Platinum`).
 */
export function TierLabel({ tier, className = "" }: TierLabelProps) {
  return (
    <span
      className={[
        "inline-flex items-center gap-1 type-footnote font-semibold whitespace-nowrap",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ color: "var(--text-secondary)" }}
    >
      <Award aria-hidden="true" className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
      <span>{tier}</span>
    </span>
  );
}

export interface CriticalBadgeProps {
  children: ReactNode;
  className?: string;
}

/**
 * High-severity filled capsule reserved strictly for active Stop Work alerts.
 */
export function CriticalBadge({ children, className = "" }: CriticalBadgeProps) {
  return (
    <span
      className={[
        "inline-flex items-center rounded-full px-2 py-0.5 type-caption font-bold whitespace-nowrap",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{
        backgroundColor: "var(--k3-danger)",
        color: "var(--text-on-tint)",
      }}
    >
      {children}
    </span>
  );
}

export interface SectionHeaderProps extends HTMLAttributes<HTMLElement> {
  as?: "h2" | "h3" | "p";
}

/**
 * iOS grouped section header rendered above a card.
 */
export function SectionHeader({
  as: Tag = "h2",
  className = "",
  children,
  ...rest
}: SectionHeaderProps) {
  return (
    <Tag className={["type-section-header", className].filter(Boolean).join(" ")} {...rest}>
      {children}
    </Tag>
  );
}

export interface SegmentedControlItem {
  value: string;
  label: string;
}

export interface SegmentedControlProps {
  items: SegmentedControlItem[];
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Apple-style segmented control with raised thumb over neutral fill track.
 */
export function SegmentedControl({
  items,
  value,
  onChange,
  ariaLabel,
  disabled = false,
  className = "",
}: SegmentedControlProps) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={["inline-flex items-center rounded-[9px] p-0.5 gap-0.5", className]
        .filter(Boolean)
        .join(" ")}
      style={{ backgroundColor: "var(--fill)" }}
    >
      {items.map((item) => {
        const isActive = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            disabled={disabled}
            aria-pressed={isActive}
            onClick={() => onChange(item.value)}
            className="apple-pressable rounded-[7px] px-2.5 py-1 type-footnote font-semibold cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: isActive ? "var(--segmented-thumb)" : "transparent",
              boxShadow: isActive ? "var(--segmented-thumb-shadow)" : "none",
              color: isActive ? "var(--text-primary)" : "var(--text-secondary)",
            }}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export interface GlassCardProps extends HTMLAttributes<HTMLDivElement> {
  padding?: "none" | "sm" | "md" | "lg";
  inset?: boolean;
}

const CARD_PADDING_CLASSES: Record<NonNullable<GlassCardProps["padding"]>, string> = {
  none: "",
  sm: "p-3",
  md: "p-4",
  lg: "p-5",
};

/**
 * Opaque iOS inset-grouped surface card with optional hairline-separated rows.
 */
export function GlassCard({
  padding = "md",
  inset = false,
  className = "",
  style,
  children,
  ...rest
}: GlassCardProps) {
  return (
    <div
      className={[
        "rounded-xl",
        inset ? "p-0 overflow-hidden grouped-rows" : CARD_PADDING_CLASSES[padding],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{
        backgroundColor: "var(--bg-surface)",
        ...style,
      }}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface PhotoLightboxProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  src: string | null | undefined;
  alt: string;
  caption?: string;
}

/**
 * Full-screen evidence & PPE photo viewer without blur scrims or cropping.
 */
export function PhotoLightbox({
  open,
  onOpenChange,
  src,
  alt,
  caption,
}: PhotoLightboxProps) {
  if (!src) return null;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/95" />
        <Dialog.Content
          aria-label={alt}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center p-4 outline-none"
        >
          <Dialog.Close asChild>
            <button
              type="button"
              aria-label="Tutup foto"
              className="apple-pressable fixed right-4 top-4 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </Dialog.Close>
          <img
            src={src}
            alt={alt}
            className="max-h-[88dvh] max-w-[94vw] object-contain rounded-lg"
          />
          {caption ? (
            <Dialog.Description className="mt-3 text-center type-footnote text-white/80">
              {caption}
            </Dialog.Description>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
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
        backgroundColor: "var(--fill)",
        color: "var(--text-primary)",
      }}
    >
      {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}
