import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, expect, it, vi } from "vitest";
import { assertAgentOutput, parseTranslation, type Translation } from "@fluent-frame/shared";
import { loadHostConfig } from "../src/config.js";
import { scopeTranslation } from "../src/translationConfig.js";
import { createTranslationRunner } from "../src/translationRunner.js";
import { processVideo } from "../src/processor.js";
import { readCachedResult } from "../src/cache.js";
import { handleRequest } from "../src/hostRouter.js";
import { writeCachedCaptions } from "../src/captionCache.js";

const base = {
  ...loadHostConfig({ HOME: "/tmp/fixture" }),
  models: { default: { model: "local", baseUrl: "http://127.0.0.1:11434/v1" } },
};
const selection: Translation = { engine: "api", profile: "default", target: "zh-Hans", mode: "quick", enhance: false };
const srt = "1\n00:00:01,100 --> 00:00:02,200\nHello";
const videoId = "o3RPPjzciqo";
const mock = (translations: string[]) =>
  Response.json({ choices: [{ message: { content: JSON.stringify({ translations }) } }] });
function runner(settings: Partial<Translation> = {}) {
  const config = scopeTranslation(base, { ...selection, ...settings });
  return createTranslationRunner(config, config.translation!);
}
let dir = "";
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = "";
});

it("isolates providers, modes, models, targets and legacy results", () => {
  const scopes = [
    {},
    { mode: "learn" },
    { mode: "refine" },
    { target: "ja" },
    { engine: "apple" },
    { enhance: true },
  ].map((change) => scopeTranslation(base, { ...selection, ...change }));
  scopes.push(
    scopeTranslation({ ...base, models: { default: { ...base.models.default, model: "other" } } }, selection),
    base,
  );
  for (const key of ["cacheDir", "queueFile"] as const)
    expect(new Set(scopes.map((s) => s[key])).size).toBe(scopes.length);
  expect(() => parseTranslation({ ...selection, engine: "apple", mode: "learn" })).toThrow();
  expect(() => scopeTranslation(base, { ...selection, profile: "unknown" })).toThrow();
  expect(() =>
    scopeTranslation({ ...base, models: { default: { model: "external", baseUrl: "http://example.com" } } }, selection),
  ).toThrow();
});

it("routes scoped requests through the native host with no CLI and invalidates changed captions", async () => {
  dir = await mkdtemp(join(tmpdir(), "ff-wire-"));
  vi.stubEnv("HOME", dir);
  vi.stubEnv("FF_CACHE_DIR", dir);
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json([[["你好"]]]))
    .mockResolvedValueOnce(Response.json([[["再见"]]]));
  vi.stubGlobal("fetch", fetch);
  const request = { id: "test", type: "processVideo", videoId, captionLanguage: "en" };
  const wire = { type: "translateV1", id: "test", request, translation: { ...selection, engine: "google" } };
  await writeCachedCaptions(dir, videoId, "en", srt);
  const response = await handleRequest(wire);
  expect(response).toMatchObject({
    type: "result",
    result: { subtitles: [{ id: 1, startMs: 1100, endMs: 2200, chinese: "你好" }], phrases: [] },
  });
  await handleRequest(wire);
  expect(fetch).toHaveBeenCalledTimes(1);
  await writeCachedCaptions(dir, videoId, "en", srt.replace("Hello", "Bye"));
  expect(await handleRequest(wire)).toMatchObject({ result: { subtitles: [{ chinese: "再见" }] } });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(await handleRequest({ ...wire, translation: undefined })).toMatchObject({ id: "test", ok: false });
});

