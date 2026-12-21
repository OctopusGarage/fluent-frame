// Opt-in Magpie test. No YouTube access, browser state or real library writes.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatCue } from "../../apps/native-host/dist/agentBatcher.js";
import { writeCachedCaptions } from "../../apps/native-host/dist/captionCache.js";
import { loadHostConfig } from "../../apps/native-host/dist/config.js";
import { scopeTranslation } from "../../apps/native-host/dist/translationConfig.js";
import { runVideoProcessingPipeline } from "../../apps/native-host/dist/videoProcessingPipeline.js";
import { evaluateAgentOutputQuality } from "../../apps/native-host/dist/qualityEval.js";

const videoId = "roster-eval";
const cues = [
  "Gimmear picks out the striker.",
  "Kimmeish.",
  "White crosses and Hincapié heads it home!",
  "Solis hits the post.",
  "And Gimme",
  "A corner comes in. And Gimme with a",
  "header just wide.",
  "Gimme a break.",
  "The visitors are wearing white.",
  "Give me the ball.",
].map((text, i) => ({ id: i + 1, text, startMs: i * 2200, endMs: i * 2200 + 2000 }));
const root = await mkdtemp(join(tmpdir(), "ff-roster-"));
try {
  const config = scopeTranslation(
    {
      ...loadHostConfig(),
      dataDir: root,
      cacheDir: join(root, "cache"),
      remoteCache: { enabled: false },
    },
    { engine: "api", profile: "magpie", target: "zh-Hans", mode: "learn", enhance: false },
  );
  assert.equal(new URL(config.translation.model.baseUrl).origin, "http://127.0.0.1:3425");
  assert.match(config.translation.model.model, /^codex\//);
  await mkdir(join(root, "references"));
  await writeFile(
    join(root, "references", videoId + ".json"),
    JSON.stringify({
      version: 1,
      videoId,
      sport: "football",
      names: [
        { name: "Bruno Guimarães", zh: "吉马良斯" },
        { name: "Bruno Fernandes" },
        { name: "Piero Hincapié" },
        { name: "Christos Tzolis" },
        { name: "Ben White" },
      ],
    }),
  );
  await writeCachedCaptions(config.translation.captions, videoId, "en", cues.map(formatCue).join("\n\n"));
  const start = performance.now();
  const { mode, result } = await runVideoProcessingPipeline(config, {
    videoId,
    captionLanguage: "en",
    title: "Football highlights",
  });
  assert.equal(mode, "generated");
  assert.deepEqual(evaluateAgentOutputQuality(cues, result), []);
  const lines = result.subtitles;
  for (const i of [0, 1, 4, 5]) {
    assert.match(lines[i].english, /Guimar[ãa]es/i);
    assert.match(lines[i].chinese, /吉马良斯/);
    assert.doesNotMatch(lines[i].chinese, /存疑/);
  }
  assert.match(lines[2].english, /Hincapi[eé]/i);
  assert.match(lines[3].english, /Tzolis/i);
  for (const i of [7, 8, 9]) {
    assert.doesNotMatch(lines[i].english + " " + lines[i].chinese, /Guimar|吉马|怀特|存疑/i);
  }
  assert.match(lines[8].chinese, /白/);
  console.log("Roster corrections and ordinary-speech controls passed in", Math.round(performance.now() - start), "ms");
} finally {
  await rm(root, { recursive: true, force: true });
}
