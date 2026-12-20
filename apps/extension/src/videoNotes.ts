import type { LearningSubtitleResult, PhraseExplanation, SubtitleCue } from "@fluent-frame/shared";
import { groupCards } from "./learningGroups.js";
import { pronunciationHint } from "./pronunciation.js";

// Treat caption, model and page text as literal prose, not Markdown or HTML.
function prose(text: string) {
  return text.replace(/\s+/g, " ").trim().replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/([\\`*_\[\]~|])/g, "\\$1").replace(/^([>#+-])/, "\\$1");
}

export function videoNotes(
  result: LearningSubtitleResult,
  example: (phrase: PhraseExplanation) => SubtitleCue | undefined,
  options: { title: string; zh: boolean; ipa: boolean },
) {
  const url = "https://www.youtube.com/watch?v=" + encodeURIComponent(result.videoId);
  const groups = groupCards(result.phrases);
  const lines = [
    "# " + (prose(options.title) || result.videoId),
    "",
    (options.zh ? "[原视频]" : "[Watch on YouTube]") + "(" + url + ") · " +
      (options.zh ? groups.length + " 条学习笔记" : "Study notes: " + groups.length),
  ];
  for (const [index, group] of groups.entries()) {
    const card = group[0]!;
    const cue = example(card);
    lines.push("", "## " + (index + 1) + ". " + prose(card.phrase) + " · " + prose(card.meaningZh));
    const hint = options.ipa && pronunciationHint(card.phrase, card.pronunciation);
    if (hint) lines.push("", "US · " + prose(hint));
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
      "[" + Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0") + "](" + url + "&t=" + t + "s)");
    if (links.length) lines.push("", (options.zh ? "回放 · " : "Replay · ") + links.join(" · "));
  }
  return lines.join("\n") + "\n";
}
