import "fake-indexeddb/auto";
import { deleteDB } from "idb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api";
import { enqueueOfflineAction, flushOfflineQueue, getOfflineQueueCount } from "../lib/offlineQueue";

const report = {
  type: "report",
  clientId: "offline-report",
  incidentTime: "2026-12-07T06:40:00.000Z",
  zoneId: "zone-gate-1",
  category: "near_miss",
  description: "Nyaris terpeleset.",
  photoDataUrl: "data:image/jpeg;base64,Y2FwdHVyZQ==",
} as const;
const stopWork = {
  type: "stop_work",
  zoneId: "zone-gate-1",
  hazardType: "unstable_load",
} as const;

describe("offline queue", () => {
  beforeEach(async () => {
    await deleteDB("sapa-offline-v1");
  });

  it("flushes reports with their client ID and photo before later Stop Work requests", async () => {
    await enqueueOfflineAction(report);
    await enqueueOfflineAction(stopWork);
    expect(await getOfflineQueueCount()).toBe(2);

    const sender = vi.fn(async () => {});
    expect(await flushOfflineQueue({ sender })).toMatchObject({ flushedCount: 2 });

    expect(sender.mock.calls).toEqual([
      [report],
      [{ ...stopWork, clientId: expect.stringMatching(/^[\da-f-]{36}$/i) }],
    ]);
    expect(await getOfflineQueueCount()).toBe(0);
  });

  it("retains the failed request and all subsequent requests in order for the next flush", async () => {
    const failed = { ...stopWork, clientId: "offline-stop-work" };
    const last = { ...report, clientId: "later-report" };
    await enqueueOfflineAction(report);
    await enqueueOfflineAction(failed);
    await enqueueOfflineAction(last);

    const sender = vi.fn(async () => {})
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("Connection interrupted"));
    expect(await flushOfflineQueue({ sender })).toMatchObject({ flushedCount: 1 });
    expect(sender.mock.calls).toEqual([[report], [failed]]);
    expect(await getOfflineQueueCount()).toBe(2);

    sender.mockClear();
    expect(await flushOfflineQueue({ sender })).toMatchObject({ flushedCount: 2 });
    expect(sender.mock.calls).toEqual([[failed], [last]]);
    expect(await getOfflineQueueCount()).toBe(0);
  });

  it("shares an in-flight flush without sending the same request twice", async () => {
    await enqueueOfflineAction(report);
    const sender = vi.fn(async () => {});

    const results = await Promise.all([
      flushOfflineQueue({ sender }),
      flushOfflineQueue({ sender }),
    ]);

    expect(results).toEqual([{ flushedCount: 1 }, { flushedCount: 1 }]);
    expect(sender.mock.calls).toEqual([[report]]);
    expect(await getOfflineQueueCount()).toBe(0);
  });

  it("drops permanent 4xx rejections and continues flushing later Stop Work requests", async () => {
    const poisoned = { ...report, clientId: "bad-report" };
    const urgent = { ...stopWork, clientId: "urgent-stop-work" };
    await enqueueOfflineAction(poisoned);
    await enqueueOfflineAction(urgent);

    const sender = vi
      .fn(async () => {})
      .mockRejectedValueOnce(new ApiError(400, "INVALID_ZONE"))
      .mockResolvedValueOnce(undefined);

    expect(await flushOfflineQueue({ sender })).toMatchObject({ flushedCount: 1 });
    expect(sender.mock.calls).toEqual([[poisoned], [urgent]]);
    expect(await getOfflineQueueCount()).toBe(0);
  });

  it.each([401, 408, 429, 500])(
    "stops and retains queue items on retryable HTTP %i errors",
    async (status) => {
      const first = { ...report, clientId: `retry-${status}` };
      const second = { ...stopWork, clientId: `queued-after-${status}` };
      await enqueueOfflineAction(first);
      await enqueueOfflineAction(second);

      const sender = vi.fn(async () => {
        throw new ApiError(status, `ERR_${status}`);
      });

      expect(await flushOfflineQueue({ sender })).toMatchObject({ flushedCount: 0 });
      expect(sender.mock.calls).toEqual([[first]]);
      expect(await getOfflineQueueCount()).toBe(2);
    },
  );

  it("flushes items enqueued while an active flush is awaiting a previous request", async () => {
    await enqueueOfflineAction(report);
    const lateStopWork = { ...stopWork, clientId: "enqueued-mid-flush" };

    let releaseFirst!: () => void;
    const firstBlocked = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const sender = vi.fn(async (action: { clientId: string }) => {
      if (action.clientId === report.clientId) {
        await firstBlocked;
      }
    });

    const flushPromise = flushOfflineQueue({ sender });
    await vi.waitFor(() => expect(sender).toHaveBeenCalledTimes(1));

    await enqueueOfflineAction(lateStopWork);
    releaseFirst();

    expect(await flushPromise).toMatchObject({ flushedCount: 2 });
    expect(sender.mock.calls).toEqual([[report], [lateStopWork]]);
    expect(await getOfflineQueueCount()).toBe(0);
  });
});
