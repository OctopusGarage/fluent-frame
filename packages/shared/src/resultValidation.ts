import type { AgentOutput, LearningSubtitleResult, PhraseExplanation, SubtitleCue, UsageNote } from "./protocol.js";
import { isProtocolObject } from "./protocolScalars.js";

const difficulties = new Set(["basic", "useful", "advanced"]);

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

export function isValidUsageNote(value: unknown): value is UsageNote {
  return (
    isProtocolObject(value) &&
    typeof value.term === "string" &&
    typeof value.question === "string" &&
    typeof value.explanation === "string"
  );
}

export function isValidSubtitleCue(value: unknown): value is SubtitleCue {
  return (
    isProtocolObject(value) &&
    typeof value.id === "number" &&
    Number.isInteger(value.id) &&
    typeof value.startMs === "number" &&
    Number.isFinite(value.startMs) &&
    typeof value.endMs === "number" &&
    Number.isFinite(value.endMs) &&
    value.endMs > value.startMs &&
    typeof value.english === "string" &&
    typeof value.chinese === "string" &&
    isStringArray(value.phraseIds)
  );
}

export function isValidPhraseExplanation(value: unknown): value is PhraseExplanation {
  return (
    isProtocolObject(value) &&
    typeof value.id === "string" &&
    typeof value.cueId === "number" &&
    Number.isInteger(value.cueId) &&
    typeof value.phrase === "string" &&
    typeof value.meaningZh === "string" &&
    typeof value.explanationEn === "string" &&
    (value.noteZh === undefined || typeof value.noteZh === "string") &&
    (value.usageNotes === undefined || (Array.isArray(value.usageNotes) && value.usageNotes.every(isValidUsageNote))) &&
    typeof value.difficulty === "string" &&
    difficulties.has(value.difficulty)
  );
}

export function isValidLearningSubtitleResult(value: unknown): value is LearningSubtitleResult {
  if (
    !isProtocolObject(value) ||
    typeof value.videoId !== "string" ||
    typeof value.sourceLanguage !== "string" ||
    typeof value.workflowVersion !== "string" ||
    typeof value.generatedAt !== "string" ||
    !Array.isArray(value.subtitles) ||
    value.subtitles.length === 0 ||
    !value.subtitles.every(isValidSubtitleCue) ||
    !Array.isArray(value.phrases) ||
    !value.phrases.every(isValidPhraseExplanation)
  ) {
    return false;
  }
  return hasValidPhraseReferences(value.subtitles, value.phrases);
}

function hasValidPhraseReferences(subtitles: SubtitleCue[], phrases: PhraseExplanation[]): boolean {
  const subtitleIds = new Set(subtitles.map((subtitle) => subtitle.id));
  const phraseIds = new Set(phrases.map((phrase) => phrase.id));
  return (
    phrases.every((phrase) => subtitleIds.has(phrase.cueId)) &&
    subtitles.every((subtitle) => subtitle.phraseIds.every((phraseId) => phraseIds.has(phraseId)))
  );
}

export function assertLearningSubtitleResult(value: unknown, message = "Invalid learning subtitle result"): asserts value is LearningSubtitleResult {
  if (!isValidLearningSubtitleResult(value)) {
    throw new Error(message);
  }
}

export function isValidAgentOutput(value: unknown): value is AgentOutput {
  return (
    isProtocolObject(value) &&
    Array.isArray(value.subtitles) &&
    value.subtitles.length > 0 &&
    value.subtitles.every(isValidSubtitleCue) &&
    Array.isArray(value.phrases) &&
    (value.phrases.length > 0 || (value.translationOnly !== true && value.subtitles.every(cue => cue.chinese.trim()))) &&
    value.phrases.every(isValidPhraseExplanation) &&
    hasValidPhraseReferences(value.subtitles, value.phrases)
  );
}

export function assertBatchOutput(value: unknown, message = "Invalid translation batch"): asserts value is AgentOutput {
  if (isProtocolObject(value) && value.translationOnly === true &&
    Array.isArray(value.phrases) && value.phrases.length === 0 &&
    Array.isArray(value.subtitles) && value.subtitles.length > 0 &&
    value.subtitles.every(cue => isValidSubtitleCue(cue) && cue.chinese.trim() && cue.phraseIds.length === 0)) return;
  assertAgentOutput(value, message);
}

export function assertAgentOutput(value: unknown, message = "Invalid agent output"): asserts value is AgentOutput {
  if (!isValidAgentOutput(value)) {
    throw new Error(message);
  }
}
