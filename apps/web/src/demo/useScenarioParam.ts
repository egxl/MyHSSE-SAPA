import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { DEMO_RESET_EVENT, useDemoSwitch } from "../lib/api";
import { isEmbedded } from "../lib/demoIdentity";
import { applyScenarioRequest } from "./runner";
import { parseScenarioParam, SCENARIO_APPLIED_EVENT, setPendingScenario, stripScenarioParam } from "./scenarioLink";
import { SCENARIOS } from "./scenarios";

/**
 * Mounted at the app root. `?scenario=<name>` applies the scenario on the server, drops the
 * parameter from the URL and, off the stage, signs in as the scenario's worker and opens its page.
 * On `/demo` the stage picks the result up through `SCENARIO_APPLIED_EVENT`.
 */
export function useScenarioParam(): void {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const demoSwitch = useDemoSwitch();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    const name = parseScenarioParam(search);
    if (!name || isEmbedded()) return;
    // StrictMode runs effects twice; handle each distinct link once.
    const token = `${pathname}${search}`;
    if (handled.current === token) return;
    handled.current = token;

    const info = SCENARIOS[name];
    const onStage = pathname === "/demo";
    const rest = stripScenarioParam(search);
    void (async () => {
      try {
        await applyScenarioRequest(name);
        window.dispatchEvent(new Event(DEMO_RESET_EVENT));
        void queryClient.invalidateQueries();
        if (onStage) {
          setPendingScenario(name);
          window.dispatchEvent(new CustomEvent(SCENARIO_APPLIED_EVENT, { detail: name }));
          navigate({ pathname, search: rest }, { replace: true });
        } else {
          await demoSwitch.mutateAsync({ myhsseId: info.worker });
          navigate(info.workerPath, { replace: true });
        }
      } catch {
        // A failed scenario (for example 403 without the presenter key) leaves the page as it is;
        // the key prompt opens by itself for DEMO_KEY_REQUIRED.
        navigate({ pathname, search: rest }, { replace: true });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, search]);
}
