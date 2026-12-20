import { applyCaptionUpdate, captionEncoder } from "../src/captionUpdates.js";
import { expect, it } from "vitest";
import {
  parseHostResponse,
  type HostResponse,
  type LearningSubtitleResult,
} from "../src/index.js";

const base: LearningSubtitleResult = {
  videoId: "o3RPPjzciqo",
  workflowVersion: "1",
  generatedAt: new Date(0).toISOString(),
  sourceLanguage: "en",
  subtitles: Array.from({ length: 2935 }, (_, i) => ({
    id: i + 1,
    startMs: i * 3000,
    endMs: i * 3000 + 3000,
    english: "Good morning",
    chinese: "",
    phraseIds: [],
  })),
  phrases: [],
};
const frame = (result: LearningSubtitleResult): Extract<HostResponse, { type: "partialResult" }> => ({
  id: "test",
  type: "partialResult",
  ok: true,
  result,
  completedBatches: 1,
  totalBatches: 2935,
});
const withPhrase: LearningSubtitleResult = {
  ...base,
  subtitles: base.subtitles.map((c) => (c.id === 2401 ? { ...c, chinese: "早上好", phraseIds: ["p"] } : c)),
  phrases: [
    {
      id: "p",
      cueId: 2401,
      phrase: "Good morning",
      meaningZh: "早上好",
      explanationEn: "A morning greeting",
      difficulty: "basic",
    },
  ],
};
it("transmits only the changed cue, updates its notes, then removes them without losing timing", () => {
  const encode = captionEncoder();
  let snapshot = applyCaptionUpdate(undefined, encode(frame(base))!);
  expect(encode(frame(base))).toBeUndefined();
  for (const result of [
    withPhrase,
    { ...withPhrase, phrases: withPhrase.phrases.map((p) => ({ ...p, noteZh: "问候语" })) },
    base,
  ]) {
    const delta = encode(frame(result))!;
    expect(delta.delta).toBe(true);
    expect(delta.result.subtitles.map((c) => c.id)).toEqual([2401]);
    expect(JSON.stringify(delta).length).toBeLessThan(JSON.stringify(result).length / 100);
    const decoded = parseHostResponse("test", JSON.parse(JSON.stringify(delta)));
    if (decoded.type !== "partialResult") throw Error("Expected partial frame");
    snapshot = applyCaptionUpdate(snapshot, decoded);
    expect(snapshot).toEqual(result);
  }
});
it("starts each connection with a snapshot and rejects orphan or mismatched updates", () => {
  const encode = captionEncoder();
  expect(encode(frame(base))?.delta).toBeUndefined();
  const delta = encode(frame(withPhrase))!;
  expect(() => applyCaptionUpdate(undefined, delta)).toThrow("snapshot");
  expect(() => applyCaptionUpdate({ ...base, videoId: "dQw4w9WgXcQ" }, delta)).toThrow("snapshot");
  expect(() => applyCaptionUpdate({ ...base, subtitles: [] }, delta)).toThrow("Unknown");
  const retimed = { ...base, subtitles: base.subtitles.map((c) => ({ ...c, endMs: c.endMs + 1 })) };
  expect(() => applyCaptionUpdate(retimed, delta)).toThrow("timing");
  expect(encode(frame(retimed))?.delta).toBeUndefined();
});

it("resets the snapshot across workflow and language changes", () => {
  const encode = captionEncoder();
  encode(frame(base));
  const changed = { ...base, workflowVersion: "2" };
  expect(encode(frame(changed))).toEqual(frame(changed));
  const translated = { ...changed, sourceLanguage: "fr" };
  expect(encode(frame(translated))).toEqual(frame(translated));
});