it("resumes a failed batch without treating plain translations as learning output", async () => {
  dir = await mkdtemp(join(tmpdir(), "ff-translate-"));
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(mock(Array(20).fill("你好")))
    .mockResolvedValueOnce(mock([]))
    .mockResolvedValueOnce(mock(["完成"]));
  vi.stubGlobal("fetch", fetch);
  const captions = Array.from({ length: 21 }, (_, i) => srt.replace(/^1/, String(i + 1))).join("\n\n");
  const process = () =>
    processVideo(videoId, "en", {
      cacheDir: dir,
      verifySource: true,
      readCachedCaptions: async () => captions,
      downloadCaptions: async () => captions,
      runAgent: runner(),
    });
  const partial = await process();
  expect(partial.mode).toBe("partialFallback");
  expect(() => assertAgentOutput(partial.result)).toThrow();
  expect(await readCachedResult(dir, videoId, "en")).toBeUndefined();
  const final = await process();
  expect(final.result.subtitles.at(-1)?.chinese).toBe("完成");
  expect(final.mode).toBe("generated");
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch.mock.calls[0]?.[0]).toBe("http://127.0.0.1:11434/v1/chat/completions");
});

it("sends Google Cloud credentials only in headers and never falls back on failure", async () => {
  vi.stubEnv("FF_GOOGLE_API_KEY", "fake-test-key");
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ data: { translations: [{ translatedText: "你好" }] } }))
    .mockResolvedValueOnce(new Response("secret", { status: 403 }));
  vi.stubGlobal("fetch", fetch);
  const run = runner({ engine: "cloud" });
  expect((await run(srt)).subtitles[0]?.chinese).toBe("你好");
  expect(fetch.mock.calls[0]?.[0]).not.toContain("fake-test-key");
  expect(fetch.mock.calls[0]?.[1].headers["X-Goog-Api-Key"]).toBe("fake-test-key");
  await expect(run(srt)).rejects.toThrow("HTTP 403");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("keeps a quick preview visible but uncached when enhancement fails", async () => {
  dir = await mkdtemp(join(tmpdir(), "ff-enhance-"));
  const preview = runner({ engine: "google" });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json([[["你好"]]])));
  const result = await processVideo(videoId, "en", {
    cacheDir: dir,
    downloadCaptions: async () => srt,
    runAgent: async (text, opts) => {
      await opts?.onPreview?.({ output: await preview(text), completedBatches: 1, totalBatches: 1 });
      throw Error("CLI unavailable");
    },
  });
  expect(result.mode).toBe("partialFallback");
  expect(result.result.subtitles[0]?.chinese).toBe("你好");
  expect(await readCachedResult(dir, videoId, "en")).toBeUndefined();
});

it("refines English while preserving original timings and validates learning output", async () => {
  const learning = {
    subtitles: [{ id: 1, english: "Hello!", chinese: "你好", phraseIds: ["p"], startMs: 1100, endMs: 2200 }],
    phrases: [
      { id: "p", cueId: 1, phrase: "Hello", meaningZh: "你好", explanationEn: "Greeting", difficulty: "basic" },
    ],
  };
  const reply = (value: unknown) => Response.json({ choices: [{ message: { content: JSON.stringify(value) } }] });
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(reply({ sources: ["Hello!"], translations: ["你好"] }))
      .mockResolvedValueOnce(reply(learning)),
  );
  expect((await runner({ mode: "refine" })(srt)).subtitles[0]).toMatchObject({
    english: "Hello!",
    startMs: 1100,
    endMs: 2200,
  });
  expect(await runner({ mode: "learn" })(srt)).toEqual(learning);
});

it("isolates remote and queue identities from changes to the selected provider", () => {
  const remote = {
    enabled: true,
    provider: "github",
    owner: "org",
    repo: "cache",
    branch: "main",
    basePath: "subtitles",
    writeEnabled: false,
  } as const;
  const config = scopeTranslation({ ...base, remoteCache: remote }, selection);
  expect(config.remoteCache).toMatchObject({ basePath: "subtitles/variants/" + config.translation!.key });
  expect(config.queueFile).toContain(config.translation!.key);
  expect(config.translation?.captions).toBe(base.cacheDir);
  expect(() => scopeTranslation(base, { ...selection, engine: "chrome" })).toThrow("YouTube tab");
});

