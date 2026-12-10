import { apiFetch } from "../lib/api";
import { broadcastChanged } from "../lib/demoSync";
import { SIM_SCORES_BY_PRESET } from "./simScores";
import { dashboardPathFor, type DemoAction, type DemoStep } from "./script";
import type { ScenarioName } from "./scenarios";

/** Tiny valid JPEG-ish data URL; the simulated AI ignores pixel content. */
const SIM_PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=";

export interface StepContext {
  /** myhsseId of the worker pane user after this step's identity switch. */
  workerId: string;
  /** myhsseId of the dashboard pane user. */
  officerId: string;
  /** Switch the worker pane to another user at a path (reloads the iframe). */
  setWorker(as: string, path: string): void;
  setOfficer(as: string, path: string): void;
  navigateWorker(path: string): void;
  navigateDashboard(path: string): void;
  currentWorker(): string;
  currentOfficer(): string;
  /** True while autoplay runs: the dashboard map keeps a slow idle orbit. */
  orbit?(): boolean;
}

function asHeaders(myhsseId: string): HeadersInit {
  return { "X-Demo-As": myhsseId };
}

function post<T>(path: string, myhsseId: string, body?: unknown): Promise<T> {
  return apiFetch<T>(path, {
    method: "POST",
    headers: asHeaders(myhsseId),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function get<T>(path: string, myhsseId: string): Promise<T> {
  return apiFetch<T>(path, { headers: asHeaders(myhsseId) });
}

export function applyScenarioRequest(name: ScenarioName): Promise<unknown> {
  return apiFetch(`/api/sim/scenario/${name}`, { method: "POST" });
}

interface StatusResponse {
  session: { id: string } | null;
  f2bQuiz: Array<{ id: string; correctIndex: number }>;
}

/** Runs one action, as the worker or the dashboard user as appropriate. */
export async function runAction(action: DemoAction, worker: string, officer: string): Promise<void> {
  switch (action.kind) {
    case "verifyFace":
      await post("/api/induction/f1/verify", worker, { uuPdpConsent: true, livenessPassed: true, simOutcome: "pass" });
      return;
    case "ppeCheck":
      await post("/api/induction/ppe-check", worker, {
        selfieDataUrl: SIM_PHOTO,
        bootsDataUrl: SIM_PHOTO,
        checklist: { face: true, helmet: true, vest: true, boots: true },
        declarationAccepted: true,
        simScores: SIM_SCORES_BY_PRESET[action.preset],
      });
      return;
    case "gateDecision": {
      const { items } = await get<{ items: Array<{ id: string; myhsseId: string }> }>(
        "/api/induction/gate-queue",
        officer,
      );
      const item = items.find((candidate) => candidate.myhsseId === worker);
      if (!item) return;
      await post(`/api/induction/gate-queue/${item.id}/decide`, officer, { decision: action.decision });
      return;
    }
    case "f2bComplete": {
      const status = await get<StatusResponse>("/api/induction/status", worker);
      if (!status.session) return;
      const quizAnswers = Object.fromEntries(status.f2bQuiz.map((question) => [question.id, question.correctIndex]));
      await post("/api/induction/f2b/complete", worker, {
        sessionId: status.session.id,
        weatherBriefingAck: true,
        videoCompleted: true,
        quizAnswers,
      });
      return;
    }
    case "pingZone":
      await post("/api/zones/ping", worker, { zoneId: action.zoneId, openedInOperatingZone: false, headsetConnected: false });
      return;
    case "report":
      await post("/api/reports", worker, {
        clientId: crypto.randomUUID(),
        category: action.category,
        description: action.description,
        incidentTime: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
        zoneId: action.zoneId,
        isAnonymous: false,
      });
      return;
    case "stopWork":
      await post("/api/stop-work", worker, {
        clientId: crypto.randomUUID(),
        zoneId: action.zoneId,
        hazardType: action.hazardType,
        gpsDetected: true,
      });
      return;
    case "appeal": {
      const { sanctions } = await get<{ sanctions: Array<{ id: string; status: string }> }>("/api/sanctions/my", worker);
      const target = sanctions.find((sanction) => sanction.status === "active");
      if (!target) return;
      await post(`/api/sanctions/${target.id}/appeal`, worker, { reason: action.reason });
      return;
    }
  }
}

/**
 * Runs a step: scenario (when it changes), actions, then navigates both panes and broadcasts.
 * Action failures are reported through `onError` and never stop the walk-through.
 */
export async function runStep(
  step: DemoStep,
  scenarioToApply: ScenarioName | null,
  ctx: StepContext,
  onError: (message: string) => void = () => {},
): Promise<void> {
  if (scenarioToApply) await applyScenarioRequest(scenarioToApply);

  const workerAs = step.worker?.as ?? ctx.currentWorker();
  const officerAs = step.dashboard?.as ?? ctx.currentOfficer();

  for (const action of step.actions ?? []) {
    try {
      await runAction(action, workerAs, officerAs);
    } catch (error) {
      onError(`${action.kind}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (step.worker) {
    if (workerAs !== ctx.currentWorker()) ctx.setWorker(workerAs, step.worker.path);
    else ctx.navigateWorker(step.worker.path);
  }
  const dashboardPath = dashboardPathFor(step, { orbit: ctx.orbit?.() ?? false });
  if (dashboardPath) {
    if (officerAs !== ctx.currentOfficer()) ctx.setOfficer(officerAs, dashboardPath);
    else ctx.navigateDashboard(dashboardPath);
  }
  broadcastChanged();
}
