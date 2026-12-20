import { expect, it, vi } from "vitest";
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

it("keeps learning explanations visible across concurrent previews and later quick translations", async () => {
  const { processVideo } = await import("../src/processor.js");
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "ff-phrases-"));
  const text = srt.split("\n\n").slice(0, 2).join("\n\n");
  const seen: number[][] = [];
  try {
    const result = await processVideo("o3RPPjzciqo", "en", {
      cacheDir: dir,
      downloadCaptions: async () => text,
      async runAgent(_, opts) {
        for (const id of [2, 1]) {
          const output = expandLearning(
            {
              items: [
                {
                  id,
                  zh: "早安",
                  phrases: [
                    {
                      phrase: "Good morning",
                      meaningZh: "早安",
                      explanationEn: "A morning greeting",
                      difficulty: "basic",
                    },
                  ],
                },
              ],
            },
            text.split("\n\n")[id - 1]!,
          );
          await opts?.onPreview?.({ output, completedBatches: 1, totalBatches: 2 });
        }
        await opts?.onPreview?.({ output: await translate(text), completedBatches: 2, totalBatches: 2 });
        throw Error("Interrupted");
      },
      onEvent(event) {
        if (event.type === "partialResult") seen.push(event.result.phrases.map((p) => p.cueId));
      },
    });
    expect(seen).toEqual([[2], [1, 2], [1, 2]]);
    expect(result.mode).toBe("partialFallback");
    expect(result.result.subtitles[0]?.phraseIds).toEqual(["p-1-0"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("shrinks slow learning windows while keeping both workers available", async () => {
  const sizes: number[] = [];
  vi.useFakeTimers();
  try {
    const job = scheduleCaptions(
      async (text) => {
        const batch = parseSrt(text);
        sizes.push(batch.length);
        await new Promise((resolve) => setTimeout(resolve, 75000));
        return expandLearning(
          {
            items: batch.map(({ id }) => ({
              id,
              zh: "早上好",
              phrases: [
                {
                  phrase: "Good morning",
                  meaningZh: "早上好",
                  explanationEn: "A morning greeting",
                  difficulty: "basic",
                },
              ],
            })),
          },
          text,
        );
      },
      undefined,
      2,
      false,
    )(srt);
    await vi.advanceTimersByTimeAsync(75000);
    expect(sizes).toEqual([20, 20, 12, 12]);
    await vi.runAllTimersAsync();
    expect((await job).subtitles).toHaveLength(80);
    expect(sizes).toEqual([20, 20, 12, 12, 8, 8]);
  } finally {
    vi.useRealTimers();
  }
});

it("handles sound-only windows locally and keeps dialogue containing sound tags", async () => {
  const run = vi.fn(async (text: string) => expandLearning({ items: [{ id: 4, zh: "加油", phrases: [] }] }, text));
  const input = ["[Music]", "(SCREAMING)", "♪♪", "[cheering] Go!"].map((text, i) =>
    formatCue({ id: i + 1, startMs: i * 1000, endMs: i * 1000 + 1000, text }),
  );
  const schedule = scheduleCaptions(run, undefined, 2, false);
  expect((await schedule(input.slice(0, 3).join("\n\n"))).subtitles.map((s) => s.chinese)).toEqual([
    "[音乐]",
    "[尖叫声]",
    "[音乐]",
  ]);
  expect(run).not.toHaveBeenCalled();
  expect((await schedule(input.join("\n\n"))).subtitles.at(-1)?.chinese).toBe("加油");
  expect(run.mock.calls[0]?.[0]).toBe(input[3]);
});

it("keeps bare Music local and strips sound cards from previews and checkpoints without losing speech", async () => {
  const input = ["Music", "[music] Face the music."].map((text, i) =>
    formatCue({ id: i + 1, startMs: i * 1000, endMs: i * 1000 + 1000, text }),
  ).join("\n\n");
  const run: AgentRunner = async (text, options) => {
    expect(parseSrt(text).map(c => c.id)).toEqual([2]);
    const output = expandLearning({ items: [{ id: 2, zh: "承担后果。", phrases: [
      { phrase: "music", meaningZh: "音乐", difficulty: "basic", explanationEn: "Sound in the background." },
      { phrase: "face the music", meaningZh: "承担后果", difficulty: "useful", explanationEn: "Accept the consequences." },
    ] }] }, text);
    await options?.onPreview?.({ output, completedBatches: 1, totalBatches: 1 });
    return output;
  };
  const check = vi.fn(({ output }: AgentBatchProgress) => {
    expect(output.phrases.some(p => p.phrase === "music")).toBe(false);
    expect(output.subtitles.flatMap(c => c.phraseIds)).toEqual(output.phrases.map(p => p.id));
  });
  const output = await scheduleCaptions(run, { positionMs: 0 }, 1, false)(input, { onPreview: check, onBatch: check });
  expect(check).toHaveBeenCalledTimes(3);
  expect(output.subtitles.map(c => c.chinese)).toEqual(["音乐", "承担后果。"]);
  expect(output.phrases.map(p => p.phrase)).toEqual(["face the music"]);
});

it("passes read-only context across playback windows and skips sound labels", async () => {
  const input = ["One", "Two", "Three", "They know", "[Applause]", "the drill.", "Next scene"].map((text, i) =>
    formatCue({ id: i+1, startMs: i === 6 ? 60000 : i*1000, endMs: i === 6 ? 61000 : (i+1)*1000, text }),
  ).join("\n\n");
  const contexts: string[] = [];
  await scheduleCaptions(async (text, options) => {
    const cues = parseSrt(text);
    contexts.push(options!.contextFor!(cues));
    return expandLearning({ items: cues.map(({id})=>({id,zh:"译文",phrases:[]})) }, text);
  }, {positionMs:0}, 1, false)(input);
  expect(contexts[0]).toContain("the drill.");
  expect(contexts[0]).not.toMatch(/Applause|They know|Next scene/);
  expect(contexts[1]).toContain("They know");
  expect(contexts[2]).toBe("");
});

it("completes overlapping applause debris locally, preserving real spelling and short speech", async () => {
  const lines = ["[Applause]", "w", "[Applause]", "I", "a", "w", "Yes!"];
  const input = lines.map((text, i) => formatCue({
    id: i + 1, text, startMs: i * 1000, endMs: i * 1000 + (i === 1 ? 1400 : 950),
  })).join("\n\n");
  const requested: string[] = [];
  const output = await scheduleCaptions(async text => {
    const cues = parseSrt(text);
    requested.push(...cues.map(c => c.text));
    return expandLearning({ items: cues.map(c => ({ id: c.id, zh: "原声", phrases: [] })) }, text);
  }, undefined, 1, false)(input);
  expect(requested).toEqual(["I", "a", "w", "Yes!"]);
  expect(output.subtitles[1]).toMatchObject({ english: "w", chinese: "[听不清]", phraseIds: [] });
});

it("keeps nearby context for sparse retries and reaches past short fragments", async () => {
  const { learningContext } = await import("../src/learningContext.js");
  const cues = Array.from({ length: 40 }, (_, i) => ({
    id: i + 1, startMs: i * 1000, endMs: i * 1000 + 900, text: "word",
  }));
  const context = learningContext(cues);
  const ids = (indices: number[]) => {
    const rows: [number, string][] = JSON.parse(context(indices.map(i => cues[i]!)).split("\n")[1]!);
    return rows.map(([id]) => id);
  };
  expect(ids([6])).toEqual([1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13]);
  const sparse = ids([6, 18, 32]);
  expect(sparse).toHaveLength(12);
  expect(sparse).toEqual(expect.arrayContaining([6, 8, 18, 20, 32, 34]));
});

it("finishes a dangling preposition across sound labels but stops at a scene break", async () => {
  const { learningContext } = await import("../src/learningContext.js");
  const cues = ["He scores!", "His tenth this year", "and he has now scored", "a hundred goals for",
    "[Applause]", "City in the league"].map((text, i) => ({
    id: i + 1, startMs: i * 1000, endMs: i * 1000 + 950, text,
  }));
  const context = () => learningContext(cues)([cues[0]!]);
  expect(context()).toContain("City in the league");
  expect(context()).not.toContain("Applause");
  cues[5]!.startMs += 3700;
  cues[4]!.endMs += 3700;
  expect(context()).toContain("City in the league");
  cues[4]!.text = "[Music]";
  expect(context()).not.toContain("City in the league");
  cues[4]!.text = "[Applause]";
  cues[5]!.startMs += 1000;
  expect(context()).not.toContain("City in the league");
});

it("keeps the first interactive lecture request small without losing the next cue", async () => {
  const input = srt.replaceAll("Good morning", "Long lecture. ".repeat(12));
  const sizes: number[] = [];
  const output = await scheduleCaptions(async text => {
    sizes.push(parseSrt(text).length);
    return { ...await translate(text), translationOnly: false };
  }, { positionMs: 0 }, 2, false)(input);
  expect(sizes[0]).toBe(1);
  expect(sizes[1]).toBeGreaterThan(4);
  expect(output.subtitles.map(c => c.id)).toEqual(parseSrt(input).map(c => c.id));
});

it("normalizes compact cards with IPA and refuses missing or displaced fields", () => {
  const line = srt.split("\n\n")[0]!;
  const decode = (card: unknown[]) => expandLearning({ items: [{ id: 1, zh: "早上好", phrases: [card] }] }, line);
  const card = ["morning", "早晨", "Early in the day", "basic"];
  const pronunciation = { word: "morning", ipa: "ˈmɔrnɪŋ" };
  expect(decode([...card, { pronunciation }]).phrases[0]?.pronunciation).toEqual(pronunciation);
  expect(decode(card).phrases[0]?.difficulty).toBe("basic");
  expect(() => decode(card.slice(1))).toThrow(/invalid learning/);
  expect(() => decode([...card, "extra", "extra"])).toThrow(/invalid learning/);
});

it("does not promote a guessed domain or changed URL path into subtitles and cards", () => {
  const source = srt.split("\n\n")[0]!.replace("Good morning", "See example.org/info");
  const { subtitles, phrases } = expandLearning({ items: [{
    id: 1, en: "See example.org/info or example.org/buy", zh: "请访问invented.com/buy。",
    phrases: [["See", "查看", "Visit invented.com", "basic"]],
  }] }, source);
  expect(subtitles[0]).toMatchObject({
    english: "See example.org/info or [unverified URL]", chinese: "请访问[网址待核实]。", phraseIds: [],
  });
  expect(phrases).toEqual([]);
});

it("keeps quoted paths and removes guessed URLs and their card references in legacy output", () => {
  const source = srt.split("\n\n")[0]!.replace("Good morning", "Read example.org/start.");
  const card = {
    id: "safe", cueId: 1, phrase: "Read", meaningZh: "阅读",
    explanationEn: "Look at written information", difficulty: "basic",
  };
  const result = expandLearning({
    subtitles: [{ id: 1, startMs: 0, endMs: 1000, english: "Read example.org/start",
      chinese: "请读 example.org/other。", phraseIds: ["safe", "guessed"] }],
    phrases: [card, { ...card, id: "guessed", usageNotes: [
      { term: "read", question: "Where?", explanation: "Read example.org/other." },
    ] }],
  }, source);
  expect(result.phrases).toEqual([card]);
  expect(result.subtitles[0]).toMatchObject({
    english: "Read example.org/start", chinese: "请读 [网址待核实]。", phraseIds: ["safe"],
  });
});

it("does not turn uncertain annotations into learning cards", () => {
  const result = expandLearning({ items: [{ id: 1, zh: "早上好", phrases: [
    ["Good morning", "早上好", "A morning greeting", "basic"],
    ["morning", "[听不清]", "Unclear due to noise", "basic"],
  ] }] }, srt.split("\n\n")[0]!);
  expect(result.phrases.map(p => p.phrase)).toEqual(["Good morning"]);
  expect(result.subtitles[0]?.phraseIds).toEqual(["p-1-0"]);
});

it("keeps the translation when the only card has an underspecified gloss", () => {
  const result = expandLearning({ items: [{ id: 1, zh: "早上好", phrases: [
    ["Good morning", "早上好", "Morning greeting", "basic"],
  ] }] }, srt.split("\n\n")[0]!);
  expect(result.phrases).toEqual([]);
  expect(result.subtitles[0]).toMatchObject({ chinese: "早上好", phraseIds: [] });
});
