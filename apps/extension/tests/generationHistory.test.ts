import { expect, it } from "vitest";
import { estimateGenerationDuration, writeGenerationRecord } from "../src/generationHistory.js";
it("excludes cache hits, dissimilar durations and different engines from the estimate", () => {
  window.localStorage.clear();
  for (const [engine, duration, cached, elapsedMs] of [
    ["apple", 60, false, 30000],
    ["chrome", 60, false, 1000],
    ["apple", 3600, false, 900000],
    ["apple", 60, true, 20],
  ] as const)
    writeGenerationRecord(window, {
      engine,
      duration,
      cached,
      elapsedMs,
      status: "success",
      videoId: "abcdefghijk",
      startedAt: "start",
      finishedAt: "end",
    });
  expect(estimateGenerationDuration(window, "apple", 90)).toBe("45s");
  expect(estimateGenerationDuration(window, "api", 90)).toBeUndefined();
  window.localStorage.clear();
});
