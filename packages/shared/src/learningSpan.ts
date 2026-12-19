import type { SubtitleCue } from "./protocol.js";
import { soundLabel } from "./soundLabels.js";

export function localSound(text: string) {
  if (/^music$/i.test(text.trim())) return "音乐";
  const label = soundLabel(text);
  return label && "[" + label + "]";
}

export const neighbourLimit = 3;
export const gapLimitMs = 4000;

function words(text: string) {
  return (
    text
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) ?? []
  );
}

// Try the assigned line first. A model can attach a phrase to its final line.
// In that case accept an earlier start only if the match reaches this line.
export function learningExample(cues: SubtitleCue[], index: number, phrase: string): SubtitleCue | undefined {
  const target = words(phrase);
  if (!target.length || !cues[index] || localSound(cues[index]!.english)) return;
  for (let start = index; start >= Math.max(0, index - 6); start--) {
    const example = matchFrom(cues, start, index, target);
    if (example) return example;
  }
}

function matchFrom(cues: SubtitleCue[], index: number, assigned: number, target: string[]) {
  const anchor = cues[index]!;
  if (localSound(anchor.english)) return;
  const first = words(anchor.english);
  const starts = first.flatMap((word, i) => (word === target[0] ? [i] : []));
  if (!starts.length) return;
  const parts = [anchor];
  const tokens = [...first];
  let last = anchor;
  for (let i = index; i < cues.length && i <= index + 6; i++) {
    const cue = cues[i]!;
    if (i !== index) {
      if (cue.startMs - last.endMs > gapLimitMs || cue.id !== cues[i - 1]!.id + 1) return;
      if (localSound(cue.english)) continue;
      if (parts.length > neighbourLimit) return;
      parts.push(cue);
      tokens.push(...words(cue.english));
      last = cue;
    }
    if (starts.some((start) => target.every((word, offset) => word === tokens[start + offset]))) {
      if (i < assigned) return;
      if (parts.length === 1) return anchor;
      return {
        ...cues[assigned]!,
        startMs: anchor.startMs,
        english: parts.map((part) => part.english.trim()).join(" "),
        chinese: parts.map((part) => part.chinese.trim()).join(""),
      };
    }
    if (starts.every((start) => start + target.length <= tokens.length)) return;
  }
}
