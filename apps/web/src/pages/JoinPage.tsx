import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { APP_NAME } from "@sapa/shared";
import { ApiError, apiFetch, CURRENT_USER_QUERY_KEY, type PublicUser } from "../lib/api";
import { cleanNickname, joinErrorMessage, markGuestSession, MAX_NICKNAME_LENGTH } from "../lib/guest";
import { AppleButton, FIELD_CLASS, GlassCard } from "../ui/primitives";

/**
 * Public audience page behind the stage QR code: pick a nickname, become an active guest worker
 * and land in the worker app, already on shift and visible on the dashboard map.
 */
export function JoinPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const [nickname, setNickname] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wasReset = params.get("reset") === "1";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const clean = cleanNickname(nickname);
    if (!clean) {
      setError(joinErrorMessage("INVALID_INPUT"));
      return;
    }
    setPending(true);
    setError(null);
    try {
      const { user } = await apiFetch<{ user: PublicUser }>("/api/demo/join", {
        method: "POST",
        body: JSON.stringify({ nickname: clean }),
      });
      markGuestSession();
      queryClient.setQueryData(CURRENT_USER_QUERY_KEY, user);
      void queryClient.invalidateQueries();
      navigate("/worker", { replace: true });
    } catch (caught) {
      setError(joinErrorMessage(caught instanceof ApiError ? caught.code : ""));
    } finally {
      setPending(false);
    }
  };

  return (
    <main
      className="canvas-glow grid min-h-dvh place-items-center px-4 py-10"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)" }}
    >
      <form onSubmit={(event) => void submit(event)} className="w-full max-w-sm space-y-4">
        <div className="text-center">
          <h1 className="type-title2">{APP_NAME}</h1>
          <p className="mt-1 type-subhead text-[var(--text-secondary)]">
            Gabung demo sebagai pekerja. Anda langsung aktif di shift dan muncul di peta dashboard.
          </p>
        </div>
        <GlassCard className="space-y-3">
          {wasReset ? (
            <p role="status" className="type-footnote font-semibold text-[var(--k3-warn)]">
              Demo direset. Silakan gabung lagi.
            </p>
          ) : null}
          <label className="block space-y-1.5">
            <span className="type-footnote font-semibold text-[var(--text-secondary)]">Nama panggilan</span>
            <input
              autoFocus
              autoComplete="nickname"
              enterKeyHint="go"
              maxLength={MAX_NICKNAME_LENGTH}
              className={FIELD_CLASS}
              value={nickname}
              onChange={(event) => setNickname(event.target.value)}
              placeholder="Contoh: Sari"
            />
          </label>
          {error ? (
            <p role="alert" className="type-footnote text-[var(--k3-danger)]">
              {error}
            </p>
          ) : null}
          <AppleButton type="submit" fullWidth loading={pending} disabled={!cleanNickname(nickname)}>
            Gabung
          </AppleButton>
        </GlassCard>
      </form>
    </main>
  );
}
