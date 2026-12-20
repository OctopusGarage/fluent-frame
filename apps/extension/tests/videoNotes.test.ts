import { expect, it } from "vitest";
import type { LearningSubtitleResult } from "@fluent-frame/shared";
import { videoNotes } from "../src/videoNotes.js";

it("preserves senses, explanations and replay times without embedding markup", () => {
  const result: LearningSubtitleResult = {
    videoId: "dQw4w9WgXcQ", sourceLanguage: "en", workflowVersion: "test", generatedAt: "2026-07-18T00:00:00Z",
    subtitles: [],
    phrases: ["事情", "事情", "恋情"].map((meaningZh, i) => ({
      id: String(i), cueId: i, phrase: "affair", difficulty: "useful", meaningZh, explanationEn: "An event.",
      usageNotes: [{ term: "affair", question: "Which sense?", explanation: "Look at the context." }],
    })),
  };
  const render = (ipa: boolean) => videoNotes(result, p => ({
    id: p.cueId, startMs: p.cueId * 65000, endMs: p.cueId * 65000 + 500,
    english: "A private affair.", chinese: "一件私事。", phraseIds: [p.id],
  }), { ipa, zh: true, title: "<img> [link](url)" });
  const text = render(true);
  expect(text).toContain("2 条学习笔记");
  expect(text).toContain("标准 2");
  expect(text).not.toContain("按时间复习");
  const long = videoNotes(result, p => ({
    id: p.cueId, startMs: p.cueId * 1805000, endMs: p.cueId * 1805000 + 500,
    english: "A private affair.", chinese: "一件私事。", phraseIds: [p.id],
  }), { ipa: false, zh: false, title: "Lesson" });
  expect(long).toContain("Review by time");
  expect(long).toContain("Standard 2");
  expect(long).toContain("- [1:00:10](https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3610s) · 2 · affair");
  expect(long).not.toContain("- [30:05]");
  expect(text).toContain("US · /əˈfɛr/");
  expect(render(false)).not.toContain("US ·");
  expect(text).toContain("> 一件私事。");
  expect(text).toContain("Which sense?");
  expect(text).toContain("[1:05](https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=65s)");
  expect(text).not.toContain("<img>");
  expect(text).not.toContain("[link](url)");
});
