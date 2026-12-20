// Opt-in only. The child processes send synthetic fixtures to the local profile.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { loadHostConfig } from "../../apps/native-host/dist/config.js";
import { scopeTranslation } from "../../apps/native-host/dist/translationConfig.js";

delete process.env.OPENAI_API_KEY;
const { translation } = scopeTranslation(loadHostConfig(), {
  engine: "api", profile: "magpie", target: "zh-Hans", mode: "learn", enhance: false,
});
assert.equal(new URL(translation.model.baseUrl).origin, "http://127.0.0.1:3425");
assert.match(translation.model.model, /^codex\//);
const failures = [];
for (const [file, ...args] of [
  ["ai-eval"], ["evals/levels", "--ipa"], ["evals/sound-labels"], ["evals/lesson"], ["playback-eval"],
]) {
  console.log("Running", file);
  const result = spawnSync(process.execPath, ["scripts/" + file + ".mjs", ...args], {
    stdio: "inherit",
    env: { ...process.env, FF_EVAL_ENGINE: "api", FF_EVAL_PROFILE: "magpie" },
  });
  if (result.status !== 0) failures.push(file);
}
assert.deepEqual(failures, [], "Some Magpie or playback checks failed: " + failures.join(", "));
