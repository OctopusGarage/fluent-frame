// Explicit, paid-provider check using only synthetic study material.
import assert from "node:assert/strict";
import { createTranslationRunner } from "../../apps/native-host/dist/translationRunner.js";
import { scopeTranslation } from "../../apps/native-host/dist/translationConfig.js";
import { loadHostConfig } from "../../apps/native-host/dist/config.js";
import { formatCue } from "../../apps/native-host/dist/agentBatcher.js";

const samples = [
  "Good morning, everyone.",
  "See you tomorrow.",
  "The engineer backed up the files.",
  "Let's reschedule the meeting for Friday.",
  "You know the drill.",
  "His clinical finishing won the match.",
];
const config = scopeTranslation(loadHostConfig(), {
  engine: "api",
  mode: "learn",
  profile: "magpie",
  target: "zh-Hans",
  enhance: false,
});
const text = samples
  .map((text, i) => formatCue({ id: i + 1, text, startMs: i * 3000, endMs: i * 3000 + 2800 }))
  .join("\n\n");
const output = await createTranslationRunner(config, config.translation)(text);
console.log(
  JSON.stringify(
    output.phrases.map(({ cueId, phrase, difficulty, meaningZh }) => ({ cueId, phrase, difficulty, meaningZh })),
  ),
);
assert.equal(output.subtitles.length, samples.length);
assert.ok(output.phrases.filter((p) => p.cueId <= 2).every((p) => p.difficulty === "basic"));
assert.ok(output.phrases.some((p) => [3, 4].includes(p.cueId) && p.difficulty === "useful"));
for (const term of ["know the drill", "clinical finishing"]) {
  assert.ok(
    output.phrases.some((p) => p.phrase.toLowerCase().includes(term) && p.difficulty === "advanced"),
    term,
  );
}
