import { createMemoryStorage } from "./memoryStorage.js";
import { expect, it } from "vitest";
import { estimateGenerationDuration, writeGenerationRecord } from "../src/generationHistory.js";
it("excludes cache hits, dissimilar durations and different engines from the estimate", () => {
  const win = { localStorage: createMemoryStorage() } as Window;
  for (const [engine, duration, cached, elapsedMs] of [
    ["apple", 60, false, 30000],
    ["chrome", 60, false, 1000],
    ["apple", 3600, false, 900000],
    ["apple", 60, true, 20],
  ] as const)
    writeGenerationRecord(win, {
      engine,
      duration,
      cached,
      elapsedMs,
      status: "success",
      videoId: "abcdefghijk",
      startedAt: "start",
      finishedAt: "end",
    });
  expect(estimateGenerationDuration(win, "apple", 90)).toBe("45s");
  expect(estimateGenerationDuration(win, "api", 90)).toBeUndefined();
});
