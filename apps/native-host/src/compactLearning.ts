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
    const sources = new Map(parseSrt(text).map(c => [c.id, c.text]));
    const phrases = value.phrases.map(cleanHint).filter(card => safeCard(card, sources.get(card.cueId) ?? ""));
    const kept = new Set(phrases.map(card => card.id));
    const subtitles = value.subtitles.map(cue => {
      const original = sources.get(cue.id) ?? "";
      return {
        ...cue,
        english: checkAddresses(cue.english, original, "[unverified URL]"),
        chinese: checkAddresses(cue.chinese, original, "[网址待核实]"),
        phraseIds: cue.phraseIds.filter(id => kept.has(id)),
      };
    });
    return { ...value, subtitles, phrases };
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
    for (const raw of item.phrases) {
      // Compact wire cards and older object responses share the same validator.
      const phrase = Array.isArray(raw) ? unpackCard(raw) : raw;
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
    const corrected = typeof item.en === "string" && item.en.trim() ? item.en.trim() : original;
    const english = checkAddresses(corrected, original, "[unverified URL]");
    const chinese = checkAddresses(item.zh.trim(), original, "[网址待核实]");
    // A weak optional gloss should not trigger another paid request or
    // discard a translated cue. Keep the full legacy output format readable.
    const safe = phrases.filter(card => card.explanationEn.trim().split(/\s+/).length >= 3 && safeCard(card, original));
    result.phrases.push(...safe);
    result.subtitles.push({ ...cue, english, chinese, phraseIds: safe.map(p => p.id) });
  }
  return { result, missing };
}

function unpackCard(fields: unknown[]) {
  if (fields.length !== 4 && fields.length !== 5) return;
  const [phrase, meaningZh, explanationEn, difficulty, hints] = fields;
  if (hints !== undefined && (!hints || typeof hints !== "object" || Array.isArray(hints))) return;
  return {
    phrase, meaningZh, explanationEn, difficulty,
    ...(hints && "noteZh" in hints ? { noteZh: hints.noteZh } : {}),
    ...(hints && "pronunciation" in hints ? { pronunciation: hints.pronunciation } : {}),
  };
}

function safeCard(card: PhraseExplanation, source: string) {
  const fields = [card.phrase, card.meaningZh, card.explanationEn, card.noteZh,
    ...(card.usageNotes ?? []).flatMap(note => [note.term, note.question, note.explanation])].join(" ");
  return !/转写存疑|待核实|\[听不清\]|\[unverified URL\]/i.test(fields) && checkAddresses(fields, source, "") === fields;
}

// Speech recognition is not proof of a destination. Never promote a guessed
// common web address or a newly invented path into learning output.
function checkAddresses(text: string, source: string, marker: string) {
  if (!text.includes(".")) return text;
  const address = /\b(?:(?:https?:\/\/|www\.)[a-z0-9.-]+|(?:[a-z0-9-]+\.)+(?:com|org|net|edu|gov|io|ai|co|dev|app|me|tv|uk|cn))\b(?:[/?#][a-z0-9_~%+&=?#./-]*)?/gi;
  const stripPeriod = (value: string) => value.replace(/\.+$/, "");
  const known = new Set((source.match(address) ?? []).map(stripPeriod));
  return text.replace(address, match => known.has(stripPeriod(match)) ? match : marker + match.slice(stripPeriod(match).length));
}
