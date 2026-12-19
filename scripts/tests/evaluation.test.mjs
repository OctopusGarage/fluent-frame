import { before, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

before(() => {
  // CI runs script coverage before the full workspace build.
  const build = spawnSync("pnpm", ["--filter", "@fluent-frame/native-host...", "build"], {
    encoding: "utf8",
    timeout: 60000,
  });
  assert.equal(build.status, 0, build.stderr + build.stdout);
});

function evaluate(file, env = {}) {
  return spawnSync(process.execPath, ["scripts/" + file + ".mjs"], {
    encoding: "utf8",
    timeout: 30000,
    env: { PATH: process.env.PATH, NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE, ...env },
  });
}

test("synthetic scheduling benchmark checks cold and warm playback with both worker counts", () => {
  const run = evaluate("playback-eval");
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /workers: 1/);
  assert.match(run.stdout, /workers: 2/);
  assert.match(run.stdout, /cacheMs:/);
});

test("AI eval accepts valid compact results through both runners and rejects corrupt or untranslated output", async () => {
  const home = await mkdtemp(join(tmpdir(), "ff-eval-test-"));
  try {
    const fake = join(home, "codex");
    await writeFile(
      fake,
      `#!/usr/bin/env node
const fs=require("node:fs");
const prompt=fs.readFileSync(0,"utf8").split("<SRT_INPUT>").at(-1);
const items=Array.from(prompt.matchAll(/^([0-9]+)$/gm),match=>({
 id:Number(match[1]),en:"Corrected English text",zh:process.env.INVALID==="language"?"English":"正确译文",
 phrases:[{phrase:"pick up",meaningZh:"学会",explanationEn:"Learn a new skill",difficulty:"useful"}]
}));
fs.writeFileSync(process.argv[process.argv.indexOf("--output-last-message")+1],process.env.INVALID==="json"?"{":JSON.stringify({items}));
`,
      { mode: 0o755 },
    );
    const env = { HOME: home, FF_CODEX_PATH: fake };
    const whole = evaluate("ai-eval", env);
    assert.equal(whole.status, 0, whole.stderr);
    assert.match(whole.stdout, /Subtitles: 6/);
    const scheduled = evaluate("ai-eval", { ...env, FF_EVAL_ENGINE: "codex" });
    assert.equal(scheduled.status, 0, scheduled.stderr);
    assert.match(scheduled.stdout, /firstMs:/);
    for (const INVALID of ["json", "language"]) {
      const failed = evaluate("ai-eval", { ...env, INVALID });
      assert.equal(failed.status, 1);
      assert.match(failed.stderr, INVALID === "json" ? /valid JSON/ : /missing Chinese/);
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
