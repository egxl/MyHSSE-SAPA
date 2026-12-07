import { useEffect, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { ReportCategory, StopWorkHazardType } from "@sapa/shared";
import { openDB, type DBSchema } from "idb";
import {
  ApiError,
  apiFetch,
  CURRENT_USER_QUERY_KEY,
  type SubmitReportResponse,
  type SubmitStopWorkResponse,
} from "./api";

type ReportAction = {
  type: "report";
  incidentTime: string;
  zoneId: string;
  category: ReportCategory;
  description: string;
  reportedTargetUserId?: string;
  photoDataUrl?: string;
  isAnonymous?: boolean;
  isLateShift?: boolean;
};

type StopWorkAction = {
  type: "stop_work";
  zoneId: string;
  hazardType: StopWorkHazardType;
  gpsDetected?: boolean;
};

type NewAction = (ReportAction | StopWorkAction) & { clientId?: string };
type OfflineAction = NewAction & { clientId: string };

interface OfflineQueueDB extends DBSchema {
  actions: {
    key: number;
    value: { seq?: number; action: OfflineAction };
  };
}

const DATABASE_NAME = "sapa-offline-v1";
const QUEUE_CHANGE_EVENT = "sapa:offline-queue-change";

function openQueue() {
  return openDB<OfflineQueueDB>(DATABASE_NAME, 1, {
    upgrade(db) {
      db.createObjectStore("actions", { keyPath: "seq", autoIncrement: true });
    },
  });
}

function withClientId(action: NewAction): OfflineAction {
  return { ...action, clientId: action.clientId ?? crypto.randomUUID() };
}

function notifyQueueChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(QUEUE_CHANGE_EVENT));
  }
}

export async function enqueueOfflineAction(action: NewAction) {
  const queued = withClientId(action);
  const db = await openQueue();
  try {
    await db.add("actions", { action: queued });
  } finally {
    db.close();
  }
  notifyQueueChange();
}

async function sendAction({ type, ...payload }: OfflineAction) {
  return apiFetch<SubmitReportResponse | SubmitStopWorkResponse>(
    type === "report" ? "/api/reports" : "/api/stop-work",
    { method: "POST", body: JSON.stringify(payload) },
  );
}

export function invalidateFieldActions(queryClient: QueryClient) {
  for (const queryKey of [["reports"], ["stop-work"], CURRENT_USER_QUERY_KEY]) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

export async function submitFieldAction(action: NewAction) {
  const pending = withClientId(action);
  if (navigator.onLine) {
    try {
      await sendAction(pending);
      return "sent";
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408) {
        throw error;
      }
    }
  }
  await enqueueOfflineAction(pending);
  return "queued";
}

type Sender = (action: OfflineAction) => Promise<unknown>;
let activeFlush: Promise<{ flushedCount: number }> | undefined;

function isPermanentClientError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 401 &&
    error.status !== 408 &&
    error.status !== 429
  );
}

async function sendQueuedActions(sender: Sender) {
  const db = await openQueue();
  let flushedCount = 0;
  let changed = false;
  try {
    while (true) {
      const actions = await db.getAll("actions");
      if (actions.length === 0) {
        break;
      }
      let blocked = false;
      for (const { seq, action } of actions) {
        try {
          await sender(action);
        } catch (error) {
          if (isPermanentClientError(error)) {
            await db.delete("actions", seq!);
            changed = true;
            continue;
          }
          blocked = true;
          break;
        }
        await db.delete("actions", seq!);
        flushedCount += 1;
        changed = true;
      }
      if (blocked) {
        break;
      }
    }
    return { flushedCount };
  } finally {
    db.close();
    if (changed) notifyQueueChange();
  }
}

export function flushOfflineQueue(options?: { sender?: Sender }): Promise<{ flushedCount: number }> {
  if (!activeFlush) {
    const flush = () => sendQueuedActions(options?.sender ?? sendAction);
    const locks = globalThis.navigator?.locks;
    activeFlush = Promise.resolve(locks ? locks.request(DATABASE_NAME, flush) : flush()).finally(() => {
      activeFlush = undefined;
    });
  }
  return activeFlush;
}

export async function getOfflineQueueCount() {
  const db = await openQueue();
  try {
    return await db.count("actions");
  } finally {
    db.close();
  }
}

export function useOfflineQueueSync() {
  const queryClient = useQueryClient();
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    let currentRequest = 0;
    const updateCount = async () => {
      const request = ++currentRequest;
      try {
        const count = await getOfflineQueueCount();
        if (request === currentRequest) setPendingCount(count);
      } catch {
        // Browsing modes that block IndexedDB still allow online submissions.
      }
    };
    const sync = async () => {
      setIsOnline(navigator.onLine);
      void updateCount();
      if (navigator.onLine) {
        try {
          const { flushedCount } = await flushOfflineQueue();
          if (flushedCount > 0) invalidateFieldActions(queryClient);
        } catch {
          // The queue remains available for the next sync if storage recovers.
        }
      }
    };

    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    window.addEventListener(QUEUE_CHANGE_EVENT, updateCount);
    void sync();
    return () => {
      currentRequest += 1;
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
      window.removeEventListener(QUEUE_CHANGE_EVENT, updateCount);
    };
  }, [queryClient]);

  return { isOnline, pendingCount };
}
