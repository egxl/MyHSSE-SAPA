import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Maximize2, Smartphone, X } from "lucide-react";
import { encode } from "uqr";
import { AppleButton, GlassCard } from "../ui/primitives";

export const DEFAULT_PAGES_APP_URL = "https://myhsse-sapa.pages.dev";

/**
 * Resolves the public demo URL encoded into the login QR code.
 */
export function resolvePublicAppUrl(override?: string): string {
  const candidate = (override ?? import.meta.env.VITE_PUBLIC_APP_URL ?? "").trim();
  return candidate.length > 0 ? candidate : DEFAULT_PAGES_APP_URL;
}

/**
 * Encodes text into a compact SVG path and square viewBox size using `uqr`.
 */
export function buildQrSvgData(value: string): { size: number; path: string } {
  const qr = encode(value, { ecc: "M", border: 2 });
  const commands: string[] = [];

  for (let y = 0; y < qr.size; y += 1) {
    const row = qr.data[y];
    let x = 0;
    while (x < qr.size) {
      if (!row[x]) {
        x += 1;
        continue;
      }
      let run = 1;
      while (x + run < qr.size && row[x + run]) {
        run += 1;
      }
      commands.push(`M${x} ${y}h${run}v1h-${run}z`);
      x += run;
    }
  }

  return {
    size: qr.size,
    path: commands.join(""),
  };
}

function formatDisplayHost(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

interface QrMatrixSvgProps {
  value: string;
  pixelSize: number;
  label: string;
}

function QrMatrixSvg({ value, pixelSize, label }: QrMatrixSvgProps) {
  const { size, path } = useMemo(() => buildQrSvgData(value), [value]);

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={pixelSize}
      height={pixelSize}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      className="block"
    >
      <rect width={size} height={size} fill="#FFFFFF" />
      <path d={path} fill="#000000" />
    </svg>
  );
}

export interface QrShareCardProps {
  url?: string;
  className?: string;
}

/**
 * Scannable QR card on the login screen for live screenshare testing on mobile devices.
 */
export function QrShareCard({ url, className = "" }: QrShareCardProps) {
  const targetUrl = resolvePublicAppUrl(url);
  const displayHost = formatDisplayHost(targetUrl);
  const [modalOpen, setModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(targetUrl);
        setCopied(true);
      }
    } catch {
      // Clipboard API may be unavailable in restricted contexts; link remains selectable.
    }
  };

  return (
    <>
      <GlassCard padding="md" className={className}>
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            aria-label={`Perbesar kode QR untuk ${displayHost}`}
            className="apple-pressable shrink-0 rounded-xl bg-white p-1.5 border border-black/10 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tint-primary)]"
          >
            <QrMatrixSvg
              value={targetUrl}
              pixelSize={84}
              label={`Kode QR menuju ${targetUrl}`}
            />
          </button>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center gap-1.5">
              <Smartphone
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: "var(--tint-primary)" }}
              />
              <span className="type-footnote font-semibold" style={{ color: "var(--tint-primary)" }}>
                Coba di HP (Screenshare)
              </span>
            </div>

            <p className="type-footnote leading-snug" style={{ color: "var(--text-secondary)" }}>
              Scan QR untuk buka demo langsung di perangkat Anda:
            </p>

            <a
              href={targetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block truncate type-footnote font-semibold underline underline-offset-2"
              style={{ color: "var(--text-primary)" }}
            >
              {displayHost}
            </a>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <AppleButton
                variant="secondary"
                size="sm"
                onClick={() => setModalOpen(true)}
                className="!h-8 !px-2.5 !text-[0.8125rem]"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Perbesar</span>
              </AppleButton>
              <AppleButton
                variant="secondary"
                size="sm"
                onClick={handleCopy}
                className="!h-8 !px-2.5 !text-[0.8125rem]"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? "Tersalin" : "Salin"}</span>
              </AppleButton>
            </div>
          </div>
        </div>
      </GlassCard>

      <Dialog.Root open={modalOpen} onOpenChange={setModalOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
          <Dialog.Content
            className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,24rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl p-6 shadow-2xl outline-none"
            style={{
              backgroundColor: "var(--bg-surface)",
              color: "var(--text-primary)",
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <Dialog.Title className="type-title-3">Scan untuk Uji Coba SAPA</Dialog.Title>
                <Dialog.Description
                  className="mt-1 type-footnote"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Arahkan kamera HP ke kode QR ini untuk membuka versi demo Pelindo.
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Tutup dialog QR"
                  className="apple-pressable inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full cursor-pointer"
                  style={{ backgroundColor: "var(--fill)", color: "var(--text-secondary)" }}
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>

            <div className="mt-5 flex flex-col items-center">
              <div className="rounded-2xl bg-white p-4 border border-black/10 shadow-sm">
                <QrMatrixSvg
                  value={targetUrl}
                  pixelSize={232}
                  label={`Kode QR besar menuju ${targetUrl}`}
                />
              </div>
              <a
                href={targetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 text-center type-subhead font-semibold underline underline-offset-2 break-all"
                style={{ color: "var(--tint-primary)" }}
              >
                {targetUrl}
              </a>
            </div>

            <div className="mt-5 flex gap-2">
              <AppleButton variant="secondary" size="md" fullWidth onClick={handleCopy}>
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                <span>{copied ? "Tautan Tersalin" : "Salin Tautan"}</span>
              </AppleButton>
              <Dialog.Close asChild>
                <AppleButton variant="primary" size="md" fullWidth>
                  Tutup
                </AppleButton>
              </Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
