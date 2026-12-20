import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { formatCue } from "../apps/native-host/dist/agentBatcher.js";
import { scheduleCaptions } from "../apps/native-host/dist/playbackRunner.js";
import { processVideo } from "../apps/native-host/dist/processor.js";
import { parseSrt } from "../packages/shared/dist/index.js";

const captions = Array.from({ length: 1200 }, (_, i) =>
  formatCue({
    id: i + 1,
    startMs: i * 2500,
    endMs: (i + 1) * 2500,
    text: "Let's pick up where we left off.",
  }),
).join("\n\n");
async function measure(workers) {
  const cacheDir = await mkdtemp(join(tmpdir(), "ff-playback-eval-"));
  try {
    let active = 0,
      peak = 0,
      first,
      requests = 0;
    const cursor = { positionMs: 1200000 };
    const runner = scheduleCaptions(
      async (text) => {
        const cues = parseSrt(text);
        peak = Math.max(peak, ++active);
        requests++;
        await sleep(12 + cues.length);
        active--;
        return {
          translationOnly: true,
          phrases: [],
          subtitles: cues.map(({ text, ...cue }) => ({
            ...cue,
            phraseIds: [],
            english: text,
            chinese: "我们接着上次的内容继续。",
          })),
        };
      },
      cursor,
      workers,
      true,
    );
    const started = performance.now();
    const run = () =>
      processVideo("o3RPPjzciqo", "en", {
        cacheDir,
        verifySource: true,
        cueProgress: true,
        runAgent: runner,
        readCachedCaptions: async () => captions,
        downloadCaptions: async () => captions,
        onPartialResult(result) {
          if (first === undefined) {
            assert(result.subtitles[480].chinese);
            first = performance.now() - started;
          }
        },
      });
    const result = await run();
    const elapsed = performance.now() - started;
    assert.equal(result.mode, "generated");
    assert.equal(result.result.subtitles.filter((c) => c.chinese).length, 1200);
    assert.equal(peak, workers);
    const before = requests;
    const warm = performance.now();
    assert.equal((await run()).mode, "cache");
    assert.equal(requests, before);
    console.log({
      workers,
      requests,
      firstMs: Math.round(first),
      totalMs: Math.round(elapsed),
      cacheMs: Math.round(performance.now() - warm),
    });
  } finally {
    await rm(cacheDir, { recursive: true, force: true });
  }
}
console.log("Synthetic 1,200-cue scheduling test. Fixed simulated latency, real checkpoint and cache I/O.");
await measure(1);
await measure(2);
