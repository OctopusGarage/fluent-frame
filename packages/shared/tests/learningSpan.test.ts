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
