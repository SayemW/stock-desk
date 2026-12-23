import { AsyncLocalStorage } from "node:async_hooks";
import type { ServerResponse } from "node:http";

export const responseClock = new AsyncLocalStorage<ServerResponse>();

export function markHistory<T>(kind: "hit" | "shared" | "download", job: Promise<T>) {
  const response = responseClock.getStore();
  if (!response) return job;
  const start = performance.now();
  return job.finally(() => {
    if (!response.headersSent) {
      response.appendHeader("Server-Timing", kind + ";dur=" + (performance.now() - start).toFixed(1));
    }
  });
}
