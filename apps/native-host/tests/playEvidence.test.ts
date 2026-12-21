import { expect, it, vi } from "vitest";
import { aliasIndex, parsePlays, playEvidence, substitutionHints } from "../src/playEvidence.js";
import { buildVideoHints, type VideoReference } from "../src/videoContext.js";
import { reviewNames } from "../src/nameReview.js";
const cue = (text: string, id: number) => ({ id, text, startMs: id * 1000, endMs: id * 1000 + 950 });
const names = [
  { name: "Noni Madueke", zh: "马杜埃凯" },
  { name: "Mason Mount" },
  { name: "Ben White" },
  { name: "Bryan Mbeumo" },
];
const play = { anchors: ["Looking to rip", "his shoulder"], fact: "Mount pulls back Madueke" };
const team: VideoReference = { names, events: [], sport: "football", plays: parsePlays([play], names) };
const lines = [cue("Ad looking to rip around Mason Mount", 1), cue("who had a hand on his shoulder", 2)];
it("links adjacent cues across batch boundaries without spilling the action onto other plays", () => {
  const other = cue("White crosses", 3);
  const hints = buildVideoHints([...lines, other], { reference: team });
  expect(hints([lines[0]!])).toContain(play.fact);
  expect(hints([lines[1]!])).toContain(play.fact);
  expect(hints([other])).not.toContain(play.fact);
  for (const rows of [[...lines, ...lines], lines.slice().reverse(), [lines[0]!, cue("his shoulder", 30)]]) {
    expect(playEvidence(rows, team.plays).size).toBe(0);
  }
});
it("rejects unknown participants, weak clues, nested anchors and markup", () => {
  for (const bad of [
    { fact: "Unknown takes a shot" },
    { anchors: ["White", "white"] },
    { anchors: ["goal", "goal kick"] },
    { fact: "<b>White</b>" },
    { anchors: ["a", "ball"] },
  ]) {
    expect(parsePlays([{ ...play, ...bad }], names)).toEqual([]);
  }
});
function output(cues: ReturnType<typeof cue>[], words: string[]) {
  return {
    phrases: [],
    subtitles: cues.map((c, i) => ({
      ...c,
      english: words[i]!,
      chinese: i === 0 ? "“Ad”（转写存疑）带球" : "马杜埃凯",
      phraseIds: [],
    })),
  };
}
it("uses later, independent resolutions for fragments without treating ordinary adjectives as names", async () => {
  const cues = [...lines, cue("Madu passes", 4), cue("Madwe shoots", 5)];
  const o = output(cues, [...lines.map((c) => c.text), "Madueke passes", "Madueke shoots"]);
  const find = aliasIndex(cues, o, team);
  expect(find("Ad", lines[0]!.text, []).size).toBe(1);
  expect(find("Mad", "I am Mad at you", []).size).toBe(0);
  const ask = vi.fn(async (prompt: string) => {
    expect(prompt).toContain(play.fact);
    expect(prompt).toContain("Madwe shoots");
    return { confirmed: [{ id: 1, zh: "马杜埃凯" }] };
  });
  const checked = await reviewNames(o, cues, team, ask);
  expect(checked.subtitles[0]?.english).toBe("Madueke looking to rip around Mason Mount");
  expect(checked.subtitles[0]?.chinese).toBe("马杜埃凯带球");
  expect(checked.subtitles[1]).toBe(o.subtitles[1]);
});
it("requires corroboration for split names, rejects conflicting votes and duplicate surnames", () => {
  const rows = ["First", "Burmo", "Bombo", "Bombo"].map(cue);
  const o = output(rows, ["First", "Mbeumo", "Mbeumo", "Mbeumo"]);
  const find = aliasIndex(rows, o, team);
  expect(find("a burbo", "Here's a burbo again", []).size).toBe(1);
  expect(find("a burbo", "a burbo", []).size).toBe(0);
  expect(find("Bombo", "Bombo", []).size).toBe(1);
  o.subtitles[3]!.english = "White";
  expect(aliasIndex(rows, o, team)("Bombo", "Bombo", []).size).toBe(0);
  expect(
    aliasIndex(rows, o, { ...team, names: [...names, { name: "Another Mbeumo" }] })("Burmo", "Burmo", []).size,
  ).toBe(0);
});
it("guards substitutions with explicit match minutes, excluding replay and replacement minute", () => {
  const ref = { ...team, changes: [{ minute: 66, incoming: "Youri Tielemans", outgoing: "Andrey Santos" }] };
  expect(substitutionHints([cue("In the 60th minute", 500)], ref)).toEqual([[500, 60, ["tielemans"]]]);
  expect(substitutionHints([cue("70 minutes gone", 1)], ref)).toEqual([[1, 70, ["santos"]]]);
  for (const line of [
    "Earlier in the 60th minute",
    "Replay in the 67th minute",
    "66 minutes played",
    "Tielemans shoots",
  ]) {
    expect(substitutionHints([cue(line, 4200)], ref)).toEqual([]);
  }
});
