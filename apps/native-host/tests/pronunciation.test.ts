import { expect, it } from "vitest";
import { collectLearning, expandLearning } from "../src/compactLearning.js";

const cue = { id: 1, startMs: 0, endMs: 2000, text: "They found lead poisoning." };
const card = { phrase: "lead poisoning", meaningZh: "铅中毒", explanationEn: "Poisoning caused by lead.", difficulty: "useful" };
function item(pronunciation: unknown) {
  return { id: 1, zh: "他们发现了铅中毒。", phrases: [{ ...card, pronunciation }] };
}

it("keeps the contextual IPA on both streamed and completed cards", () => {
  const items = [item({ word: "Lead", ipa: "/lɛd/" })];
  const preview = collectLearning(items, [cue]);
  const result = expandLearning({ items }, "1\n00:00:00,000 --> 00:00:02,000\n" + cue.text);
  expect(result.phrases[0]?.pronunciation).toEqual({ word: "lead", ipa: "lɛd" });
  expect(preview.result).toEqual(result);
});

it("drops only the invalid hint without requesting a retry", () => {
  for (const hint of [null, [], { word: "led", ipa: "lɛd" }, { word: "lead", ipa: "中文" },
    { word: "lead", ipa: "<img>" }, { word: "lead", ipa: "lead" }, { word: "lead", ipa: "a".repeat(81) }]) {
    const { result, missing } = collectLearning([item(hint)], [cue]);
    expect(missing).toEqual([]);
    expect(result.phrases[0]).toMatchObject(card);
    expect(result.phrases[0]).not.toHaveProperty("pronunciation");
  }
});
