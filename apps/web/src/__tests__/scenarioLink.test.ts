import { describe, expect, it } from "vitest";
import { consumePendingScenario, parseScenarioParam, scenarioLink, setPendingScenario, stripScenarioParam } from "../demo/scenarioLink";
import { SCENARIOS, SCENARIO_NAMES } from "../demo/scenarios";

describe("scenario links", () => {
  it("parses known scenarios only", () => {
    expect(parseScenarioParam("?scenario=stop-work")).toBe("stop-work");
    expect(parseScenarioParam("?scenario=gate-review&autoplay=1")).toBe("gate-review");
    expect(parseScenarioParam("?scenario=nope")).toBeNull();
    expect(parseScenarioParam("")).toBeNull();
  });

  it("strips only the scenario param", () => {
    expect(stripScenarioParam("?scenario=stop-work")).toBe("");
    expect(stripScenarioParam("?autoplay=1&scenario=stop-work")).toBe("?autoplay=1");
  });

  it("builds a shareable link and has info for every scenario", () => {
    expect(scenarioLink("https://sapa.example", "appeal")).toBe("https://sapa.example/demo?scenario=appeal");
    for (const name of SCENARIO_NAMES) expect(SCENARIOS[name].name).toBe(name);
  });

  it("hands a pending scenario to the stage once", () => {
    setPendingScenario("on-shift");
    expect(consumePendingScenario()).toBe("on-shift");
    expect(consumePendingScenario()).toBeNull();
  });
});
