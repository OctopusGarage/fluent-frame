import type { LearningSubtitleResult, PhraseExplanation, SubtitleCue } from "@fluent-frame/shared";
import { groupCards } from "./learningGroups.js";
import { pronunciationHint } from "./pronunciation.js";

// Treat caption, model and page text as literal prose, not Markdown or HTML.
function prose(text: string) {
  return text.replace(/\s+/g, " ").trim().replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/([\\`*_\[\]~|])/g, "\\$1").replace(/^([>#+-])/, "\\$1");
}

function clock(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const prefix = minutes >= 60 ? Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2, "0") : String(minutes);
  return prefix + ":" + String(seconds % 60).padStart(2, "0");
}

export function videoNotes(
  result: LearningSubtitleResult,
  example: (phrase: PhraseExplanation) => SubtitleCue | undefined,
  options: { title: string; zh: boolean; ipa: boolean },
) {
  const url = "https://www.youtube.com/watch?v=" + encodeURIComponent(result.videoId);
  const groups = groupCards(result.phrases);
  const levels = options.zh
    ? { basic: "基础", useful: "标准", advanced: "进阶" }
    : { basic: "Foundation", useful: "Standard", advanced: "Advanced" };
  const counts = { basic: 0, useful: 0, advanced: 0 };
  const sections = new Map<number, { first: number; last: number; topic: string; seconds: number }>();
  for (const [index, group] of groups.entries()) {
    const card = group[0]!;
    counts[card.difficulty]++;
    const cue = example(card);
    if (!cue) continue;
    const start = Math.floor(cue.startMs / 300000) * 300;
    const section = sections.get(start);
    if (section) section.last = index + 1;
    else sections.set(start, { first: index + 1, last: index + 1, topic: prose(card.phrase), seconds: Math.floor(cue.startMs / 1000) });
  }
  const lines = [
    "# " + (prose(options.title) || result.videoId),
    "",
    (options.zh ? "[原视频]" : "[Watch on YouTube]") + "(" + url + ") · " +
      (options.zh ? groups.length + " 条学习笔记" : "Study notes: " + groups.length),
  ];
  const difficulties = (["basic", "useful", "advanced"] as const)
    .filter(level => counts[level])
    .map(level => levels[level] + " " + counts[level]);
  if (groups.length) lines.push("", difficulties.join(" · "));
  if (sections.size > 1) {
    lines.push("", options.zh ? "**按时间复习 · 每段首个短语**" : "**Review by time · first phrase per section**", "");
    for (const section of sections.values()) {
      const start = section.seconds;
      const range = section.first === section.last ? String(section.first) : section.first + "–" + section.last;
      lines.push("- [" + clock(start) + "](" + url + "&t=" + start + "s) · " + range + " · " + section.topic);
    }
  }
  for (const [index, group] of groups.entries()) {
    const card = group[0]!;
    const cue = example(card);
    lines.push("", "## " + (index + 1) + ". " + prose(card.phrase) + " · " + prose(card.meaningZh));
    const hint = options.ipa && pronunciationHint(card.phrase, card.pronunciation);
    lines.push("", levels[card.difficulty] + (hint ? " · US · " + prose(hint) : ""));
    if (card.explanationEn) lines.push("", prose(card.explanationEn));
    const tips = new Set(group.map(p => p.noteZh?.trim()));
    for (const tip of tips) {
      if (tip && tip !== card.meaningZh.trim()) lines.push("", prose(tip));
    }
    if (cue) {
      lines.push("", "> " + prose(cue.english));
      if (cue.chinese) lines.push(">", "> " + prose(cue.chinese));
    }
    for (const note of card.usageNotes ?? []) {
      lines.push("", "**" + prose(note.question) + "** " + prose(note.explanation));
    }
    const times = new Set<number>();
    for (const phrase of group) {
      const start = example(phrase)?.startMs;
      if (start !== undefined) times.add(Math.floor(start / 1000));
    }
    const links = [...times].sort((a, b) => a - b).map(t =>
      "[" + clock(t) + "](" + url + "&t=" + t + "s)");
    if (links.length) lines.push("", (options.zh ? "回放 · " : "Replay · ") + links.join(" · "));
  }
  return lines.join("\n") + "\n";
}
