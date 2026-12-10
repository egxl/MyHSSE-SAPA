import { useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { useDemoReset } from "../lib/api";
import { PhoneFrame } from "../components/demo/PhoneFrame";
import { StagePane, type StagePaneHandle } from "../components/demo/StagePane";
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

/**
 * Split-screen demo stage: a phone (worker) and the dashboard (HSSE) side by side, each iframe acting
 * as its own user through `?as=…&embed=1` so the shared session cookie is never touched.
 */
export function DemoStagePage() {
  const [workerId, setWorkerId] = useState<string>(STAGE_WORKERS[0].myhsseId);
  const [officerId, setOfficerId] = useState<string>(STAGE_OFFICERS[0].myhsseId);
  const [reloadKey, setReloadKey] = useState(0);
  const workerPane = useRef<StagePaneHandle>(null);
  const dashboardPane = useRef<StagePaneHandle>(null);
  const reset = useDemoReset();

  const selectClass =
    "h-9 rounded-[9px] bg-[var(--fill)] px-2 type-footnote text-[var(--text-primary)] outline-none focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]";

  return (
    <div
      className="flex h-dvh flex-col"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)" }}
    >
      <header
        className="apple-chrome flex h-14 shrink-0 items-center gap-3 border-b-[0.5px] px-4"
        style={{ borderColor: "var(--separator)" }}
      >
        <h1 className="type-headline">SAPA Demo Stage</h1>
        <label className="flex items-center gap-1.5 type-footnote text-[var(--text-secondary)]">
          Pekerja
          <select
            aria-label="Pilih pekerja"
            className={selectClass}
            value={workerId}
            onChange={(event) => setWorkerId(event.target.value)}
          >
            {STAGE_WORKERS.map((worker) => (
              <option key={worker.myhsseId} value={worker.myhsseId}>
                {worker.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 type-footnote text-[var(--text-secondary)]">
          Dashboard
          <select
            aria-label="Pilih petugas dashboard"
            className={selectClass}
            value={officerId}
            onChange={(event) => setOfficerId(event.target.value)}
          >
            {STAGE_OFFICERS.map((officer) => (
              <option key={officer.myhsseId} value={officer.myhsseId}>
                {officer.label}
              </option>
            ))}
          </select>
        </label>
        <div className="ml-auto flex items-center gap-2">
          <AppleButton
            size="sm"
            variant="secondary"
            loading={reset.isPending}
            onClick={() => reset.mutate(undefined, { onSuccess: () => setReloadKey((key) => key + 1) })}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </AppleButton>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 gap-4 p-4">
        <section aria-label="Aplikasi pekerja" className="h-full w-[min(34%,460px)] shrink-0">
          <PhoneFrame>
            <StagePane ref={workerPane} title="Aplikasi pekerja" path="/worker" as={workerId} reloadKey={reloadKey} />
          </PhoneFrame>
        </section>
        <section
          aria-label="Dashboard K3"
          className="min-w-0 flex-1 overflow-hidden rounded-2xl"
          style={{ boxShadow: "0 0 0 0.5px var(--separator), 0 12px 40px rgba(0,0,0,.18)" }}
        >
          <StagePane ref={dashboardPane} title="Dashboard K3" path="/dashboard" as={officerId} reloadKey={reloadKey} />
        </section>
      </main>
    </div>
  );
}
