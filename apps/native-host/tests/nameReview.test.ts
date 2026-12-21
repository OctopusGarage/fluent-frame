import { expect, it, vi } from "vitest";
import { reviewNames } from "../src/nameReview.js";
import { supplement } from "../src/rosterHints.js";
import type { VideoReference } from "../src/videoContext.js";

const team: VideoReference = {
  sport: "football",
  names: [{ name: "Andrey Santos" }, { name: "Ben White" }],
  events: [],
};
function sample(raw = "Santos") {
  const cue = { id: 47, startMs: 100, endMs: 500, text: raw + " passes." };
  const subtitle = { ...cue, english: cue.text, chinese: "“" + raw + "”（转写存疑）传球。", phraseIds: [] };
  return { cue, output: { subtitles: [subtitle], phrases: [] } };
}
it("only edits confirmed name spans and preserves timing and the original", async () => {
  const { cue, output } = sample();
  const ask = vi.fn(async () => ({ confirmed: [{ id: 47, zh: "桑托斯", english: "Rewrite everything" }] }));
  const reviewed = await reviewNames(output, [cue], team, ask);
  expect(ask).toHaveBeenCalledOnce();
  expect(reviewed.subtitles[0]).toEqual({ ...output.subtitles[0], chinese: "桑托斯传球。" });
  expect(output.subtitles[0]?.chinese).toContain("转写存疑");
});
it("ignores abstentions, unrelated IDs, markup and malformed responses", async () => {
  const { cue, output } = sample();
  for (const response of [
    {},
    null,
    { confirmed: [] },
    { confirmed: [{ id: 49, zh: "桑托斯" }] },
    { confirmed: [{ id: 47, zh: "<img>" }] },
  ]) {
    expect(await reviewNames(output, [cue], team, async () => response)).toEqual(output);
  }
});
it("never calls a model for common words, duplicate surnames, unknown names or non-sports", async () => {
  const ask = vi.fn();
  for (const word of ["White", "Unknown", "Santos"]) {
    const { cue, output } = sample(word);
    await reviewNames(output, [cue], { ...team, names: [...team.names, { name: "Another Santos" }] }, ask);
    await reviewNames(output, [cue], { names: team.names, events: [] }, ask);
  }
  expect(ask).not.toHaveBeenCalled();
});
it("fills only unique surnames and respects conflicting sports", () => {
  const local: VideoReference = { sport: "football", names: [{ name: "Santos", zh: "桑托斯" }], events: [] };
  expect(supplement(local, team).names[0]).toEqual({ name: "Andrey Santos", zh: "桑托斯" });
  expect(supplement(local, { ...team, sport: "basketball" })).toBe(local);
  const ambiguous = { ...team, names: [...team.names, { name: "Other Santos" }] };
  expect(supplement(local, ambiguous).names[0]).toEqual(local.names[0]);
});
it("limits loose surname matches to possessive cues and preserves unrelated learning cards", async () => {
  const { cue, output } = sample("Godard");
  const reference: VideoReference = {
    sport: "football",
    names: [{ name: "Martin Ødegaard", zh: "厄德高" }],
    events: [],
  };
  const ask = vi.fn(async () => ({ confirmed: [{ id: 47, zh: "厄德高" }] }));
  await reviewNames(output, [cue], reference, ask);
  expect(ask).not.toHaveBeenCalled();
  const entry = { ...output.subtitles[0]!, english: "Godard's ball in.", phraseIds: ["p1"] };
  const card = {
    id: "p1",
    cueId: 47,
    phrase: "ball in",
    meaningZh: "传入禁区",
    explanationEn: "A cross.",
    difficulty: "useful" as const,
  };
  const reviewed = await reviewNames(
    { subtitles: [entry], phrases: [card] },
    [{ ...cue, text: entry.english }],
    reference,
    ask,
  );
  expect(reviewed.subtitles[0]?.english).toBe("Ødegaard's ball in.");
  expect(reviewed.subtitles[0]?.chinese).toBe("厄德高传球。");
  expect(reviewed.phrases).toEqual([card]);
  const blocked = await reviewNames(
    { subtitles: [entry], phrases: [{ ...card, phrase: "Godard's ball" }] },
    [{ ...cue, text: entry.english }],
    reference,
    ask,
  );
  expect(blocked.subtitles[0]).toEqual(entry);
  expect(ask).toHaveBeenCalledOnce();
});

it.each(["「Santos」（转写存疑）", '"Santos" (转写存疑)'])("reviews alternate quotation styles %s", async (text) => {
  const { cue, output } = sample();
  output.subtitles[0]!.chinese = text + "传球。";
  const checked = await reviewNames(output, [cue], team, async () => ({ confirmed: [{ id: 47, zh: "桑托斯" }] }));
  expect(checked.subtitles[0]!.chinese).toBe("桑托斯传球。");
});
