import type { SubtitleCue } from "./protocol.js";
import { soundLabel } from "./soundLabels.js";

export function localSound(text: string) {
  text = text.replace(/^\s*>>\s*/, "");
  if (/^music$/i.test(text.trim())) return "音乐";
  const label = soundLabel(text);
  return label && "[" + label + "]";
}

export const neighbourLimit = 3;
export const gapLimitMs = 4000;

function words(text: string) {
  return (
    text
      .normalize("NFD")
      .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) ?? []
  );
}

// Try the assigned line first. A model can attach a phrase to its final line.
// In that case accept an earlier start only if the match reaches this line.
export function learningExample(cues: SubtitleCue[], index: number, phrase: string): (SubtitleCue & { approximate?: true }) | undefined {
  const target = words(phrase);
  if (!target.length || !cues[index] || localSound(cues[index]!.english)) return;
  for (let start = index; start >= Math.max(0, index - 6); start--) {
    const example = matchFrom(cues, start, index, target);
    if (example) return example;
  }
  const anchor = cues[index]!;
  const next = cues[index + 1];
  // ASR may insert a short capitalized fragment inside an infinitive. Keep the
  // original visible, and distinguish this from a verbatim match in the UI and eval.
  if (target.length >= 3 && /\bto [A-Z][a-z] (?=[a-z]{4})/.test(anchor.english)) {
    const tokens = words(anchor.english.replace(/\bto [A-Z][a-z] (?=[a-z]{4})/, "to "));
    if (tokens.some((_, i) => target.every((w, j) => tokens[i + j] === w))) {
      return { ...anchor, approximate: true };
    }
  }
  if (!next || next.startMs < anchor.startMs ||
      /^\s*>>/.test(next.english) || localSound(next.english)) return;
  const left = anchor.english.trim(), right = next.english.trim();
  // A split contraction has a literal apostrophe at the start of the next line.
  // Empty SRT entries may leave one ID unused between the stem and suffix.
  const consecutive = next.id === anchor.id + 1;
  const narrowGap = next.id === anchor.id + 2 && Math.abs(next.startMs - anchor.endMs) <= 250;
  if ((consecutive || narrowGap) && next.startMs - anchor.endMs <= 500 && /^['’](m|re|ve|d|ll|s)\b/i.test(right)) {
    const offset = words(left).length - 1;
    const joined = words(left + right);
    if (offset >= 0 && target.every((w, i) => joined[offset + i] === w)) {
      return { ...anchor, english: left + right, chinese: anchor.chinese.trim() + next.chinese.trim() };
    }
  }
  // An overlapping rolling caption may attach an expression to its lead-in.
  if (!consecutive || target.length < 2 || next.startMs >= anchor.endMs) return;
  const lead = /\b(?:a|an|the|we['’]re|they['’]re|you['’]re|it['’]s|is|are)$/i.test(left);
  const continuation = target.length >= 3 && /^[a-z]/.test(right) &&
    /\b(?:I|you|we|they|he|she|for|trying to|another [a-z]+)$/.test(left);
  const prefix = words(right);
  if ((lead || continuation) && target.every((word, i) => prefix[i] === word)) {
    return { ...anchor, english: left + " " + right, chinese: anchor.chinese.trim() + next.chinese.trim() };
  }
}

function matchFrom(cues: SubtitleCue[], index: number, assigned: number, target: string[]) {
  const anchor = cues[index]!;
  if (localSound(anchor.english)) return;
  const speech = (text: string) => words(text).filter(w => !/^(uh|um)$/.test(w) || target.includes(w));
  const first = speech(anchor.english);
  function matches(word: string | undefined, offset: number) {
    if (word === target[offset]) return true;
    if (offset === target.length - 1 && word === target[offset] + "'s") return true;
    // Allow a regular third-person verb before "how to", never arbitrary stemming.
    return offset === 0 && target[1] === "how" && target[2] === "to" && word === target[0] + "s";
  }
  const starts = first.flatMap((word, i) => matches(word, 0) ? [i] : []);
  if (!starts.length) return;
  const parts = [anchor];
  const tokens = [...first];
  const joinedParts = new Set<SubtitleCue>();
  let last = anchor;
  for (let i = index; i < cues.length && i <= index + 6; i++) {
    const cue = cues[i]!;
    if (i !== index) {
      if (cue.startMs - last.endMs > gapLimitMs || cue.id !== cues[i - 1]!.id + 1) return;
      if (cue.startMs - parts[parts.length - 1]!.endMs > 8000) return;
      if (localSound(cue.english)) {
        // Only bridge continuous audio, never a long break between scenes.
        if (cue.endMs - parts[parts.length - 1]!.endMs > 8000) return;
        last = cue;
        continue;
      }
      if (parts.length > neighbourLimit) return;
      parts.push(cue);
      const next = speech(cue.english);
      const joined = tokens.at(-1)! + (next[0] ?? "");
      if (next.length && joined.length >= 6 && target.includes(joined) && !target.includes(tokens.at(-1)!)) {
        tokens[tokens.length - 1] = joined;
        joinedParts.add(cue);
        next.shift();
      }
      tokens.push(...next);
      last = cue;
    }
    if (starts.some(start => target.every((_, offset) => matches(tokens[start + offset], offset)))) {
      if (i < assigned) return;
      if (parts.length === 1) return anchor;
      return {
        ...cues[assigned]!,
        startMs: anchor.startMs,
        english: parts.map((part, i) => {
          const separator = i && !joinedParts.has(part) ? " " : "";
          return separator + part.english.trim().replace(/^>>\s*/, "");
        }).join(""),
        chinese: parts.map((part) => part.chinese.trim()).join(""),
      };
    }
    if (starts.every((start) => start + target.length < tokens.length)) return;
  }
}
