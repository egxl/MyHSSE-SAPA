import { describe, expect, it } from "vitest";
import {
  chapterNames,
  chapterStartIndex,
  DEMO_STEPS,
  initialScriptState,
  scenarioChangeNeeded,
  scriptReducer,
  type ScriptEvent,
  type ScriptState,
} from "../demo/script";

const LAST = DEMO_STEPS.length - 1;
const run = (state: ScriptState, ...events: ScriptEvent[]) => events.reduce((s, e) => scriptReducer(s, e), state);

describe("scriptReducer", () => {
  it("first next runs the opening step instead of skipping it", () => {
    const state = run(initialScriptState(), { type: "next" });
    expect(state.index).toBe(0);
    expect(state.runId).toBe(1);
    expect(run(state, { type: "next" }).index).toBe(1);
  });

  it("next and prev walk the steps and clamp at the ends", () => {
    let state = run(initialScriptState(), { type: "next" }, { type: "next" }, { type: "next" });
    expect(state.index).toBe(2);
    state = run(state, { type: "prev" });
    expect(state.index).toBe(1);
    const atStart = run(initialScriptState({ runId: 1 }), { type: "prev" });
    expect(atStart.index).toBe(0);
    expect(atStart.runId).toBe(1);
    const atEnd = initialScriptState({ index: LAST, runId: 3 });
    expect(run(atEnd, { type: "next" })).toEqual(atEnd);
  });

  it("jumps to a step or to the first step of a chapter", () => {
    expect(run(initialScriptState({ runId: 1 }), { type: "goto", index: 4 }).index).toBe(4);
    expect(run(initialScriptState({ runId: 1 }), { type: "goto", index: 99 }).index).toBe(0);
    const chapters = chapterNames();
    expect(chapters.length).toBeGreaterThan(1);
    expect(chapterStartIndex(1)).toBe(0);
    const second = chapterStartIndex(2);
    expect(DEMO_STEPS[second]!.chapter).toBe(chapters[1]);
    expect(run(initialScriptState({ runId: 1 }), { type: "chapter", chapter: 2 }).index).toBe(second);
    expect(run(initialScriptState({ runId: 1, index: 3 }), { type: "chapter", chapter: 99 }).index).toBe(3);
  });

  it("autoplay loops back to step 0 with the scenario forgotten, and counts laps", () => {
    const end = initialScriptState({ index: LAST, runId: 5, autoplay: true, scenario: "on-shift" });
    const looped = run(end, { type: "tick" });
    expect(looped.index).toBe(0);
    expect(looped.loops).toBe(1);
    expect(looped.scenario).toBeNull();
    expect(looped.runId).toBe(6);
  });

  it("detects when a step needs another scenario", () => {
    const step = DEMO_STEPS[0]!;
    expect(step.scenario).toBe("induction");
    expect(scenarioChangeNeeded(initialScriptState(), step)).toBe("induction");
    expect(scenarioChangeNeeded(initialScriptState({ scenario: "induction" }), step)).toBeNull();
    expect(scenarioChangeNeeded(initialScriptState(), DEMO_STEPS[1]!)).toBeNull();
  });

  it("resetScenario forgets the applied scenario and re-runs the step", () => {
    const state = run(initialScriptState({ index: 2, runId: 4, scenario: "on-shift" }), { type: "resetScenario" });
    expect(state).toMatchObject({ index: 2, scenario: null, runId: 5 });
    expect(run(state, { type: "scenarioApplied", scenario: "fresh" }).scenario).toBe("fresh");
  });

  it("user input pauses autoplay, and kiosk mode resumes it after idle", () => {
    const kiosk = run(initialScriptState(), { type: "setAutoplay", on: true, kiosk: true });
    expect(kiosk).toMatchObject({ autoplay: true, kiosk: true });
    const paused = run(kiosk, { type: "userInput" });
    expect(paused).toMatchObject({ autoplay: false, resumable: true });
    expect(run(paused, { type: "idleResume" })).toMatchObject({ autoplay: true, resumable: false });

    const manual = run(initialScriptState(), { type: "toggleAutoplay" }, { type: "userInput" });
    expect(manual).toMatchObject({ autoplay: false, resumable: false });
    expect(run(manual, { type: "idleResume" }).autoplay).toBe(false);
  });

  it("restart returns to step 0 and forgets the scenario", () => {
    const state = run(initialScriptState({ index: 6, runId: 9, scenario: "stop-work" }), { type: "restart" });
    expect(state).toMatchObject({ index: 0, scenario: null, runId: 10 });
  });
});

describe("autoplay timing", () => {
  it("is off unless autoplay is on, starts quickly, then uses the step duration", async () => {
    const { autoplayDelayMs, DEFAULT_STEP_DURATION_MS } = await import("../demo/script");
    expect(autoplayDelayMs(initialScriptState())).toBeNull();
    expect(autoplayDelayMs(initialScriptState({ autoplay: true }))).toBe(600);
    expect(autoplayDelayMs(initialScriptState({ autoplay: true, runId: 2, index: 0 }))).toBe(DEFAULT_STEP_DURATION_MS);
    const stopWork = DEMO_STEPS.findIndex((step) => step.id === "stop-work");
    expect(autoplayDelayMs(initialScriptState({ autoplay: true, runId: 2, index: stopWork }))).toBe(10_000);
  });
});
