import * as Dialog from "@radix-ui/react-dialog";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Award, Ban, Check, CheckCircle2, ChevronDown, CircleDashed, Clock, Moon, Sun, X, type LucideIcon } from "lucide-react";
import { animate, motion, useReducedMotion } from "motion/react";
import type { AccessStatus, TierName } from "@sapa/shared";

/**
 * Critically damped Apple HIG spring preset (damping: 1.0 / bounce: 0, response: 0.35s).
 */
export const APPLE_SPRING = {
  type: "spring" as const,
  bounce: 0,
  duration: 0.35,
};

/** Same curves as `--ease-out` / `--ease-drawer` in tokens.css, for motion's JS animations. */
export const EASE_OUT = [0.23, 1, 0.32, 1] as const;
export const EASE_DRAWER = [0.32, 0.72, 0, 1] as const;

export interface AnimatedNumberProps {
  value: number;
  format: (value: number) => string;
  /** Start the first animation from here instead of `value` (e.g. last points the user saw). */
  from?: number;
  duration?: number;
  className?: string;
}

/**
 * Number that counts to each new value (ease-out). Reduced motion: jumps straight to the value.
 * Interrupted counts continue from the number currently on screen.
 */
export function AnimatedNumber({ value, format, from, duration = 0.6, className }: AnimatedNumberProps) {
  const reduceMotion = useReducedMotion();
  const shown = useRef(from ?? value);
  const [display, setDisplay] = useState(shown.current);

  useEffect(() => {
    if (reduceMotion || shown.current === value) {
      shown.current = value;
      setDisplay(value);
      return;
    }
    const controls = animate(shown.current, value, {
      duration,
      ease: EASE_OUT,
      onUpdate: (latest) => {
        shown.current = latest;
        setDisplay(latest);
      },
    });
    return () => controls.stop();
  }, [duration, reduceMotion, value]);

  return <span className={className}>{format(Math.round(display))}</span>;
}

/**
 * Queue row that enters from below, leaves toward the right ("done"), and lets siblings close the
 * gap. Use inside `<AnimatePresence mode="popLayout" initial={false}>` so the first load is still.
 */
export function QueueItem({ children }: { children: ReactNode }) {
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0, x: 0, transition: { duration: 0.22, ease: EASE_OUT } }}
      exit={{ opacity: 0, x: 24, transition: { duration: 0.18, ease: EASE_OUT } }}
      transition={{ layout: { duration: 0.22, ease: EASE_OUT } }}
    >
      {children}
    </motion.div>
  );
}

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
      style={{ color: tierColor(tier) }}
    >
      <Award aria-hidden="true" className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
      <span>{tier}</span>
    </span>
  );
}

/** CSS color for a tier, from the `--tier-*` tokens. */
export function tierColor(tier: TierName): string {
  return `var(--tier-${tier.toLowerCase()})`;
}

export interface TierRingProps {
  tier: TierName;
  /** Progress toward the next tier, 0–1. Pass 1 at the top tier. */
  progress: number;
  /** Where the fill starts on first render (animates to `progress` over 600 ms). */
  fromProgress?: number;
  size?: number;
  children?: ReactNode;
  label: string;
}

/**
 * Circular progress toward the next tier, drawn in the current tier's color.
 */
export function TierRing({ tier, progress, fromProgress, size = 112, children, label }: TierRingProps) {
  const stroke = 8;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  const clamped = clamp(progress);
  const start = clamp(fromProgress ?? progress);
  return (
    <div
      role="img"
      aria-label={label}
      className="relative inline-grid shrink-0 place-items-center"
      style={{ width: size, height: size }}
    >
      <svg aria-hidden="true" width={size} height={size} className="absolute inset-0 -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--fill-strong)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={tierColor(tier)}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference * (1 - start) }}
          animate={{ strokeDashoffset: circumference * (1 - clamped) }}
          transition={{ duration: 0.6, ease: EASE_OUT }}
        />
      </svg>
      <div className="relative text-center">{children}</div>
    </div>
  );
}

export interface SparklineProps {
  values: number[];
  /** Stroke color; defaults to the primary tint. */
  color?: string;
  /** Fixed max for the y axis (e.g. 100 for percentages); defaults to the series max. */
  max?: number;
  className?: string;
}

/**
 * Tiny static trend line (no axes) for KPI tiles. Decorative: the tile's number carries the value.
 */
