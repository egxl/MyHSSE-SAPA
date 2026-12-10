const GUEST_FLAG_KEY = "sapa-guest-session";

/** Remembers that this browser joined through the QR page, so a reset can send it back to /join. */
export function markGuestSession(): void {
  try {
    window.localStorage.setItem(GUEST_FLAG_KEY, "1");
  } catch {
    // Storage blocked: the guest simply lands on the login page after a reset.
  }
}

export function isGuestSession(): boolean {
  try {
    return window.localStorage.getItem(GUEST_FLAG_KEY) === "1";
  } catch {
    return false;
  }
}

export function clearGuestSession(): void {
  try {
    window.localStorage.removeItem(GUEST_FLAG_KEY);
  } catch {
    // ignore
  }
}

export const MAX_NICKNAME_LENGTH = 24;

/** Same rule as the API: trim, drop control characters and angle brackets, collapse spaces, cap length. */
export function cleanNickname(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NICKNAME_LENGTH)
    .trim();
}

export function joinErrorMessage(code: string): string {
  switch (code) {
    case "DEMO_FULL":
      return "Demo sedang penuh. Coba lagi sebentar lagi.";
    case "DEMO_SIM_DISABLED":
      return "Demo belum dibuka oleh presenter.";
    case "INVALID_INPUT":
      return "Isi nama panggilan Anda.";
    default:
      return "Gagal bergabung. Periksa koneksi Anda lalu coba lagi.";
  }
}
