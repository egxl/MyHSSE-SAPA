import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_INDUCTION_YOUTUBE_URL,
  DEFAULT_OFFICER_MYHSSE_ID,
  DEFAULT_WORKER_MYHSSE_ID,
  getLastOfficerMyhsseId,
  getLastWorkerMyhsseId,
  getPostLoginRoute,
  getYouTubeEmbedUrl,
  setLastOfficerMyhsseId,
  setLastWorkerMyhsseId,
  type PublicUser,
} from "../lib/api";

function makeUser(overrides: Partial<PublicUser>): PublicUser {
  return {
    id: "user-test",
    myhsseId: "MH-27-04812",
    name: "Test User",
    role: "worker",
    workerType: "TKBM",
    companyId: "comp-tkbm-1",
    photoUrl: null,
    uuPdpConsentAt: null,
    faceVerifiedAt: null,
    faceFailCount: 0,
    accessStatus: "unverified",
    createdAt: "2026-12-07T00:00:00.000Z",
    ...overrides,
  };
}

function installMockStorage() {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  };
}

describe("demo switcher helpers", () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).window;
  });

  it("returns DEFAULT_WORKER_MYHSSE_ID when no worker has been saved", () => {
    installMockStorage();
    expect(getLastWorkerMyhsseId()).toBe(DEFAULT_WORKER_MYHSSE_ID);
  });

  it("remembers the last selected worker account", () => {
    installMockStorage();
    setLastWorkerMyhsseId("MH-27-05104");
    expect(getLastWorkerMyhsseId()).toBe("MH-27-05104");
  });

  it("remembers the last selected officer account", () => {
    installMockStorage();
    expect(getLastOfficerMyhsseId()).toBe(DEFAULT_OFFICER_MYHSSE_ID);
    setLastOfficerMyhsseId("HSSE-01");
    expect(getLastOfficerMyhsseId()).toBe("HSSE-01");
  });

  it("parses YouTube URLs into nocookie embed URLs", () => {
    expect(getYouTubeEmbedUrl(DEFAULT_INDUCTION_YOUTUBE_URL)).toBe(
      "https://www.youtube-nocookie.com/embed/YEbokogcmRw?rel=0&modestbranding=1&enablejsapi=1",
    );
    expect(getYouTubeEmbedUrl("https://youtu.be/YEbokogcmRw")).toBe(
      "https://www.youtube-nocookie.com/embed/YEbokogcmRw?rel=0&modestbranding=1&enablejsapi=1",
    );
    expect(getYouTubeEmbedUrl("/assets/induction-rtg-safety.mp4")).toBeNull();
    expect(getYouTubeEmbedUrl("not a url")).toBeNull();
  });

  it("routes each worker accessStatus and officer role to the right screen", () => {
    expect(getPostLoginRoute(makeUser({ role: "worker", accessStatus: "unverified" }))).toBe("/f1");
    expect(getPostLoginRoute(makeUser({ role: "worker", accessStatus: "inactive" }))).toBe("/f2a");
    expect(getPostLoginRoute(makeUser({ role: "worker", accessStatus: "active" }))).toBe("/worker");
    expect(getPostLoginRoute(makeUser({ role: "worker", accessStatus: "blocked" }))).toBe(
      "/worker/blocked",
    );
    expect(getPostLoginRoute(makeUser({ role: "gate", accessStatus: "active" }))).toBe("/dashboard");
    expect(getPostLoginRoute(makeUser({ role: "hsse", accessStatus: "active" }))).toBe("/dashboard");
    expect(
      getPostLoginRoute(makeUser({ role: "safety_committee", accessStatus: "active" })),
    ).toBe("/dashboard");
  });
});