it.runIf(process.platform === "darwin" && process.env.FF_TEST_APPLE === "1")(
  "translates a synthetic English cue through installed Apple packs",
  async () => {
    const result = await runner({ engine: "apple" })(srt);
    expect(result.subtitles[0]?.chinese).toMatch(/\p{Script=Han}/u);
  },
  95000,
);

it("decodes split SSE events and exposes a validated sentence before the final learning result", async () => {
  const config = scopeTranslation(
    { ...base, models: { default: { ...base.models.default, stream: true } } },
    { ...selection, mode: "learn" },
  );
  const items = [1, 2].map((id) => ({
    id,
    zh: '你好 "亲爱的" }',
    phrases: id === 1
      ? [["Hello", "你好", "A common greeting", "basic", { noteZh: "见面时用" }]]
      : [{ phrase: "Hello", meaningZh: "你好", explanationEn: "A common greeting", difficulty: "basic" }],
  }));
  const json = JSON.stringify({ items });
  const wire =
    Array.from(json)
      .map((content) => "data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\r\n\r\n")
      .join("") + "data: [DONE]\n";
  const bytes = new TextEncoder().encode(wire);
  const fetch = vi.fn(
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            for (let i = 0; i < bytes.length; i += 17) controller.enqueue(bytes.slice(i, i + 17));
            controller.close();
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      ),
  );
  vi.stubGlobal("fetch", fetch);
  const seen: number[] = [];
  const result = await createTranslationRunner(config, config.translation!)(srt + "\n\n" + srt.replace(/^1/, "2"), {
    onPreview(progress) {
      seen.push(progress.output.subtitles.length);
    },
  });
  expect(seen).toEqual([1]);
  expect(result.subtitles).toHaveLength(2);
  expect(result.subtitles[0]?.chinese).toBe(items[0]?.zh);
  expect(result.phrases[0]).toMatchObject({ phrase: "Hello", noteZh: "见面时用" });
  expect(result.phrases[1]).toMatchObject({ phrase: "Hello", difficulty: "basic" });
});

it("runs separate model profiles concurrently and reuses quick translation after learning fails", async () => {
  const { runVideoProcessingPipeline } = await import("../src/videoProcessingPipeline.js");
  dir = await mkdtemp(join(tmpdir(), "ff-layers-"));
  const config = scopeTranslation(
    { ...base, cacheDir: dir, models: { ...base.models, study: { ...base.models.default, model: "study" } } },
    { ...selection, enhance: true, learningProfile: "study" },
  );
  await writeCachedCaptions(dir, videoId, "en", srt);
  const calls: string[] = [];
  let ready = false;
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal("fetch", async (_: unknown, init: RequestInit) => {
    const name = JSON.parse(String(init.body)).model;
    calls.push(name);
    if (name === "local") {
      release();
      return mock(["快译"]);
    }
    await barrier;
    if (!ready) return new Response("", { status: 403 });
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              items: [
                {
                  id: 1,
                  zh: "你好",
                  phrases: [
                    { phrase: "Hello", meaningZh: "你好", explanationEn: "A common greeting", difficulty: "basic" },
                  ],
                },
              ],
            }),
          },
        },
      ],
    });
  });
  const run = () => runVideoProcessingPipeline(config, { videoId, captionLanguage: "en" });
  expect(await run()).toMatchObject({ mode: "partialFallback", result: { subtitles: [{ chinese: "快译" }] } });
  ready = true;
  expect(await run()).toMatchObject({ mode: "generated", result: { subtitles: [{ chinese: "你好" }] } });
  expect(await run()).toMatchObject({ mode: "cache" });
  expect(calls.filter((x) => x === "local")).toHaveLength(1);
  expect(calls.filter((x) => x === "study")).toHaveLength(2);
});

