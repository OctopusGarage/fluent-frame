import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { lookup } from "../src/offlineDictionary.js";
import { enrich, requestedWords } from "../src/studyPronunciation.js";

const lines = gunzipSync(readFileSync("dictionary/us.gz")).toString().trimEnd().split("\n");
const card = (phrase: string) => ({ id:"p", cueId:1, phrase, meaningZh:"释义", explanationEn:"Meaning", difficulty:"useful" as const });

it("looks up only complete words and leaves ambiguous readings to the model", () => {
  expect(lines.length).toBeGreaterThan(100000);
  expect(lookup(lines, "yacht")).toBe("jɑt");
  expect(lookup(lines, "yach")).toBe("");
  expect(lookup(lines, "lead")).toBe("");
  const hint = { ...card("lead the team"), pronunciation:{word:"lead",ipa:"liːd"} };
  expect(enrich(hint, new Map([["lead","bogusdata"]]),true)).toBe(hint);
  const broken = { ...card("psychological impact"), pronunciation:{word:"psychological",ipa:"i"} };
  const dict = new Map([["psychological",lookup(lines,"psychological")]]);
  expect(enrich(broken,dict,false).pronunciation?.ipa).toContain("lɑdʒ");
});

it("checks difficult spelling and stress on old cards without rewriting cache data", () => {
  const phrases = ["psychological impact", "sail a yacht", "climb up", "knight in armor", "an island",
    "a plumber", "campaign trail", "the colonel", "a subpoena", "a sword", "a castle", "through it",
    "good morning", "see you tomorrow", "a nice pass", "watching", "basketball", "the goalkeeper",
    "happy birthday", "everyone", "people", "team spirit", "read it", "lead the team"];
  const cards = phrases.map(card);
  expect(requestedWords(cards,false).size).toBe(0);
  const dict = new Map([...requestedWords(cards,true)].map(w => [w,lookup(lines,w)]));
  for (const [i,c] of cards.entries()) {
    expect(!!enrich(c,dict,true).pronunciation,c.phrase).toBe(i < 12);
    expect(enrich(c,dict,false)).toBe(c);
    expect(c).not.toHaveProperty("pronunciation");
  }
});

// AI-labelled acceptance examples. Keep the difficult and control sets separate
// from the dictionary generation inputs. No claim of independent human review.
it("measures word selection on sports and interview examples", async () => {
  const { pronunciationHint } = await import("../src/pronunciation.js");
  const hard = [
    "exquisite", "audacious", "composure", "phenomenal", "honorary", "integrity", "league",
    "apostrophe", "refrigerator", "oratorical", "adulation", "extraordinary", "disbelief",
    "horrendous", "coincidence", "despicable", "symphony", "lingerie", "wholesome", "awkward",
    "authentication", "sleigh", "psyched", "embarrassing", "courtesy", "hesitation", "scenario",
    "anticipation", "entrepreneur", "psychological",
  ];
  const controls = [
    "welcome to", "win this game", "once more", "by the way", "to be honest", "let's do this",
    "first of all", "I knew that", "I don't know the area", "what a moment", "guess who",
    "there he is", "a big fan of yours", "I have no idea", "angry with you", "Sunday nights",
    "take a look at this", "how are things", "so happy to be here", "what do you mean",
    "grabbed my phone", "running at you", "what a pass", "know how to", "good morning",
    "good night", "thank you", "see you tomorrow", "birthday party", "at school",
  ];
  const dict = new Map([...requestedWords([...hard,...controls].map(card),true)].map(w=>[w,lookup(lines,w)]));
  const shown = (phrase: string) => !!pronunciationHint(phrase,enrich(card(phrase),dict,true).pronunciation);
  const misses = hard.filter(w=>!shown(w));
  const extras = controls.filter(shown);
  console.log("IPA selection", { positives:hard.length, controls:controls.length, misses, extras });
  expect(misses.length / hard.length).toBeLessThanOrEqual(0.10);
  expect(extras.length / controls.length).toBeLessThanOrEqual(0.05);
});
