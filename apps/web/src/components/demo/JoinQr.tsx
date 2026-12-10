import QRCode from "react-qr-code";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { apiFetch } from "../../lib/api";

export function joinUrl(origin: string): string {
  return `${origin}/join`;
}

function isLocalOrigin(origin: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(origin);
}

/** Stage overlay: QR to the audience join page and a live guest count. */
export function JoinQr({ onClose }: { onClose: () => void }) {
  const url = joinUrl(window.location.origin);
  const count = useQuery({
    queryKey: ["demo", "guests-count"],
    queryFn: () => apiFetch<{ count: number; max: number }>("/api/demo/guests/count"),
    refetchInterval: 2500,
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Gabung demo"
      className="absolute inset-0 z-40 grid place-items-center bg-black/60 p-6"
      onClick={onClose}
    >
      <div
        className="relative w-[min(26rem,92vw)] rounded-3xl bg-[var(--bg-surface)] p-6 text-center"
        style={{ boxShadow: "0 24px 80px rgba(0,0,0,.5)", color: "var(--text-primary)" }}
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          aria-label="Tutup"
          onClick={onClose}
          className="apple-pressable absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full cursor-pointer"
          style={{ backgroundColor: "var(--fill)" }}
        >
          <X className="h-4 w-4" />
        </button>
        <h2 className="type-title2">Gabung demo</h2>
        <p className="mt-1 type-subhead text-[var(--text-secondary)]">Pindai dengan kamera HP</p>
        <div className="mx-auto mt-4 w-fit rounded-2xl bg-white p-4">
          <QRCode value={url} size={240} aria-label={`Kode QR ke ${url}`} />
        </div>
        <p className="mt-3 break-all type-footnote text-[var(--text-secondary)]">{url}</p>
        {isLocalOrigin(window.location.origin) ? (
          <p role="note" className="mt-2 type-caption text-[var(--k3-warn)]">
            Alamat ini lokal: HP penonton tidak bisa membukanya. Buka stage lewat alamat jaringan atau domain publik.
          </p>
        ) : null}
        <p role="status" className="mt-4 type-headline apple-tabular">
          {count.data ? `${count.data.count} tamu bergabung` : "…"}
        </p>
      </div>
    </div>
  );
}
