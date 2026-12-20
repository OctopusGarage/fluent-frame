import type { AgentOutput } from "./protocol.js";

const sounds = new Map(
  Object.entries({
    music: "音乐",
    cheering: "欢呼声",
    screaming: "尖叫声",
    applause: "掌声",
    laughter: "笑声",
    clapping: "鼓掌声",
    silence: "静默",
    "crowd cheering": "人群欢呼声",
    "music playing": "音乐",
    "music plays": "音乐",
    "background music": "背景音乐",
    "♪": "音乐",
    "♫": "音乐",
  }),
);
export function soundLabel(text: string) {
  const label = text.trim().toLowerCase();
  const key = /^(?:\[([^\]]+)\]|\(([^)]+)\)|([♪♫]+))$/.exec(label);
  if (!key) return;
  return sounds.get((key[1] ?? key[2] ?? "♪").trim());
}

// Bare labels are ambiguous in speech. Match an entire card and its literal gloss,
// never a substring of an idiom, or a word merely because it is short.
export function withoutSoundCards<T extends AgentOutput>(output: T): T {
  if (!output.phrases.length) return output;
  const removed = new Set<string>();
  for (const card of output.phrases) {
    const term = card.phrase
      .trim()
      .toLowerCase()
      .replace(/[.!。！]+$/u, "")
      .trim();
    const gloss = card.meaningZh.trim().replace(/[。！!]+$/u, "");
    const label = sounds.get(term);
    if (
      soundLabel(term) ||
      (label &&
        term !== "silence" &&
        (gloss === label || gloss === label.replace(/声$/, "") || gloss === "[" + label + "]"))
    ) {
      removed.add(card.id);
    }
  }
  if (!removed.size) return output;
  return {
    ...output,
    phrases: output.phrases.filter((card) => !removed.has(card.id)),
    subtitles: output.subtitles.map((cue) =>
      cue.phraseIds.some((id) => removed.has(id))
        ? { ...cue, phraseIds: cue.phraseIds.filter((id) => !removed.has(id)) }
        : cue,
    ),
  };
}
