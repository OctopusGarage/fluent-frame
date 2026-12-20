import assert from "node:assert/strict";

// Broad US fixture readings. Normalize notation, but keep primary stress and
// distinguish the noun and verb even though both are dictionary entries.
const readings = [
  [7, "lead", /^ˈ?l[ɛe]d$/u],
  [8, "lead", /^ˈ?lid$/u],
  [9, "entrepreneur", /^ɑntrəprəˈn(?:ɝ|ʊr)$/u],
  [10, "psychological", /^saɪkəˈlɑdʒɪkəl$/u],
];

export function checkLevels(phrases, ipa) {
  for (const [id, level, term] of [
    [1, "basic", /good morning/i],
    [2, "basic", /see you tomorrow/i],
    [3, "useful", /back(?:ed)? up/i],
    [4, "useful", /reschedule/i],
    [5, "advanced", /know the drill/i],
    [6, "advanced", /clinical finishing/i],
  ]) {
    const cards = phrases.filter(p => p.cueId === id);
    assert.ok(cards.some(p => p.difficulty === level && term.test(p.phrase)), `Cue ${id} needs ${level} ${term}`);
    if (level === "basic") {
      assert.ok(cards.every(p => p.difficulty === level), "Greeting classified above basic");
      if (ipa) assert.ok(cards.every(p => !p.pronunciation), "Unexpected IPA on a greeting");
    }
  }
  if (!ipa) return;
  for (const [id, word, pattern] of readings) {
    const hints = phrases.filter(p => p.cueId === id && p.pronunciation?.word.toLowerCase() === word);
    assert.ok(hints.length, `Missing ${word} IPA at cue ${id}`);
    for (const { pronunciation } of hints) {
      const normalized = pronunciation.ipa.replace(/[ˌː.͡]/gu, "").replaceAll("ɹ", "r").replaceAll("ɜr", "ɝ");
      assert.match(normalized, pattern, `Unexpected ${word} reading at cue ${id}: ${pronunciation.ipa}`);
    }
  }
}
