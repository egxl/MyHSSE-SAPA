import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useScenarioParam } from "./demo/useScenarioParam";
import { EmbedBridge } from "./components/demo/EmbedBridge";
import { DemoKeyPrompt } from "./components/demo/DemoKeyPrompt";
import { GuestSessionGuard } from "./components/demo/GuestSessionGuard";
import { JoinPage } from "./pages/JoinPage";
import { BerandaPage } from "./pages/BerandaPage";
import { BlockedAppealPage } from "./pages/BlockedAppealPage";
import { F1RegistrationPage } from "./pages/F1RegistrationPage";
import { F2aPpeCheckPage } from "./pages/F2aPpeCheckPage";
import { F2bBriefingQuizPage } from "./pages/F2bBriefingQuizPage";
import { InfoK3Page } from "./pages/InfoK3Page";
import { LaporPage } from "./pages/LaporPage";
import { LoginPage } from "./pages/LoginPage";
import { PeringkatPage } from "./pages/PeringkatPage";
import { StopWorkPage } from "./pages/StopWorkPage";
import { WorkerShell } from "./shells/WorkerShell";

// The dashboard (and its 3D map chunk) is laptop-only: keep it out of the phone bundle.
const DashboardShell = lazy(() => import("./shells/DashboardShell").then((m) => ({ default: m.DashboardShell })));
const DemoStagePage = lazy(() => import("./pages/DemoStagePage").then((m) => ({ default: m.DemoStagePage })));
const DashboardGateQueuePage = lazy(() =>
  import("./pages/DashboardGateQueuePage").then((m) => ({ default: m.DashboardGateQueuePage })),
);

function RouteLoading() {
  return (
    <p role="status" className="grid min-h-dvh place-items-center type-footnote text-[var(--text-secondary)]">
      Memuat dashboard…
    </p>
  );
}

export function App() {
  useScenarioParam();
  return (
    <>
    <DemoKeyPrompt />
    <EmbedBridge />
    <GuestSessionGuard />
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/join" element={<JoinPage />} />

      <Route element={<WorkerShell />}>
        <Route path="/f1" element={<F1RegistrationPage />} />
        <Route path="/f2a" element={<F2aPpeCheckPage />} />
        <Route path="/f2b" element={<F2bBriefingQuizPage />} />
        <Route path="/beranda" element={<Navigate to="/worker" replace />} />
      </Route>

      <Route path="/worker" element={<WorkerShell />}>
        <Route index element={<BerandaPage />} />
        <Route path="info" element={<InfoK3Page />} />
        <Route path="lapor" element={<LaporPage />} />
        <Route path="peringkat" element={<PeringkatPage />} />
        <Route path="blocked" element={<BlockedAppealPage />} />
        <Route path="stop-work" element={<StopWorkPage />} />
      </Route>

      <Route
        path="/dashboard"
        element={
          <Suspense fallback={<RouteLoading />}>
            <DashboardShell />
          </Suspense>
        }
      >
        <Route
          index
          element={
            <Suspense fallback={<RouteLoading />}>
              <DashboardGateQueuePage />
            </Suspense>
          }
        />
      </Route>

      <Route
        path="/demo"
        element={
          <Suspense fallback={<RouteLoading />}>
            <DemoStagePage />
          </Suspense>
        }
      />

      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
    </>
  );
}
