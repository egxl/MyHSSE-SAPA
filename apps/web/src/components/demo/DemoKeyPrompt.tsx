import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { DEMO_KEY_REQUIRED_EVENT, setDemoKey } from "../../lib/api";
import { isEmbedded } from "../../lib/demoIdentity";
import { broadcastChanged } from "../../lib/demoSync";
import { AppleButton, FIELD_CLASS, GlassCard } from "../../ui/primitives";

/**
 * Modal that asks the presenter for the demo key after an API call answered 403 `DEMO_KEY_REQUIRED`.
 * The key is saved in localStorage and sent as `X-Demo-Key` by `apiFetch`.
 */
export function DemoKeyPrompt() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const queryClient = useQueryClient();

  useEffect(() => {
    // A stage pane is too small for the dialog: hand the request to the stage page instead.
    const onRequired = () => {
      if (isEmbedded() && window.parent !== window) {
        window.parent.postMessage({ type: "sapa-key-required" }, window.location.origin);
      } else {
        setOpen(true);
      }
    };
    window.addEventListener(DEMO_KEY_REQUIRED_EVENT, onRequired);
    return () => window.removeEventListener(DEMO_KEY_REQUIRED_EVENT, onRequired);
  }, []);

  if (!open) return null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setDemoKey(value);
    setValue("");
    setOpen(false);
    void queryClient.invalidateQueries();
    // The stage's iframes share this storage; nudge them to retry with the key.
    broadcastChanged();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Kunci presenter"
      className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4"
    >
      <form onSubmit={submit} className="w-full max-w-sm">
        <GlassCard className="space-y-3">
          <h2 className="type-headline text-[var(--text-primary)]">Kunci presenter diperlukan</h2>
          <p className="type-footnote text-[var(--text-secondary)]">
            Aksi demo ini hanya untuk presenter. Masukkan kunci sekali; tersimpan di perangkat ini.
          </p>
          <input
            autoFocus
            type="password"
            className={FIELD_CLASS}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="DEMO_PRESENTER_KEY"
            aria-label="Kunci presenter"
          />
          <div className="flex justify-end gap-2">
            <AppleButton variant="ghost" onClick={() => setOpen(false)}>
              Batal
            </AppleButton>
            <AppleButton type="submit" disabled={!value.trim()}>
              Simpan
            </AppleButton>
          </div>
        </GlassCard>
      </form>
    </div>
  );
}
