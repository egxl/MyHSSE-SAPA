import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { ListChecks, Pause, Play, QrCode, RotateCcw } from "lucide-react";
import { useDemoReset } from "../lib/api";
import { PhoneFrame } from "../components/demo/PhoneFrame";
import { isStageHotkey, isTypingTarget } from "../components/demo/EmbedBridge";
import { ScriptPanel } from "../components/demo/ScriptPanel";
import { StagePane, type StagePaneHandle } from "../components/demo/StagePane";
import { JoinQr } from "../components/demo/JoinQr";
import { KioskCaption } from "../components/demo/KioskCaption";
import {
  autoplayDelayMs,
  CURSOR_HIDE_MS,
  DEMO_STEPS,
  initialScriptState,
  KIOSK_IDLE_RESUME_MS,
  scenarioChangeNeeded,
  scriptReducer,
} from "../demo/script";
import { useWakeLock } from "../lib/wakeLock";
import { runStep } from "../demo/runner";
import { ScenarioMenu } from "../components/demo/ScenarioMenu";
import { consumePendingScenario, SCENARIO_APPLIED_EVENT } from "../demo/scenarioLink";
import { SCENARIOS, type ScenarioName } from "../demo/scenarios";
import { AppleButton } from "../ui/primitives";

export const STAGE_WORKERS = [
  { myhsseId: "MH-27-04812", label: "Joko S. (belum verifikasi)" },
  { myhsseId: "MH-27-05104", label: "Budi Santoso (siap APD)" },
  { myhsseId: "MH-27-06219", label: "Andi Wijaya (diblokir)" },
] as const;

export const STAGE_OFFICERS = [
  { myhsseId: "HSSE-01", label: "Tim HSSE" },
  { myhsseId: "GATE-01", label: "Petugas Gate" },
  { myhsseId: "SC-01", label: "Safety Committee" },
] as const;

interface PaneTarget {
  as: string;
  path: string;
}

/**
 * Split-screen demo stage: a phone (worker) and the dashboard (HSSE) side by side, each iframe acting
 * as its own user through `?as=…&embed=1` so the shared session cookie is never touched.
 */
