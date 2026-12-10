import { useEffect, useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import { AppleButton } from "../ui/primitives";

const ARM_TIMEOUT_MS = 4000;

export interface ConfirmResetButtonProps {
  loading?: boolean;
  disabled?: boolean;
  /** Shows the "Direset" confirmation state after a successful reset. */
  done?: boolean;
  onConfirm: () => void;
}

/**
 * Two-step "Reset Demo" button: the first click arms it ("Yakin reset?"), a second click within
 * 4 seconds runs the reset. Stops a stray click from wiping the demo data mid-presentation.
 */
export function ConfirmResetButton({ loading = false, disabled = false, done = false, onConfirm }: ConfirmResetButtonProps) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), ARM_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [armed]);

  return (
    <AppleButton
      variant={armed ? "danger" : "secondary"}
      size="sm"
      loading={loading}
      disabled={disabled}
      aria-live="polite"
      title={armed ? "Klik lagi untuk menghapus semua data demo" : "Kembalikan data demo ke awal"}
      onClick={() => {
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        onConfirm();
      }}
    >
      {done ? (
        <>
          <Check className="h-3.5 w-3.5" style={{ color: "var(--k3-safe)" }} />
          <span>Direset</span>
        </>
      ) : (
        <>
          <RotateCcw className="h-3.5 w-3.5" />
          <span>{armed ? "Yakin reset?" : "Reset Demo"}</span>
        </>
      )}
    </AppleButton>
  );
}
