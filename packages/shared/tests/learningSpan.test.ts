import { expect, it } from "vitest";
import { learningExample } from "../src/learningSpan.js";

const cues = ["He steps up to", "[Applause]", "the plate.", "Then he scores."].map((english, i) => ({
  english,
  id: i + 1,
  startMs: i * 1000,
  endMs: i * 1000 + 1000,
  phraseIds: [],
  chinese: ["他挺身而出，", "[掌声]", "担起重任。", "他进球了。"][i]!,
}));

it("assembles an exact expression across applause, even if assigned to its last line", () => {
  for (const index of [0, 2]) {
    expect(learningExample(cues, index, "steps up to the plate")).toMatchObject({
      id: index + 1,
      startMs: 0,
      english: "He steps up to the plate.",
      chinese: "他挺身而出，担起重任。",
    });
  }
  expect(cues[2]!.startMs).toBe(2000);
  expect(learningExample(cues, 3, "steps up to the plate")).toBeUndefined();
  expect(learningExample(cues, 0, "the plate")).toBeUndefined();
});
it("refuses to join missing lines, long pauses, or partial words", () => {
  expect(learningExample([cues[0]!, cues[2]!], 0, "steps up to the plate")).toBeUndefined();
  expect(
    learningExample([cues[0]!, { ...cues[2]!, id: 2, startMs: 8000 }], 0, "steps up to the plate"),
  ).toBeUndefined();
  expect(learningExample(cues, 0, "step")).toBeUndefined();
  expect(learningExample(cues, 0, "STEPS UP")).toBe(cues[0]);
});

it("handles caption artifacts without changing the source cues", () => {
  const lines = (...texts: string[]) => texts.map((english, i) => ({ ...cues[i]!, english }));
  expect(learningExample(lines("he cuts in", "field"), 0, "cuts infield")?.english).toBe("he cuts infield");
  expect(learningExample(lines("an essential uh", "service"), 0, "an essential service")?.english)
    .toBe("an essential uh service");
  expect(learningExample(lines("album cover’s online"), 0, "album cover")).toBeTruthy();
  expect(learningExample(lines("face off", ">> [music]", ">> against them"), 0, "face off against")?.english)
    .toBe("face off against them");
  expect(learningExample(lines("we", "[Music]", "will"), 0, "we will")).toBeTruthy();
  expect(learningExample(lines("we", "never", "will"), 0, "we will")).toBeUndefined();
});

it("only accepts an adjacent phrase after an unfinished overlapping lead-in", () => {
  const lead = { ...cues[0]!, english: "That should have been an" };
  const next = { ...cues[1]!, english: "easy bucket.", startMs: 900 };
  expect(learningExample([lead, next], 0, "easy bucket")?.english).toBe("That should have been an easy bucket.");
  expect(learningExample([lead, { ...next, startMs: 1000 }], 0, "easy bucket")).toBeUndefined();
  expect(learningExample([cues[0]!, next], 0, "easy bucket")).toBeUndefined();
  expect(learningExample([{ ...lead, english: "He knows how to win" }], 0, "know how to")).toBeTruthy();
});

it("keeps original spellings, reassembles contractions and respects speaker boundaries", () => {
  const pair = (a: string,b: string) => [{ ...cues[0]!, english:a }, { ...cues[1]!, english:b, startMs:900 }];
  expect(learningExample(pair("Credit to Sane","again"),0,"credit to Sané")?.english).toBe("Credit to Sane");
  expect(learningExample(pair("Then I","’m going home"),0,"I'm going home")?.english).toBe("Then I’m going home");
  const split = pair("Then I","’m going home");
  expect(learningExample([split[0]!, { ...split[1]!, id:3, startMs:1239 }],0,"I'm going home")?.english)
    .toBe("Then I’m going home");
  expect(learningExample([split[0]!, { ...split[1]!, id:3, startMs:1400 }],0,"I'm going home")).toBeUndefined();
  expect(learningExample(pair("Thank you for","making the time"),0,"making the time")?.english).toBe("Thank you for making the time");
  expect(learningExample(pair("Thank you for",">> making the time"),0,"making the time")).toBeUndefined();
  expect(learningExample(pair("Then I.","have no idea"),0,"have no idea")).toBeUndefined();
  expect(learningExample(pair("trying to Fe understand","again"),0,"trying to understand"))
    .toMatchObject({approximate:true,english:"trying to Fe understand"});
  expect(learningExample(pair("trying to not understand","again"),0,"trying to understand")).toBeUndefined();
});
