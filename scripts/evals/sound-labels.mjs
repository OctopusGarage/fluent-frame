// Opt-in Magpie evaluation with synthetic captions only. Run after pnpm build.
import assert from "node:assert/strict";
import { createTranslationRunner } from "../../apps/native-host/dist/translationRunner.js";
import { scopeTranslation } from "../../apps/native-host/dist/translationConfig.js";
import { loadHostConfig } from "../../apps/native-host/dist/config.js";
import { scheduleCaptions } from "../../apps/native-host/dist/playbackRunner.js";
import { formatCue } from "../../apps/native-host/dist/agentBatcher.js";
import { evaluateAgentOutputQuality } from "../../apps/native-host/dist/qualityEval.js";

const source = [
  "[Music]",
  "Music",
  "(Applause)",
  "[Cheering] What a way to sign off!",
  "It's time to face the music.",
  "That's music to my ears.",
].map((text, i) => ({ id: i + 1, text, startMs: i * 3000, endMs: i * 3000 + 2900 }));
const config = scopeTranslation(loadHostConfig(), {
  engine: "api",
  mode: "learn",
  profile: "magpie",
  target: "zh-Hans",
  enhance: false,
});
const run = scheduleCaptions(createTranslationRunner(config, config.translation), undefined, 1, false);
const output = await run(source.map(formatCue).join("\n\n"));
console.log(JSON.stringify(output, null, 2));
assert.deepEqual(evaluateAgentOutputQuality(source, output), []);
assert.deepEqual(
  output.subtitles.map((s) => s.id),
  [1, 2, 3, 4, 5, 6],
);
assert.ok(output.subtitles.slice(0, 3).every((s) => !s.phraseIds.length));
for (const [cueId, pattern] of [
  [4, /sign off|what a way/i],
  [5, /face the music/i],
  [6, /music to (my|one's) ears/i],
]) {
  assert.ok(
    output.phrases.some((p) => p.cueId === cueId && pattern.test(p.phrase)),
    "Missing expression in cue " + cueId,
  );
}
