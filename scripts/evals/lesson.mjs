import { captionEncoder, applyCaptionUpdate } from "../../packages/shared/dist/captionUpdates.js";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatCue } from "../../apps/native-host/dist/agentBatcher.js";
import { writeCachedCaptions } from "../../apps/native-host/dist/captionCache.js";
import { loadHostConfig } from "../../apps/native-host/dist/config.js";
import { scopeTranslation } from "../../apps/native-host/dist/translationConfig.js";
import { runVideoProcessingPipeline } from "../../apps/native-host/dist/videoProcessingPipeline.js";
import { evaluateAgentOutputQuality } from "../../apps/native-host/dist/qualityEval.js";

const lines = (await readFile(new URL("../../e2e/fixtures/field-recording.txt", import.meta.url), "utf8"))
  .trim()
  .split(/\r?\n/);
const cues = lines.map((text, i) => ({ id: i + 1, text, startMs: i * 3000, endMs: (i + 1) * 3000 }));
const dir = await mkdtemp(join(tmpdir(), "ff-lesson-"));
try {
  const videoId = "o3RPPjzciqo";
  const config = scopeTranslation(
    { ...loadHostConfig(), cacheDir: dir, remoteCache: { enabled: false }, playback: { positionMs: 0 } },
    { engine: "api", mode: "learn", target: "zh-Hans", profile: "magpie", enhance: false },
  );
  const model = config.translation.model;
  assert.equal(new URL(model.baseUrl).hostname, "127.0.0.1");
  assert.match(model.model, /^codex\//);
  await writeCachedCaptions(dir, videoId, "en", cues.map(formatCue).join("\n\n"));
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const cpu = process.cpuUsage();
  const arrived = new Map();
  const encode = captionEncoder();
  let snapshot,
    wireBytes = 0;
  let messages = 0,
    bytes = 0,
    commits = 0;
  console.log(new Date().toISOString(), model.model, cues.length);
  const result = await runVideoProcessingPipeline(config, {
    videoId,
    captionLanguage: "en",
    onEvent(event) {
      if (event.type !== "partialResult") return;
      messages++;
      bytes += Buffer.byteLength(JSON.stringify(event));
      const frame = encode({ id: "lesson", ok: true, ...event });
      if (!frame) return;
      wireBytes += Buffer.byteLength(JSON.stringify(frame));
      snapshot = applyCaptionUpdate(snapshot, frame);
      assert.deepEqual(snapshot.subtitles, event.result.subtitles);
      assert.deepEqual(snapshot.phrases, event.result.phrases);
      for (const cue of snapshot.subtitles) {
        if (cue.chinese && cue.phraseIds.length && !arrived.has(cue.id)) arrived.set(cue.id, elapsed());
      }
    },
    onPartialResult(_, progress) {
      commits++;
      console.log({ ms: elapsed(), checkpoint: progress.completedBatches, visible: arrived.size });
    },
  });
  const totalMs = elapsed();
  const usage = process.cpuUsage(cpu);
  const errors = evaluateAgentOutputQuality(cues, result.result);
  const firstMs = arrived.get(1);
  const late = cues.filter((c) => !arrived.has(c.id) || arrived.get(c.id) > firstMs + c.startMs);
  console.log({
    mode: result.mode,
    firstMs,
    totalMs,
    playbackRatio: cues.at(-1).endMs / totalMs,
    late: late.length,
    commits,
    messages,
    bytes,
    wireBytes,
    hostCpuMs: (usage.user + usage.system) / 1000,
    peakRSSKiB: process.resourceUsage().maxRSS,
    qualityErrors: errors,
  });
  assert.equal(result.mode, "generated", result.fallbackReason);
  assert.equal(arrived.size, cues.length);
  assert.equal(late.length, 0, "Learning cards fell behind the fixture timeline");
  assert.ok(wireBytes < bytes, "Incremental updates exceeded full snapshots");
  assert.deepEqual(
    result.result.subtitles.map((s) => s.id),
    cues.map((c) => c.id),
  );
  assert.deepEqual(errors, []);
} finally {
  await rm(dir, { recursive: true, force: true });
}
