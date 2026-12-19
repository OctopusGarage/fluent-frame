import { expect, it } from "vitest";
import { parseSrt } from "@fluent-frame/shared";
import { formatCue } from "../src/agentBatcher.js";
import { scheduleCaptions } from "../src/playbackRunner.js";
import { expandLearning } from "../src/compactLearning.js";
import type { AgentBatchProgress, AgentRunner } from "../src/agentTypes.js";

const srt = Array.from({ length: 80 }, (_, i) =>
  formatCue({ id: i + 1, startMs: i * 1000, endMs: (i + 1) * 1000, text: "Good morning" }),
).join("\n\n");
const translate: AgentRunner = async (text) => ({
  translationOnly: true,
  phrases: [],
  subtitles: parseSrt(text).map(({ text, ...cue }) => ({ ...cue, english: text, chinese: "早上好", phraseIds: [] })),
});
it("dispatches the current cue first, follows seeks and saves sparse progress", async () => {
  const playback = { positionMs: 41000 };
  const calls: number[] = [];
  let saved: AgentBatchProgress | undefined;
  const run = scheduleCaptions(
    async (text) => {
      calls.push(parseSrt(text)[0]!.id);
      if (calls.length === 3) throw Error("offline");
      return translate(text);
    },
    playback,
    1,
    true,
  );
  await expect(
    run(srt, {
      onBatch(progress) {
        saved = progress;
        playback.positionMs = 6000;
      },
    }),
  ).rejects.toThrow("offline");
  expect(calls.slice(0, 2)).toEqual([42, 7]);
  const retried: number[] = [];
  const result = await scheduleCaptions(
    async (text) => {
      retried.push(...parseSrt(text).map((c) => c.id));
      return translate(text);
    },
    playback,
    2,
    true,
  )(srt, { resumeFrom: saved! });
  expect(retried).toHaveLength(78);
  expect(retried).not.toContain(42);
  expect(retried).not.toContain(7);
  expect(result.subtitles.map((s) => s.id)).toEqual(parseSrt(srt).map((s) => s.id));
});
it("serializes commits even with out-of-order completions", async () => {
  let active = 0,
    peak = 0,
    writing = false;
  const sizes: number[] = [];
  await scheduleCaptions(
    async (text) => {
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, text.startsWith("1\n") ? 20 : 1));
      active--;
      return translate(text);
    },
    { positionMs: 0 },
    2,
    true,
  )(srt, {
    async onBatch({ output }) {
      expect(writing).toBe(false);
      writing = true;
      await new Promise((r) => setTimeout(r, 1));
      sizes.push(output.subtitles.length);
      writing = false;
    },
  });
  expect(peak).toBe(2);
  expect(sizes[0]).toBe(20);
  expect(sizes.at(-1)).toBe(80);
});
it("drops late results after cancellation", async () => {
  const cursor = { positionMs: 0, cancelled: false };
  await expect(
    scheduleCaptions(
      async (text) => {
        cursor.cancelled = true;
        return translate(text);
      },
      cursor,
      1,
      true,
    )(srt, {
      onBatch() {
        throw Error("late commit");
      },
    }),
  ).rejects.toThrow("disconnected");
});
it("reconstructs IDs and source timing and rejects missing or reordered items", () => {
  const text = srt.split("\n\n")[4]!;
  const item = {
    id: 5,
    zh: "早上好",
    phrases: [
      { phrase: "Good morning", meaningZh: "早上好", explanationEn: "A morning greeting", difficulty: "basic" },
    ],
  };
  const out = expandLearning({ items: [item] }, text);
  expect(out.subtitles[0]).toMatchObject({ id: 5, startMs: 4000, english: "Good morning", phraseIds: ["p-5-0"] });
  expect(out.phrases[0]).toMatchObject({ cueId: 5, id: "p-5-0" });
  expect(() => expandLearning({ items: [{ ...item, id: 4 }] }, text)).toThrow();
  expect(() => expandLearning({ items: [] }, text)).toThrow();
});
