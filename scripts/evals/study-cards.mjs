// Offline replay of local lesson JSON. Never print user subtitle text.
import { readFile } from "node:fs/promises";
import { assertLearningSubtitleResult } from "../../packages/shared/dist/index.js";
import { learningExample } from "../../packages/shared/dist/learningSpan.js";
import { withoutSoundCards } from "../../packages/shared/dist/soundLabels.js";
import { consistentLevels, groupCards } from "../../apps/extension/src/learningGroups.ts";
import { pronunciationHint } from "../../apps/extension/src/pronunciation.ts";

const files = process.argv.slice(2);
if (!files.length) throw Error("Provide one or more learning result JSON files.");
for (const path of files) {
  const data = JSON.parse(await readFile(path, "utf8"));
  const lesson = data.o ?? data;
  assertLearningSubtitleResult(lesson);
  const { subtitles, phrases } = withoutSoundCards(lesson);
  const indices = new Map(subtitles.map((cue, i) => [cue.id, i]));
  const unmatched = [], approximate = [];
  for (const p of phrases) {
    const example = learningExample(subtitles, indices.get(p.cueId), p.phrase);
    if (!example) unmatched.push(p);
    else if (example.approximate) approximate.push(p.cueId);
  }
  const groups = groupCards(consistentLevels(phrases));
  const hints = groups.filter(([p]) => pronunciationHint(p.phrase, p.pronunciation));
  console.log(JSON.stringify({
    video: lesson.videoId,
    cards: phrases.length,
    grouped: phrases.length - groups.length,
    hints: hints.length,
    approximateCueIds: approximate,
    unmatchedCueIds: unmatched.map(p => p.cueId),
  }));
  if (unmatched.length) process.exitCode = 1;
}
