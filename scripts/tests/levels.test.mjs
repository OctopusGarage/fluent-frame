import assert from "node:assert/strict";
import test from "node:test";
import { checkLevels } from "../evals/check-levels.mjs";

const levels = ["basic", "basic", "useful", "useful", "advanced", "advanced"];
const core = ["Good morning", "See you tomorrow", "backed up", "reschedule", "know the drill", "clinical finishing"]
  .map((phrase, i) => ({ cueId: i + 1, phrase, difficulty: levels[i] }));
const readings = [
  ["lead", "lɛd"], ["lead", "liːd"], ["entrepreneur", "ˌɑːntɹəpɹəˈnɝː"], ["psychological", "ˌsaɪ.kəˈlɑ.dʒɪ.kəl"],
].map(([word, ipa], i) => ({ cueId: i + 7, phrase: word, pronunciation: { word, ipa } }));

test("level checks require each anchor in its own cue", () => {
  checkLevels(core, false);
  for (const card of core) assert.throws(() => checkLevels(core.filter(p => p !== card), false), /Cue/);
  assert.throws(() => checkLevels([...core.slice(1), { ...core[0], phrase: "everyone" }], false), /Cue 1/);
});

test("IPA checks tolerate notation differences but reject wrong stress, wrong senses and missing hints", () => {
  const all = [...core, ...readings];
  checkLevels(all, true);
  for (const card of readings) assert.throws(() => checkLevels(all.filter(p => p !== card), true), /Missing/);
  for (const [index, ipa] of [[0, "lid"], [1, "lɛd"], [2, "ˈɑntrəprənɝ"], [3, "saɪkəˈlɑdʒəkəl"]]) {
    const card = readings[index];
    const wrong = { ...card, pronunciation: { ...card.pronunciation, ipa } };
    assert.throws(() => checkLevels([...all, wrong], true), /Unexpected/);
  }
  assert.throws(() => checkLevels([...all, { ...core[0], pronunciation: { word: "good", ipa: "gʊd" } }], true), /greeting/);
});
