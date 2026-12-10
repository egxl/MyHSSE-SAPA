import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Sparkles, VideoOff } from "lucide-react";
import { AppleButton } from "../ui/primitives";

const MAX_DIMENSION_PX = 480;
const MAX_PHOTO_BYTES = 51_200; // 50 KB

export interface CameraCaptureMeta {
  simulated: boolean;
}

export interface CameraCaptureProps {
  label: string;
  hint?: string;
  facingMode?: "user" | "environment";
  guide?: "selfie" | "boots" | "none";
  value: string | null;
  onCapture: (dataUrl: string, meta?: CameraCaptureMeta) => void;
  onClear?: () => void;
  simulationLabel?: string;
  disabled?: boolean;
}

function measureDataUrlBytes(dataUrl: string): number {
  return dataUrl.length;
}

function formatKb(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function compressCanvasToJpeg(canvas: HTMLCanvasElement): string {
  let quality = 0.82;
  let dataUrl = canvas.toDataURL("image/jpeg", quality);

  while (measureDataUrlBytes(dataUrl) > MAX_PHOTO_BYTES && quality > 0.25) {
    quality = Math.max(0.2, quality - 0.12);
    dataUrl = canvas.toDataURL("image/jpeg", quality);
  }

  if (measureDataUrlBytes(dataUrl) > MAX_PHOTO_BYTES) {
    const scaled = document.createElement("canvas");
    scaled.width = Math.max(160, Math.round(canvas.width * 0.7));
    scaled.height = Math.max(120, Math.round(canvas.height * 0.7));
    const ctx = scaled.getContext("2d");
    if (ctx) {
      ctx.drawImage(canvas, 0, 0, scaled.width, scaled.height);
      dataUrl = scaled.toDataURL("image/jpeg", 0.65);
    }
  }

  return dataUrl;
}

type SimulatedScene = "selfie" | "boots" | "none";

const SIM_W = 320;
const SIM_H = 240;
const CONTAINER_COLORS = ["#C0392B", "#1F6FB2", "#2E8B57", "#D68910", "#7D3C98", "#566573"];

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Morning sky over a row of stacked containers and a quay crane: the terminal backdrop. */
function drawTerminalBackdrop(ctx: CanvasRenderingContext2D, horizon: number) {
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, "#7FB3D5");
  sky.addColorStop(1, "#D6EAF8");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, SIM_W, horizon);

  // Quay crane silhouette.
  ctx.strokeStyle = "#34495E";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(250, horizon);
  ctx.lineTo(250, 40);
  ctx.moveTo(290, horizon);
  ctx.lineTo(290, 40);
  ctx.moveTo(200, 44);
  ctx.lineTo(318, 44);
  ctx.stroke();

  // Container stacks.
  let colorIndex = 0;
  for (let x = -10; x < SIM_W; x += 44) {
    const rows = 2 + ((x / 44) % 3 === 0 ? 1 : 0);
    for (let row = 0; row < rows; row += 1) {
      ctx.fillStyle = CONTAINER_COLORS[colorIndex++ % CONTAINER_COLORS.length];
      ctx.fillRect(x, horizon - (row + 1) * 18, 42, 17);
      ctx.fillStyle = "rgba(0,0,0,0.18)";
      for (let rib = 4; rib < 42; rib += 6) ctx.fillRect(x + rib, horizon - (row + 1) * 18 + 2, 1, 13);
    }
  }

  ctx.fillStyle = "#7B7D7D";
  ctx.fillRect(0, horizon, SIM_W, SIM_H - horizon);
}

