import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import { CURRENT_USER_QUERY_KEY } from "../../lib/api";
import { clearGuestSession, isGuestSession } from "../../lib/guest";

/**
 * After a demo reset the guest's user no longer exists, so `/api/auth/me` answers 401. A browser
 * that joined through `/join` is sent back there with a "demo direset" message.
 */
export function GuestSessionGuard() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    return queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== "updated" || event.query.queryKey[0] !== CURRENT_USER_QUERY_KEY[0]) return;
      if (event.query.queryKey[1] !== CURRENT_USER_QUERY_KEY[1]) return;
      if (event.query.state.status !== "success" || event.query.state.data !== null) return;
      if (!isGuestSession() || pathname === "/join") return;
      clearGuestSession();
      navigate("/join?reset=1", { replace: true });
    });
  }, [queryClient, navigate, pathname]);

  return null;
}
