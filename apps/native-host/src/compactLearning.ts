import { parsePronunciation } from "@fluent-frame/shared/dist/pronunciation.js";
import {
  type RawSubtitleCue,
  assertAgentOutput,
  parseSrt,
  isValidPhraseExplanation,
  type AgentOutput,
  type PhraseExplanation,
} from "@fluent-frame/shared";

function cleanHint(card: PhraseExplanation) {
  if (card.pronunciation === undefined) return card;
  const { pronunciation, ...base } = card;
  const hint = parsePronunciation(card.phrase, pronunciation);
  return hint ? { ...base, pronunciation: hint } : base;
}

export class IncompleteLearning extends Error {
  constructor(
    readonly valid: AgentOutput,
    readonly missing: number[],
    readonly failure?: unknown,
  ) {
    super("Missing or invalid learning captions: " + missing.join(", "));
  }
}

export function expandLearning(value: unknown, text: string): AgentOutput {
  const items = (value as { items?: unknown })?.items;
  if (!Array.isArray(items)) {
    assertAgentOutput(value);
    return { ...value, phrases: value.phrases.map(cleanHint) };
  }
  const { result, missing } = collectLearning(items, parseSrt(text));
  if (missing.length) throw new IncompleteLearning(result, missing);
  assertAgentOutput(result);
  return result;
}

// Streaming prefixes may contain gaps. Only the complete response authorizes a checkpoint.
export function collectLearning(items: unknown[], source: RawSubtitleCue[]) {
  const byId = new Map<number, Record<string, unknown> | undefined>();
  for (const entry of items) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const id = typeof item?.id === "string" && /^\d+$/.test(item.id) ? Number(item.id) : item?.id;
    // Ambiguous duplicates cannot be assigned safely.
    if (typeof id === "number" && Number.isSafeInteger(id)) byId.set(id, byId.has(id) ? undefined : item);
  }
  const result: AgentOutput = { subtitles: [], phrases: [] };
  const missing: number[] = [];
  for (const { text: original, ...cue } of source) {
    const item = byId.get(cue.id);
    if (
      typeof item?.zh !== "string" ||
      !item.zh.trim() ||
      (/\p{L}/u.test(original) && /^[\p{P}\s]+$/u.test(item.zh)) ||
      !Array.isArray(item.phrases)
    ) {
      missing.push(cue.id);
      continue;
    }
    const phrases: PhraseExplanation[] = [];
    for (const phrase of item.phrases) {
      const candidate = { ...phrase, id: "p-" + cue.id + "-" + phrases.length, cueId: cue.id };
      if (
        isValidPhraseExplanation(candidate) &&
        candidate.phrase.trim() &&
        candidate.meaningZh.trim() &&
        candidate.explanationEn.trim()
      )
        phrases.push(cleanHint(candidate));
    }
    if (item.phrases.length && !phrases.length) {
      missing.push(cue.id);
      continue;
    }
    result.phrases.push(...phrases);
    const english = typeof item.en === "string" && item.en.trim() ? item.en.trim() : original;
    result.subtitles.push({ ...cue, english, chinese: item.zh.trim(), phraseIds: phrases.map((p) => p.id) });
  }
  return { result, missing };
}
