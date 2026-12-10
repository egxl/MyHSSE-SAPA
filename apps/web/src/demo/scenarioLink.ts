import { isScenarioName, type ScenarioName } from "./scenarios";

/** `?scenario=<name>` from a query string, or null when absent or unknown. */
export function parseScenarioParam(search: string): ScenarioName | null {
  const value = new URLSearchParams(search).get("scenario");
  return isScenarioName(value) ? value : null;
}

/** The same query string without `scenario` (keeps `autoplay` etc.). Empty string when nothing is left. */
export function stripScenarioParam(search: string): string {
  const params = new URLSearchParams(search);
  params.delete("scenario");
  const rest = params.toString();
  return rest ? `?${rest}` : "";
}

export function scenarioLink(origin: string, name: ScenarioName): string {
  return `${origin}/demo?scenario=${name}`;
}

export const SCENARIO_APPLIED_EVENT = "sapa:scenario-applied";

let pending: ScenarioName | null = null;

/** Remember a scenario applied before the stage mounted (the stage chunk is lazy). */
export function setPendingScenario(name: ScenarioName | null): void {
  pending = name;
}

export function consumePendingScenario(): ScenarioName | null {
  const value = pending;
  pending = null;
  return value;
}
