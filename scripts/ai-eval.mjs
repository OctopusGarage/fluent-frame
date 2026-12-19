#!/usr/bin/env node
import { createTranslationRunner } from "../apps/native-host/dist/translationRunner.js";
import { scopeTranslation } from "../apps/native-host/dist/translationConfig.js";
import { loadHostConfig } from "../apps/native-host/dist/config.js";
import { scheduleCaptions } from "../apps/native-host/dist/playbackRunner.js";
import { expandLearning } from "../apps/native-host/dist/compactLearning.js";
import { spawn } from "node:child_process";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { assertAgentOutput } from "../packages/shared/dist/index.js";
import { parseSrt } from "../packages/shared/dist/subtitles.js";
import { evaluateAgentOutputQuality } from "../apps/native-host/dist/qualityEval.js";

const sampleSrt = `1
00:00:00,000 --> 00:00:02,000
Today I gonna show you how to pick up the main idea.

2
00:00:02,000 --> 00:00:04,000
You don't need catch every single word.

3
00:00:04,000 --> 00:00:07,000
Let's get the ball rolling with a quick demo.

4
00:00:07,000 --> 00:00:10,000
If the server goes down, fall back to the local cache.

5
00:00:10,000 --> 00:00:13,000
That workaround costs an arm and a leg.

6
00:00:13,000 --> 00:00:16,000
What a way to sign off!
`;

function run(command, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { ...options, stdio: ["pipe", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      reject(new Error(stderr.trim() || `${command} exited with ${code}`));
    });
    if (options.stdin) {
      child.stdin.end(options.stdin);
    }
  });
}

async function fileExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function assertEvalOutput(value) {
  const failures = [];
  try {
    assertAgentOutput(value);
  } catch {
    return ["Output is not a JSON object"];
  }
  if (!Array.isArray(value.subtitles) || value.subtitles.length !== 6) {
    failures.push("Expected exactly six subtitle objects");
  }
  if (!Array.isArray(value.phrases) || value.phrases.length < 2) {
    failures.push("Expected at least two phrase explanations");
  }
  return [...failures, ...evaluateAgentOutputQuality(parseSrt(sampleSrt), value)];
}

async function main() {
  const start = performance.now();
  const engine = process.env.FF_EVAL_ENGINE;
  if (engine) {
    if (!["api", "apple", "codex"].includes(engine)) throw Error("Unknown evaluation engine");
    const plain = engine === "apple";
    const config = scopeTranslation(loadHostConfig(), {
      engine,
      mode: plain ? "quick" : "learn",
      profile: process.env.FF_EVAL_PROFILE || "default",
      target: "zh-Hans",
      enhance: false,
    });
    const runner = scheduleCaptions(
      createTranslationRunner(config, config.translation),
      { positionMs: 0 },
      engine === "api" ? 2 : 1,
      plain,
    );
    let first;
    const record = ({ output }) => {
      if (output.subtitles.some((c) => c.id === 1 && c.chinese)) first ??= Math.round(performance.now() - start);
    };
    const output = await runner(sampleSrt, { onPreview: record, onBatch: record });
    const errors = plain
      ? output.subtitles.filter((c) => !/[一-鿿]/.test(c.chinese)).map((c) => String(c.id))
      : assertEvalOutput(output);
    if (errors.length) throw Error(errors.join("\n"));
    console.log({
      engine,
      firstMs: first,
      totalMs: Math.round(performance.now() - start),
      cues: output.subtitles.length,
      phrases: output.phrases.length,
    });
    return;
  }
  const codexPath = process.env.FF_CODEX_PATH ?? "codex";
  const promptPath = resolve("apps/native-host/prompts/youtube-learning-subtitles.md");
  if (!(await fileExists(promptPath))) {
    throw new Error(`Prompt template not found at ${promptPath}`);
  }

  const promptTemplate = await readFile(promptPath, "utf8");
  const workDir = await mkdtemp(join(tmpdir(), "ff-ai-eval-"));
  const outputPath = join(workDir, "last-message.json");
  const prompt = `${promptTemplate}

This is an eval. Return JSON only. Preserve exactly six cues and timings.

<SRT_INPUT>
${sampleSrt}
</SRT_INPUT>
`;

  try {
    await run(
      codexPath,
      [
        "exec",
        "--json",
        "--output-last-message",
        outputPath,
        "--cd",
        workDir,
        "--skip-git-repo-check",
        "--sandbox",
        "read-only",
        "--ignore-rules",
      ],
      { stdin: prompt },
    );

    const rawOutput = await readFile(outputPath, "utf8");
    let parsed;
    try {
      parsed = expandLearning(JSON.parse(rawOutput), sampleSrt);
    } catch {
      throw new Error(`Codex did not return valid JSON:\n${rawOutput}`);
    }

    const failures = assertEvalOutput(parsed);
    if (failures.length > 0) {
      throw new Error(`AI eval failed:\n- ${failures.join("\n- ")}\n\nOutput:\n${JSON.stringify(parsed, null, 2)}`);
    }

    console.log(
      "AI eval passed",
      Math.round(performance.now() - start),
      "ms",
      Buffer.byteLength(rawOutput),
      "output bytes",
    );
    console.log(`Subtitles: ${parsed.subtitles.length}`);
    console.log(`Phrases: ${parsed.phrases.length}`);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
