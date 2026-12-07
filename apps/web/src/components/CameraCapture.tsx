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

function buildSimulatedJpeg(title: string): string {
  const canvas = document.createElement("canvas");
  canvas.width = 240;
  canvas.height = 180;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    ctx.fillStyle = "#2C2C2E";
    ctx.fillRect(0, 0, 240, 180);

    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(10, 10, 220, 160);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 14px system-ui, sans-serif";
    ctx.fillText("SAPA SIMULASI", 22, 46);

    ctx.fillStyle = "rgba(255,255,255,0.88)";
    ctx.font = "12px system-ui, sans-serif";
    ctx.fillText(title.slice(0, 28), 22, 74);

    ctx.fillStyle = "rgba(255,255,255,0.68)";
    ctx.font = "10px system-ui, sans-serif";
    ctx.fillText(new Date().toISOString().slice(0, 19).replace("T", " "), 22, 148);
  }

  return canvas.toDataURL("image/jpeg", 0.65);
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
      const fallback = buildSimulatedJpeg(simulationLabel ?? label);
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
    const dataUrl = buildSimulatedJpeg(simulationLabel ?? label);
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
