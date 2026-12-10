import { useState } from "react";
import { Check, Clapperboard, Link2 } from "lucide-react";
import { applyScenarioRequest } from "../../demo/runner";
import { scenarioLink } from "../../demo/scenarioLink";
import { SCENARIO_NAMES, SCENARIOS, type ScenarioName } from "../../demo/scenarios";
import { AppleButton } from "../../ui/primitives";

export interface ScenarioMenuProps {
  /** Called after the server applied the scenario. */
  onApplied: (name: ScenarioName) => void;
}

/** Top-bar scenario picker with "apply" and "copy link" (for bookmarks). */
export function ScenarioMenu({ onApplied }: ScenarioMenuProps) {
  const [name, setName] = useState<ScenarioName>("on-shift");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const apply = async () => {
    setBusy(true);
    try {
      await applyScenarioRequest(name);
      onApplied(name);
    } catch {
      // DEMO_KEY_REQUIRED opens the key prompt by itself; other failures leave the stage as it is.
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(scenarioLink(window.location.origin, name));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Salin tautan skenario", scenarioLink(window.location.origin, name));
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      <label className="flex items-center gap-1.5 type-footnote text-[var(--text-secondary)]">
        <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" />
        Skenario
        <select
          aria-label="Pilih skenario"
          title={SCENARIOS[name].description}
          value={name}
          onChange={(event) => setName(event.target.value as ScenarioName)}
          className="h-9 rounded-[9px] bg-[var(--fill)] px-2 type-footnote text-[var(--text-primary)] outline-none focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]"
        >
          {SCENARIO_NAMES.map((option) => (
            <option key={option} value={option}>
              {SCENARIOS[option].label}
            </option>
          ))}
        </select>
      </label>
      <AppleButton size="sm" variant="secondary" loading={busy} onClick={() => void apply()}>
        Terapkan
      </AppleButton>
      <AppleButton size="sm" variant="ghost" aria-label="Salin tautan skenario" title="Salin tautan skenario" onClick={() => void copy()}>
        {copied ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
      </AppleButton>
    </div>
  );
}
