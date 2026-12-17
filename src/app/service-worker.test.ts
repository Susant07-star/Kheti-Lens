import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

type WorkerEvent = {
  request?: {
    method: string;
    mode: string;
  };
  waitUntil?: (promise: Promise<unknown>) => void;
  respondWith?: (response: Promise<unknown>) => void;
};

describe("offline service worker", () => {
  it("serves the cached offline page when a navigation request fails", async () => {
    const handlers = new Map<string, (event: WorkerEvent) => void>();
    const offlineResponse = { url: "/offline.html" };
    let cachedUrl: string | undefined;
    const cache = {
      add: async (url: string) => {
        cachedUrl = url;
      },
      match: async (url: string) =>
        url === "/offline.html" ? offlineResponse : undefined,
    };

    runInNewContext(readFileSync(resolve("public/sw.js"), "utf8"), {
      self: {
        addEventListener: (type: string, handler: (event: WorkerEvent) => void) =>
          handlers.set(type, handler),
        skipWaiting: () => undefined,
        clients: { claim: async () => undefined },
      },
      caches: {
        open: async () => cache,
        keys: async () => [],
        match: cache.match,
        delete: async () => true,
      },
      fetch: async () => {
        throw new Error("offline");
      },
    });

    let installWork: Promise<unknown> | undefined;
    handlers.get("install")?.({
      waitUntil: (promise) => {
        installWork = promise;
      },
    });
    await installWork;
    expect(cachedUrl).toBe("/offline.html");

    let navigationResponse: Promise<unknown> | undefined;
    handlers.get("fetch")?.({
      request: { method: "GET", mode: "navigate" },
      respondWith: (response) => {
        navigationResponse = response;
      },
    });

    await expect(navigationResponse).resolves.toBe(offlineResponse);
  });
});
