import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, RefreshCw, Sparkles, VideoOff } from "lucide-react";
import { AppleButton } from "../ui/primitives";

const MAX_DIMENSION_PX = 480;
const MAX_PHOTO_BYTES = 51_200; // 50 KB

export interface CameraCaptureProps {
  label: string;
  hint?: string;
  facingMode?: "user" | "environment";
  value: string | null;
  onCapture: (dataUrl: string) => void;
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
    const grad = ctx.createLinearGradient(0, 0, 240, 180);
    grad.addColorStop(0, "#003c75");
    grad.addColorStop(1, "#00529b");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 240, 180);

    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, 220, 160);

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 14px system-ui, sans-serif";
    ctx.fillText("SAPA SIMULASI", 22, 46);

    ctx.fillStyle = "rgba(255,255,255,0.88)";
    ctx.font = "12px system-ui, sans-serif";
    ctx.fillText(title.slice(0, 28), 22, 74);

    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.font = "10px system-ui, sans-serif";
    ctx.fillText(new Date().toISOString().slice(0, 19).replace("T", " "), 22, 148);
  }

  return canvas.toDataURL("image/jpeg", 0.65);
}

/**
 * Live camera capture with <=480px / <=50 KB JPEG compression and simulation fallback.
 */
export function CameraCapture({
  label,
  hint,
  facingMode = "user",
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
      onCapture(fallback);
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
    onCapture(dataUrl);
    stopStream();
  };

  const handleUseSimulation = () => {
    const dataUrl = buildSimulatedJpeg(simulationLabel ?? label);
    onCapture(dataUrl);
    stopStream();
  };

  const handleRetake = () => {
    onClear?.();
    setCameraState("idle");
  };

  return (
    <div
      className="rounded-2xl p-3.5"
      style={{
        backgroundColor: "var(--bg-surface-secondary)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
            {label}
          </p>
          {hint ? (
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
              {hint}
            </p>
          ) : null}
        </div>
        {value ? (
          <span
            className="rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold"
            style={{
              backgroundColor: "var(--k3-safe-soft)",
              color: "var(--k3-safe)",
            }}
          >
            {formatKb(measureDataUrlBytes(value))}
          </span>
        ) : null}
      </div>

      {value ? (
        <div className="space-y-2.5">
          <img
            src={value}
            alt={label}
            className="h-48 w-full rounded-xl object-cover"
            style={{ border: "1px solid var(--border-subtle)" }}
          />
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
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px dashed var(--border-subtle)",
          }}
        >
          <VideoOff className="h-7 w-7" style={{ color: "var(--k3-warn)" }} />
          <p className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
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
          <div
            className="relative overflow-hidden rounded-xl"
            style={{
              backgroundColor: "#0f172a",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="h-48 w-full object-cover"
            />
            {cameraState !== "ready" ? (
              <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-300">
                Menyiapkan kamera...
              </div>
            ) : null}
          </div>
          <div className="flex gap-2">
            <AppleButton
              variant="primary"
              size="sm"
              fullWidth
              disabled={disabled || cameraState !== "ready"}
              onClick={handleSnap}
            >
              <Camera className="h-4 w-4" />
              <span>Ambil Foto</span>
            </AppleButton>
            <AppleButton
              variant="secondary"
              size="sm"
              disabled={disabled}
              onClick={handleUseSimulation}
              title="Gunakan foto simulasi"
            >
              <Sparkles className="h-4 w-4" />
              <span>Simulasi</span>
            </AppleButton>
          </div>
        </div>
      )}
    </div>
  );
}