export function DemoStagePage() {
  const [worker, setWorker] = useState<PaneTarget>({ as: STAGE_WORKERS[0].myhsseId, path: "/worker" });
  const [officer, setOfficer] = useState<PaneTarget>({ as: STAGE_OFFICERS[0].myhsseId, path: "/dashboard" });
  const [reloadKey, setReloadKey] = useState(0);
  const [panelOpen, setPanelOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [script, dispatch] = useReducer((state: ReturnType<typeof initialScriptState>, event: Parameters<typeof scriptReducer>[1]) => scriptReducer(state, event), undefined, () => initialScriptState());

  const workerPane = useRef<StagePaneHandle>(null);
  const dashboardPane = useRef<StagePaneHandle>(null);
  const workerRef = useRef(worker);
  const officerRef = useRef(officer);
  workerRef.current = worker;
  officerRef.current = officer;
  const scriptRef = useRef(script);
  scriptRef.current = script;
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [lastActivity, setLastActivity] = useState(() => Date.now());
  const [lastInput, setLastInput] = useState(() => Date.now());
  const [cursorHidden, setCursorHidden] = useState(false);
  const reset = useDemoReset();

  // Run the current step whenever the reducer asks for it (runId changes). Runs are serialised.
  useEffect(() => {
    if (script.runId === 0) return;
    const step = DEMO_STEPS[script.index]!;
    const scenario = scenarioChangeNeeded(script, step);
    queue.current = queue.current.then(async () => {
      setRunning(true);
      setError(null);
      try {
        await runStep(step, scenario, {
          workerId: workerRef.current.as,
          officerId: officerRef.current.as,
          currentWorker: () => workerRef.current.as,
          currentOfficer: () => officerRef.current.as,
          setWorker: (as, path) => {
            workerRef.current = { as, path };
            setWorker({ as, path });
          },
          setOfficer: (as, path) => {
            officerRef.current = { as, path };
            setOfficer({ as, path });
          },
          navigateWorker: (path) => workerPane.current?.navigate(path),
          navigateDashboard: (path) => dashboardPane.current?.navigate(path),
          orbit: () => script.autoplay,
        }, setError);
        if (scenario) dispatch({ type: "scenarioApplied", scenario });
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        setRunning(false);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [script.runId]);

  // ?autoplay=1 starts the kiosk loop: it resumes by itself after idle once input paused it.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("autoplay") === "1") {
      dispatch({ type: "setAutoplay", on: true, kiosk: true });
    }
  }, []);

  // Autoplay: after the current step has finished running, wait its duration, then tick.
  useEffect(() => {
    if (running) return;
    const delay = autoplayDelayMs(script);
    if (delay === null) return;
    const timer = window.setTimeout(() => dispatch({ type: "tick" }), delay);
    return () => window.clearTimeout(timer);
  }, [script, running]);

  // Kiosk: input pauses autoplay; resume after a minute without input.
  useEffect(() => {
    if (!script.resumable) return;
    const wait = Math.max(0, lastInput + KIOSK_IDLE_RESUME_MS - Date.now());
    const timer = window.setTimeout(() => dispatch({ type: "idleResume" }), wait);
    return () => window.clearTimeout(timer);
  }, [script.resumable, lastInput]);

  const noteActivity = useCallback((kind: "move" | "input") => {
    const now = Date.now();
    setLastActivity(now);
    if (kind === "input") {
      setLastInput(now);
      dispatch({ type: "userInput" });
    }
  }, []);

  // Hide the cursor after 3 s without movement while autoplay is on; show it again on activity.
  const kioskActive = script.autoplay;
  useEffect(() => {
    setCursorHidden(false);
    if (!kioskActive) return;
    const timer = window.setTimeout(() => setCursorHidden(true), CURSOR_HIDE_MS);
    return () => window.clearTimeout(timer);
  }, [lastActivity, kioskActive]);

  useEffect(() => {
    workerPane.current?.setCursorHidden(cursorHidden);
    dashboardPane.current?.setCursorHidden(cursorHidden);
  }, [cursorHidden]);

  useWakeLock(script.autoplay);

  // A scenario was applied on the server (menu, deep link, hotkey): point both panes at its state.
  const showScenario = useCallback((name: ScenarioName) => {
    const info = SCENARIOS[name];
    workerRef.current = { as: info.worker, path: info.workerPath };
    officerRef.current = { as: officerRef.current.as, path: info.dashboardPath };
    setWorker(workerRef.current);
    setOfficer(officerRef.current);
    setReloadKey((key) => key + 1);
    dispatch({ type: "scenarioApplied", scenario: name });
  }, []);

  useEffect(() => {
    const pending = consumePendingScenario();
    if (pending) showScenario(pending);
    const onApplied = (event: Event) => {
      consumePendingScenario();
      showScenario((event as CustomEvent<ScenarioName>).detail);
    };
    window.addEventListener(SCENARIO_APPLIED_EVENT, onApplied);
    return () => window.removeEventListener(SCENARIO_APPLIED_EVENT, onApplied);
  }, [showScenario]);

  const handleKey = useCallback((key: string) => {
    switch (key) {
      case "ArrowRight":
      case " ":
        dispatch({ type: "next" });
        break;
      case "ArrowLeft":
        dispatch({ type: "prev" });
        break;
      case "r":
      case "R":
        dispatch({ type: "resetScenario" });
        break;
      case "p":
      case "P":
        dispatch({ type: "toggleAutoplay" });
        break;
      case "Escape":
        setPanelOpen(false);
        setQrOpen(false);
        break;
      case "q":
      case "Q":
        setQrOpen((open) => !open);
        break;
      case "s":
      case "S":
        setPanelOpen((open) => !open);
        break;
      default:
        if (/^[1-9]$/.test(key)) dispatch({ type: "chapter", chapter: Number(key) });
    }
  }, []);

  // Keys forwarded from inside a pane: same as the stage's own, input pauses autoplay (except P).
  const handlePaneKey = useCallback(
    (key: string) => {
      if (key !== "p" && key !== "P") noteActivity("input");
      handleKey(key);
    },
    [handleKey, noteActivity],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) return;
      if (!isStageHotkey(event.key) && event.key !== "s" && event.key !== "S") return;
      event.preventDefault();
      // Any key but P (which toggles autoplay itself) counts as input and pauses autoplay.
      if (event.key !== "p" && event.key !== "P") noteActivity("input");
      else noteActivity("move");
      handleKey(event.key);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleKey, noteActivity]);

  const selectClass = useMemo(
    () =>
      "h-9 rounded-[9px] bg-[var(--fill)] px-2 type-footnote text-[var(--text-primary)] outline-none focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]",
    [],
  );

  return (
    <div
      className="relative flex h-dvh flex-col overflow-hidden"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)", cursor: cursorHidden ? "none" : undefined }}
      onPointerDown={() => noteActivity("input")}
      onMouseMove={() => noteActivity("move")}
    >
      <header
        className="apple-chrome relative z-30 flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b-[0.5px] px-4 py-1.5"
        style={{ borderColor: "var(--separator)" }}
      >
        <h1 className="type-headline">SAPA Demo Stage</h1>
        <label className="flex items-center gap-1.5 type-footnote text-[var(--text-secondary)]">
          Pekerja
          <select
            aria-label="Pilih pekerja"
            className={selectClass}
            value={worker.as}
            onChange={(event) => setWorker({ as: event.target.value, path: "/worker" })}
          >
            {STAGE_WORKERS.map((option) => (
              <option key={option.myhsseId} value={option.myhsseId}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 type-footnote text-[var(--text-secondary)]">
          Dashboard
          <select
            aria-label="Pilih petugas dashboard"
            className={selectClass}
            value={officer.as}
            onChange={(event) => setOfficer({ as: event.target.value, path: "/dashboard" })}
          >
            {STAGE_OFFICERS.map((option) => (
              <option key={option.myhsseId} value={option.myhsseId}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <div className="ml-auto flex items-center gap-2">
          <ScenarioMenu onApplied={showScenario} />
          <AppleButton
            size="sm"
            variant={script.autoplay ? "primary" : "secondary"}
            aria-pressed={script.autoplay}
            title="Autoplay (P)"
            onClick={() => dispatch({ type: "toggleAutoplay" })}
          >
            {script.autoplay ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>Autoplay</span>
          </AppleButton>
          <AppleButton
            size="sm"
            variant={qrOpen ? "primary" : "secondary"}
            aria-pressed={qrOpen}
            title="Kode QR gabung (Q)"
            onClick={() => setQrOpen((open) => !open)}
          >
            <QrCode className="h-3.5 w-3.5" />
            <span>QR</span>
          </AppleButton>
          <AppleButton
            size="sm"
            variant={panelOpen ? "primary" : "secondary"}
            aria-pressed={panelOpen}
            onClick={() => setPanelOpen((open) => !open)}
          >
            <ListChecks className="h-3.5 w-3.5" />
            <span>Naskah</span>
          </AppleButton>
          <AppleButton
            size="sm"
            variant="secondary"
            loading={reset.isPending}
            onClick={() =>
              reset.mutate(undefined, {
                onSuccess: () => {
                  dispatch({ type: "resetScenario" });
                  setReloadKey((key) => key + 1);
                },
              })
            }
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </AppleButton>
        </div>
      </header>

      <main className="relative flex min-h-0 flex-1 gap-4 p-4">
        <section aria-label="Aplikasi pekerja" className="h-full w-[min(34%,460px)] shrink-0">
          <PhoneFrame>
            <StagePane
              ref={workerPane}
              title="Aplikasi pekerja"
              path={worker.path}
              as={worker.as}
              reloadKey={reloadKey}
              onKey={handlePaneKey}
              onActivity={noteActivity}
            />
          </PhoneFrame>
        </section>
        <section
          aria-label="Dashboard K3"
          className="min-w-0 flex-1 overflow-hidden rounded-2xl"
          style={{ boxShadow: "0 0 0 0.5px var(--separator), 0 12px 40px rgba(0,0,0,.18)" }}
        >
          <StagePane
            ref={dashboardPane}
            title="Dashboard K3"
            path={officer.path}
            as={officer.as}
            reloadKey={reloadKey}
            onKey={handlePaneKey}
            onActivity={noteActivity}
          />
        </section>
        {script.autoplay && script.runId > 0 ? (
          <KioskCaption step={DEMO_STEPS[script.index]!} index={script.index} total={DEMO_STEPS.length} />
        ) : null}
        {qrOpen ? <JoinQr onClose={() => setQrOpen(false)} /> : null}
        {panelOpen ? <ScriptPanel state={script} running={running} error={error} dispatch={dispatch} /> : null}
      </main>
    </div>
  );
}