export function Sparkline({ values, color = "var(--tint-primary)", max, className = "" }: SparklineProps) {
  const gradientId = useId();
  if (values.length < 2) return null;
  const width = 100;
  const height = 28;
  const top = max ?? Math.max(...values, 1);
  const points = values.map((value, index) => {
    const x = (index / (values.length - 1)) * width;
    const y = height - 2 - (Math.min(value, top) / top) * (height - 4);
    return [x, y] as const;
  });
  const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const [lastX, lastY] = points[points.length - 1];
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={["block h-7 w-full overflow-visible", className].filter(Boolean).join(" ")}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,${height} ${line} ${width},${height}`} fill={`url(#${gradientId})`} />
      <polyline points={line} fill="none" stroke={color} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={lastX} cy={lastY} r={2.25} fill={color} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  /** Optional call to action (a button or link). */
  action?: ReactNode;
  tone?: "neutral" | "safe";
  className?: string;
}

/**
 * Friendly empty state: tinted icon, title, one line of help, optional action.
 */
export function EmptyState({ icon: Icon, title, description, action, tone = "neutral", className = "" }: EmptyStateProps) {
  const color = tone === "safe" ? "var(--k3-safe)" : "var(--tint-primary)";
  return (
    <div className={["flex flex-col items-center gap-2 px-4 py-6 text-center", className].filter(Boolean).join(" ")}>
      <span
        aria-hidden="true"
        className="grid h-11 w-11 place-items-center rounded-full"
        style={{ backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)`, color }}
      >
        <Icon className="h-5 w-5" strokeWidth={2.25} />
      </span>
      <p className="type-headline">{title}</p>
      {description && <p className="max-w-sm type-subhead text-[var(--text-secondary)]">{description}</p>}
      {action && <div className="pt-1">{action}</div>}
    </div>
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
        boxShadow: "var(--card-highlight)",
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

export interface AppleSelectOption {
  value: string;
  label: string;
  description?: string;
}

export interface AppleSelectProps {
  id?: string;
  label?: string;
  value: string;
  options: AppleSelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  placement?: "top" | "bottom";
  className?: string;
}

/**
 * Apple HIG custom dropdown replacing native `<select>` for consistent spacing,
 * inset chevron alignment, and elevated popover menu styling.
 */
export function AppleSelect({
  id,
  label,
  value,
  options,
  onChange,
  disabled = false,
  placeholder,
  placement = "bottom",
  className = "",
}: AppleSelectProps) {
  const generatedId = useId();
  const triggerId = id ?? `apple-select-${generatedId}`;
  const labelId = `${triggerId}-label`;
  const listboxId = `${triggerId}-listbox`;

  const containerRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [open, setOpen] = useState(false);
  const selectedIndex = options.findIndex((option) => option.value === value);
  const [highlightedIndex, setHighlightedIndex] = useState(() =>
    selectedIndex >= 0 ? selectedIndex : 0,
  );

  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open]);

  useEffect(() => {
    if (!open) return;
    setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0);
  }, [open, selectedIndex]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const activeNode = optionRefs.current[highlightedIndex];
    activeNode?.scrollIntoView({ block: "nearest" });
  }, [open, highlightedIndex]);

  const selectIndex = (index: number) => {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setOpen(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;

    if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setHighlightedIndex((prev) => (options.length ? (prev + 1) % options.length : 0));
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setHighlightedIndex((prev) =>
        options.length ? (prev - 1 + options.length) % options.length : 0,
      );
      return;
    }

    if (event.key === "Home" && open) {
      event.preventDefault();
      setHighlightedIndex(0);
      return;
    }

    if (event.key === "End" && open) {
      event.preventDefault();
      setHighlightedIndex(Math.max(0, options.length - 1));
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (options[highlightedIndex]) {
        selectIndex(highlightedIndex);
      }
    }
  };

  return (
    <div
      ref={containerRef}
      className={["space-y-1.5", className].filter(Boolean).join(" ")}
      onKeyDown={handleKeyDown}
    >
      {label ? (
        <span
          id={labelId}
          className="block type-subhead font-semibold"
          style={{ color: "var(--text-primary)" }}
        >
          {label}
        </span>
      ) : null}

      <div className="relative">
        <button
          id={triggerId}
          type="button"
          role="combobox"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-labelledby={label ? labelId : undefined}
          onClick={() => setOpen((prev) => !prev)}
          className="apple-pressable flex h-11 w-full items-center justify-between gap-2 rounded-xl px-3.5 text-left type-subhead font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tint-primary)]"
          style={{
            backgroundColor: "var(--fill)",
            color: "var(--text-primary)",
            border: "0.5px solid color-mix(in srgb, var(--separator) 55%, transparent)",
          }}
        >
          <span className="truncate">{selectedOption?.label ?? placeholder ?? value}</span>
          <ChevronDown
            aria-hidden="true"
            className={`h-4 w-4 shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
            style={{ color: "var(--text-secondary)" }}
          />
        </button>

        {open && !disabled ? (
          <ul
            id={listboxId}
            role="listbox"
            aria-labelledby={label ? labelId : undefined}
            className={[
              "absolute inset-x-0 z-30 max-h-60 overflow-y-auto rounded-2xl p-1.5",
              placement === "top" ? "bottom-full mb-1.5" : "top-full mt-1.5",
            ].join(" ")}
            style={{
              backgroundColor: "var(--bg-surface)",
              border: "0.5px solid var(--separator)",
              boxShadow: "0 14px 36px rgba(0, 0, 0, 0.28), 0 2px 8px rgba(0, 0, 0, 0.14)",
            }}
          >
            {options.map((option, index) => {
              const isSelected = option.value === value;
              const isHighlighted = index === highlightedIndex;
              return (
                <li
                  key={option.value}
                  role="option"
                  aria-selected={isSelected}
                  className="list-none"
                >
                  <button
                    ref={(el) => {
                      optionRefs.current[index] = el;
                    }}
                    type="button"
                    tabIndex={-1}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onClick={() => selectIndex(index)}
                    className={[
                      "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left type-subhead transition-colors cursor-pointer",
                      isSelected ? "font-semibold" : "font-normal",
                    ].join(" ")}
                    style={{
                      backgroundColor: isSelected
                        ? "color-mix(in srgb, var(--tint-primary) 14%, transparent)"
                        : isHighlighted
                          ? "var(--fill)"
                          : "transparent",
                      color: isSelected ? "var(--tint-primary)" : "var(--text-primary)",
                    }}
                  >
                    <span className="min-w-0 truncate">{option.label}</span>
                    {isSelected ? (
                      <Check
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0"
                        style={{ color: "var(--tint-primary)" }}
                      />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