it("recovers only invalid IDs, preserving good captions, local sounds and original timing across restarts", async () => {
  const { scheduleCaptions } = await import("../src/playbackRunner.js");
  dir = await mkdtemp(join(tmpdir(), "ff-recover-"));
  const text = ["[music]", "Hello", "No", "Hello again", "Go", "[cheering]", "More"]
    .map((line, i) => srt.replace(/^1/, String(i + 1)).replace("Hello", line))
    .join("\n\n");
  const requests: number[][] = [];
  const run = async () => {
    return processVideo(videoId, "en", {
      cacheDir: dir,
      cueProgress: true,
      downloadCaptions: async () => text,
      runAgent: scheduleCaptions(runner({ mode: "learn" }), { positionMs: 0 }, 1, false),
    });
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_, opts) => {
      const prompt = JSON.parse(opts.body).messages[0].content;
      expect(prompt).not.toMatch(/\[music\]|\[cheering\]/);
      const ids = Array.from(String(prompt).matchAll(/^(\d+)\n00:/gm), (m) => Number(m[1]));
      requests.push(ids);
      const items = [...ids]
        .reverse()
        .map((id) => ({ id: String(id), en: "", zh: id === 3 && requests.length <= 2 ? (requests.length === 1 ? "。" : "") : "你好", phrases: [] }));
      return Response.json({ choices: [{ message: { content: JSON.stringify({ items }) } }] });
    }),
  );
  const partial = await run();
  expect(partial.mode).toBe("partialFallback");
  expect(partial.fallbackReason).toBe("Learning captions pending: 1/7");
  expect(partial.result.subtitles.map((s) => s.chinese)).toEqual([
    "[音乐]",
    "你好",
    "",
    "你好",
    "你好",
    "[欢呼声]",
    "你好",
  ]);
  expect(requests).toEqual([[2, 3, 4, 5], [3], [7]]);
  const final = await run();
  expect(final.mode).toBe("generated");
  expect(final.result.subtitles[2]).toMatchObject({ id: 3, english: "No", chinese: "你好", startMs: 1100 });
  expect(requests).toEqual([[2, 3, 4, 5], [3], [7], [3]]);
  expect((await run()).cacheHit).toBe(true);
  expect(requests).toHaveLength(4);
});

it("keeps validated rows when a targeted retry hits an HTTP error", async () => {
  const { scheduleCaptions } = await import("../src/playbackRunner.js");
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        choices: [{ message: { content: JSON.stringify({ items: [{ id: 1, zh: "你好", phrases: [] }] }) } }],
      }),
    )
    .mockResolvedValueOnce(new Response("", { status: 403 }));
  vi.stubGlobal("fetch", fetch);
  const saved: number[] = [];
  await expect(
    scheduleCaptions(
      runner({ mode: "learn" }),
      { positionMs: 0 },
      1,
      false,
    )(srt + "\n\n" + srt.replace(/^1/, "2"), {
      onBatch({ output }) {
        saved.push(...output.subtitles.map((c) => c.id));
      },
    }),
  ).rejects.toThrow("403");
  expect(saved).toEqual([1]);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("continues an SSE stream past a duplicate ID and retries just the ambiguous cue", async () => {
  const config = scopeTranslation(
    { ...base, models: { default: { ...base.models.default, stream: true } } },
    { ...selection, mode: "learn" },
  );
  const wire = (ids: number[]) =>
    new Response(
      "data: " +
        JSON.stringify({
          choices: [
            { delta: { content: JSON.stringify({ items: ids.map((id) => ({ id, zh: "你好", phrases: [] })) }) } },
          ],
        }) +
        "\n\n",
      { headers: { "Content-Type": "text/event-stream" } },
    );
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(wire([1, 1, 2, 3, 4]))
    .mockResolvedValueOnce(wire([1]));
  vi.stubGlobal("fetch", fetch);
  const seen: number[][] = [];
  const input = [1, 2, 3, 4].map((id) => srt.replace(/^1/, String(id))).join("\n\n");
  const output = await createTranslationRunner(config, config.translation!)(input, {
    onPreview({ output }) {
      seen.push(output.subtitles.map((s) => s.id));
    },
  });
  expect(seen).toContainEqual([2]);
  expect(output.subtitles.map((c) => c.id)).toEqual([1, 2, 3, 4]);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetch.mock.calls[1]![1].body).messages[0].content).not.toContain("2\n00:");
});