function drawWorkerSelfie(ctx: CanvasRenderingContext2D) {
  drawTerminalBackdrop(ctx, 150);
  const cx = SIM_W / 2;
  // Lift the figure so the vest clears the caption strip.
  ctx.save();
  ctx.translate(0, -34);

  // Vest over shirt.
  ctx.fillStyle = "#1B2631";
  roundedRect(ctx, cx - 78, 168, 156, 90, 36);
  ctx.fill();
  ctx.fillStyle = "#F39C12";
  roundedRect(ctx, cx - 74, 172, 60, 80, 24);
  ctx.fill();
  roundedRect(ctx, cx + 14, 172, 60, 80, 24);
  ctx.fill();
  ctx.fillStyle = "#ECF0F1";
  ctx.fillRect(cx - 74, 204, 60, 7);
  ctx.fillRect(cx + 14, 204, 60, 7);
  ctx.fillRect(cx - 74, 222, 60, 7);
  ctx.fillRect(cx + 14, 222, 60, 7);

  // Neck and face.
  ctx.fillStyle = "#C68E5E";
  ctx.fillRect(cx - 14, 150, 28, 26);
  ctx.beginPath();
  ctx.ellipse(cx, 120, 38, 44, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#2C3E50";
  ctx.beginPath();
  ctx.arc(cx - 13, 120, 3.5, 0, Math.PI * 2);
  ctx.arc(cx + 13, 120, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#8E5B3A";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, 136, 10, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();

  // Hard hat with brim.
  ctx.fillStyle = "#F7DC6F";
  ctx.beginPath();
  ctx.ellipse(cx, 96, 44, 36, 0, Math.PI, 0);
  ctx.fill();
  roundedRect(ctx, cx - 54, 90, 108, 12, 6);
  ctx.fill();
  ctx.fillStyle = "#D4AC0D";
  ctx.fillRect(cx - 4, 62, 8, 30);
  ctx.restore();
}

function drawSafetyBoots(ctx: CanvasRenderingContext2D) {
  const floor = ctx.createLinearGradient(0, 0, 0, SIM_H);
  floor.addColorStop(0, "#909497");
  floor.addColorStop(1, "#5D6D7E");
  ctx.fillStyle = floor;
  ctx.fillRect(0, 0, SIM_W, SIM_H);
  // Painted walkway line.
  ctx.fillStyle = "#F4D03F";
  ctx.fillRect(0, 196, SIM_W, 10);

  const drawBoot = (x: number) => {
    // Trouser leg.
    ctx.fillStyle = "#1C2833";
    ctx.fillRect(x + 8, 20, 52, 90);
    ctx.fillStyle = "#ECF0F1";
    ctx.fillRect(x + 8, 74, 52, 6);
    // Shaft and foot.
    ctx.fillStyle = "#212121";
    roundedRect(ctx, x + 4, 100, 60, 70, 10);
    ctx.fill();
    roundedRect(ctx, x + 4, 140, 104, 44, 18);
    ctx.fill();
    // Steel toe cap and sole.
    ctx.fillStyle = "#616A6B";
    roundedRect(ctx, x + 70, 146, 38, 30, 14);
    ctx.fill();
    ctx.fillStyle = "#B9770E";
    ctx.fillRect(x + 2, 180, 108, 8);
  };
  drawBoot(28);
  drawBoot(168);
}

function drawIncidentScene(ctx: CanvasRenderingContext2D) {
  drawTerminalBackdrop(ctx, 140);
  // Lane markings.
  ctx.strokeStyle = "#F4F6F7";
  ctx.lineWidth = 3;
  ctx.setLineDash([14, 10]);
  ctx.beginPath();
  ctx.moveTo(0, 200);
  ctx.lineTo(SIM_W, 180);
  ctx.stroke();
  ctx.setLineDash([]);

  // Truck crossing the lane.
  ctx.fillStyle = "#2471A3";
  roundedRect(ctx, 150, 140, 52, 38, 6);
  ctx.fill();
  ctx.fillStyle = "#AED6F1";
  ctx.fillRect(176, 146, 20, 14);
  ctx.fillStyle = "#B03A2E";
  ctx.fillRect(196, 128, 110, 50);
  ctx.fillStyle = "#17202A";
  for (const wheel of [168, 220, 286]) {
    ctx.beginPath();
    ctx.arc(wheel, 182, 9, 0, Math.PI * 2);
    ctx.fill();
  }

  // Worker walking in the lane (the hazard).
  ctx.fillStyle = "#C68E5E";
  ctx.beginPath();
  ctx.arc(82, 150, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#F39C12";
  roundedRect(ctx, 71, 160, 22, 30, 5);
  ctx.fill();
  ctx.fillStyle = "#1C2833";
  ctx.fillRect(73, 190, 7, 22);
  ctx.fillRect(84, 190, 7, 22);

  // Warning triangle.
  ctx.fillStyle = "#F1C40F";
  ctx.beginPath();
  ctx.moveTo(40, 30);
  ctx.lineTo(66, 76);
  ctx.lineTo(14, 76);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#17202A";
  ctx.font = "bold 28px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("!", 40, 72);
  ctx.textAlign = "start";
}

/**
 * Demo stand-in when no camera is available: an illustrated scene (worker selfie with PPE,
 * safety boots, or a terminal hazard) with a "SIMULASI" tag, so screens look like real photos.
 */
function buildSimulatedJpeg(title: string, scene: SimulatedScene): string {
  const canvas = document.createElement("canvas");
  canvas.width = SIM_W;
  canvas.height = SIM_H;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    if (scene === "selfie") drawWorkerSelfie(ctx);
    else if (scene === "boots") drawSafetyBoots(ctx);
    else drawIncidentScene(ctx);

    // Caption strip: what this photo is, when, and that it is simulated.
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(0, SIM_H - 26, SIM_W, 26);
    // Local wall-clock time, as a phone camera would stamp it.
    const stamp = new Date().toLocaleString("sv-SE").slice(0, 16);
    ctx.font = "10px system-ui, sans-serif";
    const stampWidth = ctx.measureText(stamp).width;
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.textAlign = "right";
    ctx.fillText(stamp, SIM_W - 10, SIM_H - 9);
    ctx.textAlign = "start";

    // Title fills the rest of the strip, ellipsized so it never runs into the time.
    ctx.font = "bold 11px system-ui, sans-serif";
    const maxTitleWidth = SIM_W - 30 - stampWidth;
    let caption = title;
    while (caption.length > 1 && ctx.measureText(caption).width > maxTitleWidth) caption = caption.slice(0, -1);
    if (caption !== title) caption = `${caption.slice(0, -1).trimEnd()}…`;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(caption, 10, SIM_H - 9);

    ctx.fillStyle = "rgba(0,0,0,0.55)";
    roundedRect(ctx, 8, 8, 74, 20, 10);
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 10px system-ui, sans-serif";
    ctx.fillText("SIMULASI", 20, 22);
  }

  return canvas.toDataURL("image/jpeg", 0.72);
}

function FramingGuideOverlay({ guide }: { guide: "selfie" | "boots" }) {
  const caption =
    guide === "selfie" ? "Pastikan helm & rompi terlihat" : "Arahkan ke sepatu safety";

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-between p-3">
      <div className="flex flex-1 items-center justify-center w-full">
        {guide === "selfie" ? (
          <svg
            aria-hidden="true"
            viewBox="0 0 160 120"
            className="h-28 w-36"
            fill="none"
          >
            <path
              d="M58 40 C58 23, 102 23, 102 40"
              stroke="rgba(255,255,255,0.55)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <circle
              cx="80"
              cy="46"
              r="14"
              stroke="rgba(255,255,255,0.55)"
              strokeWidth="1.5"
            />
            <path
              d="M44 108 C46 80, 62 70, 80 70 C98 70, 114 80, 116 108"
              stroke="rgba(255,255,255,0.55)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          <svg
            aria-hidden="true"
            viewBox="0 0 160 120"
            className="h-28 w-36"
            fill="none"
          >
            <path
              d="M52 24 L52 78 C52 84, 56 88, 62 88 L112 88 C118 88, 122 84, 122 78 C122 72, 116 68, 106 66 L86 60 L82 24 Z"
              stroke="rgba(255,255,255,0.55)"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <line
              x1="48"
              y1="96"
              x2="124"
              y2="96"
              stroke="rgba(255,255,255,0.45)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        )}
      </div>
      <span className="rounded-md bg-black/55 px-2.5 py-1 type-caption font-medium text-white">
        {caption}
      </span>
    </div>
  );
}

/**
 * Live camera capture with <=480px / <=50 KB JPEG compression and simulation fallback.
 */
export function CameraCapture({
  label,
  hint,
  facingMode = "user",
  guide = "none",
  value,
  onCapture,
  onClear,
  simulationLabel,
  disabled = false,
}: CameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraState, setCameraState] = useState<"idle" | "ready" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(async () => {
    if (disabled || value) {
      return;
    }
    stopStream();
    setErrorMessage(null);

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraState("error");
      setErrorMessage("Kamera tidak tersedia di perangkat atau browser ini.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode,
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setCameraState("ready");
    } catch (err) {
      setCameraState("error");
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setErrorMessage("Izin kamera ditolak. Izinkan akses kamera atau gunakan foto simulasi.");
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        setErrorMessage("Kamera tidak ditemukan. Gunakan foto simulasi untuk melanjutkan demo.");
      } else {
        setErrorMessage("Kamera tidak dapat diakses. Gunakan foto simulasi untuk melanjutkan.");
      }
    }
  }, [disabled, facingMode, stopStream, value]);

  useEffect(() => {
    if (!value && !disabled) {
      void startCamera();
    } else {
      stopStream();
    }
    return () => stopStream();
  }, [disabled, startCamera, stopStream, value]);

  const handleSnap = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      const fallback = buildSimulatedJpeg(simulationLabel ?? label, guide);
      onCapture(fallback, { simulated: true });
      stopStream();
      return;
    }

    const scale = Math.min(
      1,
      MAX_DIMENSION_PX / Math.max(video.videoWidth, video.videoHeight),
    );
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = compressCanvasToJpeg(canvas);
    onCapture(dataUrl, { simulated: false });
    stopStream();
  };

  const handleUseSimulation = () => {
    const dataUrl = buildSimulatedJpeg(simulationLabel ?? label, guide);
    onCapture(dataUrl, { simulated: true });
    stopStream();
  };

  const handleRetake = () => {
    onClear?.();
    setCameraState("idle");
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="type-subhead font-semibold" style={{ color: "var(--text-primary)" }}>
            {label}
          </p>
          {hint ? (
            <p className="type-footnote" style={{ color: "var(--text-secondary)" }}>
              {hint}
            </p>
          ) : null}
        </div>
        {value ? (
          <span className="rounded-md bg-black/50 px-2 py-0.5 type-caption font-semibold apple-tabular text-white">
            {formatKb(measureDataUrlBytes(value))}
          </span>
        ) : null}
      </div>

      {value ? (
        <div className="space-y-2.5">
          <div className="aspect-[4/3] w-full overflow-hidden rounded-xl bg-black">
            <img
              src={value}
              alt={label}
              className="h-full w-full object-contain"
            />
          </div>
          <AppleButton
            variant="secondary"
            size="sm"
            fullWidth
            disabled={disabled}
            onClick={handleRetake}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Foto ulang</span>
          </AppleButton>
        </div>
      ) : cameraState === "error" ? (
        <div
          className="flex flex-col items-center justify-center gap-3 rounded-xl px-4 py-6 text-center"
          style={{ backgroundColor: "var(--fill)" }}
        >
          <VideoOff className="h-7 w-7" style={{ color: "var(--k3-warn)" }} />
          <p className="type-footnote leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            {errorMessage}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <AppleButton
              variant="primary"
              size="sm"
              disabled={disabled}
              onClick={handleUseSimulation}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Gunakan foto simulasi</span>
            </AppleButton>
            <AppleButton
              variant="secondary"
              size="sm"
              disabled={disabled}
              onClick={() => void startCamera()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Coba kamera lagi</span>
            </AppleButton>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-black">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="h-full w-full object-cover"
            />
            {guide !== "none" ? <FramingGuideOverlay guide={guide} /> : null}
            {cameraState !== "ready" ? (
              <div className="absolute inset-0 flex items-center justify-center type-footnote text-white/75">
                Menyiapkan kamera...
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--fill)] px-4 py-2.5">
            <span className="w-20" />
            <button
              type="button"
              aria-label="Ambil Foto"
              disabled={disabled || cameraState !== "ready"}
              onClick={handleSnap}
              className="apple-pressable flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-[3px] border-white bg-black/20 p-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <span className="h-full w-full rounded-full bg-white" />
            </button>
            <div className="flex w-20 justify-end">
              <AppleButton
                variant="secondary"
                size="sm"
                disabled={disabled}
                onClick={handleUseSimulation}
                title="Gunakan foto simulasi"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Sim</span>
              </AppleButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
