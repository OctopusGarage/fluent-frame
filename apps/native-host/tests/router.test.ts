import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WORKFLOW_VERSION, type LearningSubtitleResult } from "@fluent-frame/shared";
import { readCachedResult, writeCachedResult } from "../src/cache.js";
import { handleRequest } from "../src/index.js";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  vi.unstubAllGlobals();
});

describe("handleRequest", () => {
  it("returns status", async () => {
    await expect(handleRequest({ id: "1", type: "getStatus" })).resolves.toMatchObject({
      id: "1",
      ok: true,
      type: "status",
      installed: true,
    });
  });

  it("writes structured request lifecycle logs", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ff-router-logs-"));
    const previousLogFile = process.env.FF_LOG_FILE;
    process.env.FF_LOG_FILE = join(dir, "native-host.log");

    try {
      await expect(handleRequest({ id: "log1", type: "getStatus" })).resolves.toMatchObject({
        id: "log1",
        ok: true,
        type: "status",
      });
      const events = (await readFile(process.env.FF_LOG_FILE, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as { event: string; requestId: string });
      expect(events).toEqual([
        expect.objectContaining({ event: "request.started", requestId: "log1" }),
        expect.objectContaining({ event: "request.completed", requestId: "log1" }),
      ]);
    } finally {
      if (previousLogFile === undefined) {
        delete process.env.FF_LOG_FILE;
      } else {
        process.env.FF_LOG_FILE = previousLogFile;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("returns native host health", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ff-router-health-"));
    const previousYtDlpPath = process.env.FF_YTDLP_PATH;
    const previousCodexPath = process.env.FF_CODEX_PATH;
    const previousClaudePath = process.env.FF_CLAUDE_PATH;
    const ytDlpPath = join(dir, "yt-dlp");
    const codexPath = join(dir, "codex");
    await writeFile(ytDlpPath, "#!/bin/sh\n", "utf8");
    await writeFile(codexPath, "#!/bin/sh\n", "utf8");
    await chmod(ytDlpPath, 0o755);
    await chmod(codexPath, 0o755);
    process.env.FF_YTDLP_PATH = ytDlpPath;
    process.env.FF_CODEX_PATH = codexPath;
    process.env.FF_CLAUDE_PATH = join(dir, "missing-claude");

    try {
      await expect(handleRequest({ id: "health1", type: "healthCheck" })).resolves.toMatchObject({
        id: "health1",
        ok: true,
        type: "health",
        health: {
          agent: "codex",
          ytDlpPath,
          codexPath,
          checks: {
            ytDlp: true,
            codex: true,
            claude: false,
          },
        },
      });
    } finally {
      if (previousYtDlpPath === undefined) {
        delete process.env.FF_YTDLP_PATH;
      } else {
        process.env.FF_YTDLP_PATH = previousYtDlpPath;
      }
      if (previousCodexPath === undefined) {
        delete process.env.FF_CODEX_PATH;
      } else {
        process.env.FF_CODEX_PATH = previousCodexPath;
      }
      if (previousClaudePath === undefined) {
        delete process.env.FF_CLAUDE_PATH;
      } else {
        process.env.FF_CLAUDE_PATH = previousClaudePath;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("treats configured executable names as literal health-check values", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ff-router-health-literal-"));
    const previousEnv = { ...process.env };
    const previousCwd = process.cwd();
    process.chdir(dir);
    process.env.FF_YTDLP_PATH = "missing-yt-dlp; touch ff-health-injected";
    process.env.FF_CODEX_PATH = "missing-codex";
    process.env.FF_CLAUDE_PATH = "missing-claude";

    try {
      await expect(handleRequest({ id: "health-literal-1", type: "healthCheck" })).resolves.toMatchObject({
        id: "health-literal-1",
        ok: true,
        type: "health",
        health: {
          ytDlpPath: "missing-yt-dlp; touch ff-health-injected",
          checks: {
            ytDlp: false,
          },
        },
      });
      await expect(readFile(join(dir, "ff-health-injected"), "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      process.chdir(previousCwd);
      process.env = previousEnv;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("requires explicitly configured executable paths to be executable", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ff-router-health-executable-"));
    const previousEnv = { ...process.env };
    const ytDlpPath = join(dir, "yt-dlp");
    await writeFile(ytDlpPath, "#!/bin/sh\n", "utf8");
    await chmod(ytDlpPath, 0o644);
    process.env.FF_YTDLP_PATH = ytDlpPath;
    process.env.FF_CODEX_PATH = join(dir, "missing-codex");
    process.env.FF_CLAUDE_PATH = join(dir, "missing-claude");

    try {
      await expect(handleRequest({ id: "health-executable-1", type: "healthCheck" })).resolves.toMatchObject({
        id: "health-executable-1",
        ok: true,
        type: "health",
        health: {
          ytDlpPath,
          checks: {
            ytDlp: false,
          },
        },
      });
    } finally {
      process.env = previousEnv;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reports remote cache health without exposing the configured token", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ff-router-health-remote-"));
    const previousEnv = { ...process.env };
    process.env.HOME = dir;
    process.env.FF_REMOTE_CACHE_PROVIDER = "github";
    process.env.FF_REMOTE_CACHE_OWNER = "octo";
    process.env.FF_REMOTE_CACHE_REPO = "fluent-frame-cache";
    process.env.FF_REMOTE_CACHE_BRANCH = "main";
    process.env.FF_REMOTE_CACHE_BASE_PATH = "/data/youtube/";
    process.env.FF_REMOTE_CACHE_WRITE_ENABLED = "true";
    process.env.FF_REMOTE_CACHE_TOKEN_ENV = "FF_TEST_GITHUB_TOKEN";
    process.env.FF_TEST_GITHUB_TOKEN = "secret-token";
    process.env.FF_YTDLP_PATH = join(dir, "missing-yt-dlp");
    process.env.FF_CODEX_PATH = join(dir, "missing-codex");
    process.env.FF_CLAUDE_PATH = join(dir, "missing-claude");

    try {
      const response = await handleRequest({ id: "health-remote-1", type: "healthCheck" });

      expect(response).toMatchObject({
        id: "health-remote-1",
        ok: true,
        type: "health",
        health: {
          remoteCache: {
            enabled: true,
            provider: "github",
            owner: "octo",
            repo: "fluent-frame-cache",
            branch: "main",
            basePath: "data/youtube",
            writeEnabled: true,
            tokenConfigured: true,
          },
        },
      });
      expect(JSON.stringify(response)).not.toContain("secret-token");
      if (response.ok && response.type === "health") {
        expect(response.health.remoteCache).not.toHaveProperty("token");
      }
    } finally {
      process.env = previousEnv;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects invalid input", async () => {
    await expect(handleRequest({ id: "1", type: "shell" })).resolves.toEqual({
      id: "unknown",
      ok: false,
      type: "error",
      code: "BAD_REQUEST",
      message: "Unsupported host request type",
    });
  });

  it("returns request-scoped cache errors", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ff-router-cache-"));
    const previousCacheDir = process.env.FF_CACHE_DIR;
    process.env.FF_CACHE_DIR = dir;

    try {
      const path = join(dir, "dQw4w9WgXcQ", "en", WORKFLOW_VERSION, "result.json");
      await mkdir(join(path, ".."), { recursive: true });
      await writeFile(path, "{", "utf8");

      await expect(
        handleRequest({ id: "cache1", type: "getCachedVideo", videoId: "dQw4w9WgXcQ", captionLanguage: "en" }),
      ).resolves.toEqual({
        id: "cache1",
        ok: false,
        type: "error",
        code: "CACHE_ERROR",
        message: "Invalid cached subtitle result",
      });
    } finally {
      if (previousCacheDir === undefined) {
        delete process.env.FF_CACHE_DIR;
      } else {
        process.env.FF_CACHE_DIR = previousCacheDir;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("clears cached video results through the native host", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ff-router-cache-clear-"));
    const previousCacheDir = process.env.FF_CACHE_DIR;
    process.env.FF_CACHE_DIR = dir;
    const cachedResult: LearningSubtitleResult = {
      videoId: "dQw4w9WgXcQ",
      sourceLanguage: "en",
      workflowVersion: WORKFLOW_VERSION,
      generatedAt: "2026-07-21T00:00:00.000Z",
      subtitles: [{ id: 1, startMs: 0, endMs: 1000, english: "Cached sentence.", chinese: "缓存句子。", phraseIds: ["p1"] }],
      phrases: [{ id: "p1", cueId: 1, phrase: "cached sentence", meaningZh: "缓存句子", explanationEn: "A cached result.", difficulty: "basic" }],
    };

    try {
      await writeCachedResult(dir, cachedResult);
      await expect(
        handleRequest({ id: "cache-clear-1", type: "clearVideoCache", videoId: "dQw4w9WgXcQ", captionLanguage: "en" }),
      ).resolves.toEqual({
        id: "cache-clear-1",
        ok: true,
        type: "cacheCleared",
      });
      await expect(readCachedResult(dir, "dQw4w9WgXcQ", "en")).resolves.toBeUndefined();
    } finally {
      if (previousCacheDir === undefined) {
        delete process.env.FF_CACHE_DIR;
      } else {
        process.env.FF_CACHE_DIR = previousCacheDir;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("lists cached videos and marks a cached video watched through the native host", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ff-router-cache-library-"));
    const previousCacheDir = process.env.FF_CACHE_DIR;
    process.env.FF_CACHE_DIR = dir;
    const cachedResult: LearningSubtitleResult = {
      videoId: "dQw4w9WgXcQ",
      sourceLanguage: "en",
      workflowVersion: WORKFLOW_VERSION,
      generatedAt: "2026-07-21T00:00:00.000Z",
      subtitles: [{ id: 1, startMs: 0, endMs: 1000, english: "Cached sentence.", chinese: "缓存句子。", phraseIds: ["p1"] }],
      phrases: [{ id: "p1", cueId: 1, phrase: "cached sentence", meaningZh: "缓存句子", explanationEn: "A cached result.", difficulty: "basic" }],
    };

    try {
      await writeCachedResult(dir, cachedResult);
      await expect(
        handleRequest({ id: "watch-cache-1", type: "markCachedVideoWatched", videoId: "dQw4w9WgXcQ", captionLanguage: "en" }),
      ).resolves.toEqual({
        id: "watch-cache-1",
        ok: true,
        type: "cachedVideoWatched",
      });
      await expect(handleRequest({ id: "library1", type: "listCachedVideos" })).resolves.toMatchObject({
        id: "library1",
        ok: true,
        type: "cachedVideos",
        videos: [
          {
            videoId: "dQw4w9WgXcQ",
            captionLanguage: "en",
            subtitleCount: 1,
            phraseCount: 1,
          },
        ],
      });
    } finally {
      if (previousCacheDir === undefined) {
        delete process.env.FF_CACHE_DIR;
      } else {
        process.env.FF_CACHE_DIR = previousCacheDir;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("returns request-scoped notes errors for corrupted notes files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ff-router-notes-invalid-"));
    const previousNotesFile = process.env.FF_NOTES_FILE;
    process.env.FF_NOTES_FILE = join(dir, ".fluent-frame", "notes.json");

    try {
      await mkdir(join(dir, ".fluent-frame"), { recursive: true });
      await writeFile(process.env.FF_NOTES_FILE, "{", "utf8");

      await expect(handleRequest({ id: "notes-invalid-1", type: "getPersonalNotes" })).resolves.toEqual({
        id: "notes-invalid-1",
        ok: false,
        type: "error",
        code: "NOTES_ERROR",
        message: "Invalid personal notes file",
      });
    } finally {
      if (previousNotesFile === undefined) {
        delete process.env.FF_NOTES_FILE;
      } else {
        process.env.FF_NOTES_FILE = previousNotesFile;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reads and writes personal notes through the native host", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ff-router-notes-"));
    const previousNotesFile = process.env.FF_NOTES_FILE;
    process.env.FF_NOTES_FILE = join(dir, ".fluent-frame", "notes.json");
    const note = {
      id: "dQw4w9WgXcQ:1:p1",
      videoId: "dQw4w9WgXcQ",
      cueId: 1,
      startMs: 1200,
      sentenceEnglish: "Nice pass.",
      sentenceChinese: "传得漂亮。",
      phrase: "nice pass",
      meaningZh: "传得漂亮",
      explanationEn: "A good pass.",
      savedAt: "2026-07-19T00:00:00.000Z",
    };

    try {
      await expect(handleRequest({ id: "notes1", type: "getPersonalNotes" })).resolves.toEqual({
        id: "notes1",
        ok: true,
        type: "personalNotes",
        notes: [],
      });
      await expect(handleRequest({ id: "notes2", type: "savePersonalNotes", notes: [note] })).resolves.toEqual({
        id: "notes2",
        ok: true,
        type: "personalNotesSaved",
      });
      await expect(handleRequest({ id: "notes3", type: "getPersonalNotes" })).resolves.toEqual({
        id: "notes3",
        ok: true,
        type: "personalNotes",
        notes: [note],
      });
    } finally {
      if (previousNotesFile === undefined) {
        delete process.env.FF_NOTES_FILE;
      } else {
        process.env.FF_NOTES_FILE = previousNotesFile;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("handles queue requests through the native host", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ff-router-queue-"));
    const previousCacheDir = process.env.FF_CACHE_DIR;
    const previousQueueFile = process.env.FF_QUEUE_FILE;
    const previousYtDlpPath = process.env.FF_YTDLP_PATH;
    const cacheDir = join(dir, "cache");
    const queueFile = join(dir, "queue", "jobs.json");
    const ytDlpPath = join(dir, "fake-yt-dlp.mjs");
    process.env.FF_CACHE_DIR = cacheDir;
    process.env.FF_QUEUE_FILE = queueFile;
    process.env.FF_YTDLP_PATH = ytDlpPath;
    const cachedResult: LearningSubtitleResult = {
      videoId: "dQw4w9WgXcQ",
      sourceLanguage: "en",
      workflowVersion: WORKFLOW_VERSION,
      generatedAt: "2026-07-21T00:00:00.000Z",
      subtitles: [{ id: 1, startMs: 0, endMs: 1000, english: "Nice pass.", chinese: "传得漂亮。", phraseIds: ["p1"] }],
      phrases: [{ id: "p1", cueId: 1, phrase: "nice pass", meaningZh: "传得漂亮", explanationEn: "A good pass.", difficulty: "basic" }],
    };

    try {
      await writeFile(
        ytDlpPath,
        `#!/usr/bin/env node
console.log("Never Gonna Give You Up");
`,
        "utf8",
      );
      await chmod(ytDlpPath, 0o755);
      await writeCachedResult(cacheDir, cachedResult);
      const enqueued = await handleRequest({
        id: "queue1",
        type: "enqueueVideo",
        videoId: "dQw4w9WgXcQ",
        captionLanguage: "en",
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      });
      expect(enqueued).toMatchObject({
        id: "queue1",
        ok: true,
        type: "queueJob",
        message: "Already ready",
        job: { videoId: "dQw4w9WgXcQ", status: "done", title: "Never Gonna Give You Up" },
      });
      await expect(handleRequest({ id: "queue2", type: "getQueue" })).resolves.toMatchObject({
        id: "queue2",
        ok: true,
        type: "queue",
        queue: { jobs: [expect.objectContaining({ status: "done", title: "Never Gonna Give You Up" })] },
      });
      await expect(handleRequest({
        id: "queue-retry-1",
        type: "retryQueueJob",
        jobId: `dQw4w9WgXcQ:en:${WORKFLOW_VERSION}`,
      })).resolves.toMatchObject({
        id: "queue-retry-1",
        ok: true,
        type: "queueJob",
        message: "Already ready",
        job: { status: "done", title: "Never Gonna Give You Up" },
      });
      await expect(handleRequest({
        id: "queue3",
        type: "removeQueueJob",
        jobId: `dQw4w9WgXcQ:en:${WORKFLOW_VERSION}`,
      })).resolves.toEqual({
        id: "queue3",
        ok: true,
        type: "queue",
        queue: { paused: false, jobs: [] },
      });
    } finally {
      if (previousCacheDir === undefined) {
        delete process.env.FF_CACHE_DIR;
      } else {
        process.env.FF_CACHE_DIR = previousCacheDir;
      }
      if (previousQueueFile === undefined) {
        delete process.env.FF_QUEUE_FILE;
      } else {
        process.env.FF_QUEUE_FILE = previousQueueFile;
      }
      if (previousYtDlpPath === undefined) {
        delete process.env.FF_YTDLP_PATH;
      } else {
        process.env.FF_YTDLP_PATH = previousYtDlpPath;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("returns request-scoped processing errors when yt-dlp is missing", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ff-router-process-"));
    const previousCacheDir = process.env.FF_CACHE_DIR;
    const previousYtDlpPath = process.env.FF_YTDLP_PATH;
    process.env.FF_CACHE_DIR = dir;
    const ytDlpPath = join(dir, "missing-yt-dlp");
    process.env.FF_YTDLP_PATH = ytDlpPath;

    try {
      await expect(
        handleRequest({ id: "process1", type: "processVideo", videoId: "dQw4w9WgXcQ", captionLanguage: "en" }),
      ).resolves.toMatchObject({
        id: "process1",
        ok: false,
        type: "error",
        code: "PROCESSING_ERROR",
        message: `yt-dlp not found at ${ytDlpPath}`,
      });
    } finally {
      if (previousCacheDir === undefined) {
        delete process.env.FF_CACHE_DIR;
      } else {
        process.env.FF_CACHE_DIR = previousCacheDir;
      }
      if (previousYtDlpPath === undefined) {
        delete process.env.FF_YTDLP_PATH;
      } else {
        process.env.FF_YTDLP_PATH = previousYtDlpPath;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("returns source subtitles when Codex is missing but captions download succeeds", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ff-router-codex-"));
    const previousCacheDir = process.env.FF_CACHE_DIR;
    const previousYtDlpPath = process.env.FF_YTDLP_PATH;
    const previousCodexPath = process.env.FF_CODEX_PATH;
    const ytDlpPath = join(dir, "fake-yt-dlp.mjs");
    const codexPath = join(dir, "missing-codex");
    await writeFile(
      ytDlpPath,
      `#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { join } from "node:path";
writeFileSync(join(process.cwd(), "dQw4w9WgXcQ.en.srt"), "1\\n00:00:00,000 --> 00:00:01,000\\nSource subtitle.\\n");
`,
      "utf8",
    );
    await chmod(ytDlpPath, 0o755);
    process.env.FF_CACHE_DIR = dir;
    process.env.FF_YTDLP_PATH = ytDlpPath;
    process.env.FF_CODEX_PATH = codexPath;

    try {
      await expect(
        handleRequest({ id: "process2", type: "processVideo", videoId: "dQw4w9WgXcQ", captionLanguage: "en" }),
      ).resolves.toMatchObject({
        id: "process2",
        ok: true,
        type: "result",
        result: {
          subtitles: [{ id: 1, english: "Source subtitle.", chinese: "", phraseIds: [] }],
          phrases: [],
        },
      });
    } finally {
      if (previousCacheDir === undefined) {
        delete process.env.FF_CACHE_DIR;
      } else {
        process.env.FF_CACHE_DIR = previousCacheDir;
      }
      if (previousYtDlpPath === undefined) {
        delete process.env.FF_YTDLP_PATH;
      } else {
        process.env.FF_YTDLP_PATH = previousYtDlpPath;
      }
      if (previousCodexPath === undefined) {
        delete process.env.FF_CODEX_PATH;
      } else {
        process.env.FF_CODEX_PATH = previousCodexPath;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("marks an enqueued video ready when GitHub remote cache already has the result", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ff-router-remote-cache-"));
    const cacheDir = join(dir, "cache");
    const queueFile = join(dir, "queue", "jobs.json");
    const remoteResult: LearningSubtitleResult = {
      videoId: "dQw4w9WgXcQ",
      sourceLanguage: "en",
      workflowVersion: WORKFLOW_VERSION,
      generatedAt: "2026-07-21T00:00:00.000Z",
      subtitles: [
        {
          id: 1,
          startMs: 0,
          endMs: 1000,
          english: "Remote queue sentence.",
          chinese: "远程队列句子。",
          phraseIds: ["p1"],
        },
      ],
      phrases: [
        {
          id: "p1",
          cueId: 1,
          phrase: "remote queue sentence",
          meaningZh: "远程队列句子",
          explanationEn: "A queue result loaded from GitHub cache.",
          difficulty: "basic",
        },
      ],
    };
    await mkdir(join(dir, ".fluent-frame"), { recursive: true });
    await writeFile(join(dir, ".fluent-frame", "config.json"), JSON.stringify({
      remoteCache: {
        enabled: true,
        provider: "github",
        owner: "octo",
        repo: "cache",
        branch: "main",
        basePath: "data/youtube",
        writeEnabled: false,
      },
    }), "utf8");
    process.env.HOME = dir;
    process.env.FF_CACHE_DIR = cacheDir;
    process.env.FF_QUEUE_FILE = queueFile;
    process.env.FF_LOG_FILE = join(dir, "native-host.log");
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({
      content: Buffer.from(JSON.stringify(remoteResult), "utf8").toString("base64"),
      encoding: "base64",
      sha: "remote-sha",
    })));

    try {
      await expect(handleRequest({
        id: "queue-remote-1",
        type: "enqueueVideo",
        videoId: "dQw4w9WgXcQ",
        captionLanguage: "en",
        title: "Remote cached video",
      })).resolves.toMatchObject({
        id: "queue-remote-1",
        ok: true,
        type: "queueJob",
        message: "Already ready",
        job: {
          status: "done",
          title: "Remote cached video",
        },
      });
      await expect(readCachedResult(cacheDir, "dQw4w9WgXcQ", "en")).resolves.toEqual(remoteResult);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

it("applies exact local reviews on cache and playback reads without modifying the stored result", async () => {
  const home = await mkdtemp(join(tmpdir(), "ff-review-"));
  const cache = join(home, "cache");
  process.env.HOME = home;
  process.env.FF_CACHE_DIR = cache;
  const videoId = "dQw4w9WgXcQ";
  const cue = { id: 7, startMs: 100, endMs: 900, english: "Good morning", chinese: "早", phraseIds: ["p"] };
  const original: LearningSubtitleResult = {
    videoId, sourceLanguage: "en", workflowVersion: WORKFLOW_VERSION, generatedAt: new Date().toISOString(),
    subtitles: [cue],
    phrases: [{ id: "p", cueId: 7, phrase: "Good morning", meaningZh: "早", explanationEn: "A morning greeting", difficulty: "basic" }],
  };
  try {
    const folder = join(home, ".fluent-frame", "reviews");
    await mkdir(folder, { recursive: true });
    const path = join(folder, videoId + ".json");
    await writeCachedResult(cache, original);
    const load = (type = "getCachedVideo") => handleRequest({ id: "review", type, videoId, captionLanguage: "en" });
    const edit = { startMs: 100, endMs: 900, english: cue.english, field: "chinese", before: "早", after: "早上好" };
    const save = (edits: unknown[]) => writeFile(path, JSON.stringify({ version: 1, videoId, edits }));
    await save([edit, { ...edit, field: "meaningZh", phrase: "Good morning", after: "早安" }]);
    for (const type of ["getCachedVideo", "processVideo"]) {
      expect(await load(type)).toMatchObject({ type: "result", result: {
        subtitles: [{ chinese: "早上好" }], phrases: [{ meaningZh: "早安" }],
      } });
    }
    expect(await readCachedResult(cache, videoId, "en")).toEqual(original);
    for (const edits of [[{ ...edit, before: "新" }], [{ ...edit, endMs: 901 }],
      [{ ...edit, english: "Other" }], [edit, edit], [{ ...edit, field: "id" }]]) {
      await save(edits);
      expect(await load()).toMatchObject({ result: original });
    }
    await writeFile(path, "{");
    expect(await load()).toMatchObject({ result: original });
    await rm(path);
    expect(await load()).toMatchObject({ result: original });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
