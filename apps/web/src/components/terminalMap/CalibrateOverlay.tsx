import { useState } from "react";
import { formatAnchor, getActiveAnchor, setActiveAnchor, type TerminalAnchor } from "./geo";

const FIELDS: Array<{ key: keyof TerminalAnchor; label: string; min: number; max: number; step: number }> = [
  { key: "lng", label: "Bujur", min: 106.87, max: 106.91, step: 0.00005 },
  { key: "lat", label: "Lintang", min: -6.12, max: -6.09, step: 0.00005 },
  { key: "bearingDeg", label: "Arah (°)", min: -180, max: 180, step: 0.5 },
  { key: "metersPerUnit", label: "m / unit", min: 10, max: 120, step: 0.5 },
];

interface CalibrateOverlayProps {
  onChange: () => void;
  satellite: boolean;
  onSatelliteChange: (enabled: boolean) => void;
}

/** Dev-only (?calibrate=1): sliders to line the zone polygons up with the quay, plus copy config. */
export function CalibrateOverlay({ onChange, satellite, onSatelliteChange }: CalibrateOverlayProps) {
  const [anchor, setAnchor] = useState(getActiveAnchor);
  const update = (key: keyof TerminalAnchor, value: number) => {
    const next = { ...anchor, [key]: value };
    setActiveAnchor(next);
    setAnchor(next);
    onChange();
  };
  const config = `VITE_TERMINAL_ANCHOR=${formatAnchor(anchor)}`;
  return (
    <div className="absolute right-2 top-2 z-10 w-60 space-y-1 rounded-xl bg-black/75 p-3 text-[11px] text-white">
      <p className="font-semibold">Kalibrasi jangkar (dev)</p>
      {FIELDS.map((field) => (
        <label key={field.key} className="block">
          {field.label}: {anchor[field.key]}
          <input
            type="range"
            className="w-full"
            min={field.min}
            max={field.max}
            step={field.step}
            value={anchor[field.key]}
            onChange={(event) => update(field.key, Number(event.target.value))}
          />
        </label>
      ))}
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={satellite} onChange={(event) => onSatelliteChange(event.target.checked)} />
        Citra satelit
      </label>
      <button
        type="button"
        className="mt-1 w-full rounded-md bg-white/20 px-2 py-1 font-semibold"
        onClick={() => void navigator.clipboard?.writeText(config)}
      >
        Salin config
      </button>
      <code className="block break-all opacity-80">{config}</code>
    </div>
  );
}
