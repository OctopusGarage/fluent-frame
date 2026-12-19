import { withoutSoundCards } from "@fluent-frame/shared/dist/soundLabels.js";
import type { RawSubtitleCue } from "@fluent-frame/shared";
import type { AgentOutput } from "./agentRunner.js";

const difficulties = new Set(["basic", "useful", "advanced"]);

function hasHanText(value: string): boolean {
  return /[\u3400-\u9fff]/u.test(value);
}

function wordCount(value: string): number {
  return value.trim().split(/\s+/).filter(Boolean).length;
}

export function evaluateAgentOutputQuality(sourceCues: RawSubtitleCue[], output: AgentOutput): string[] {
  const failures: string[] = [];
  const outputIds = new Set(output.subtitles.map(c => c.id));
  for (const cue of sourceCues) {
    if (!outputIds.has(cue.id)) failures.push(`Missing subtitle ${cue.id}`);
  }
  if (outputIds.size !== output.subtitles.length) failures.push("Duplicate subtitle IDs");
  if (output.subtitles.some((cue, i) => cue.id !== sourceCues[i]?.id)) {
    failures.push("Subtitle sequence differs from the source");
  }

  const sourceById = new Map(sourceCues.map((cue) => [cue.id, cue]));
  const owners = new Map(output.phrases.map(p => [p.id, p.cueId]));
  if (owners.size !== output.phrases.length) failures.push("Duplicate phrase IDs");
  const referencedPhraseIds = new Set(output.subtitles.flatMap((subtitle) => subtitle.phraseIds));

  for (const subtitle of output.subtitles) {
    const sourceCue = sourceById.get(subtitle.id);
    if (!sourceCue) {
      failures.push(`Subtitle ${subtitle.id} does not match a source cue`);
      continue;
    }
    if (subtitle.startMs !== sourceCue.startMs || subtitle.endMs !== sourceCue.endMs) {
      failures.push(`Subtitle ${subtitle.id} changed source timing`);
    }
    if (!subtitle.english.trim()) {
      failures.push(`Subtitle ${subtitle.id} is missing corrected English`);
    }
    if (!hasHanText(subtitle.chinese)) {
      failures.push(`Subtitle ${subtitle.id} is missing Chinese translation`);
    }
    if (new Set(subtitle.phraseIds).size !== subtitle.phraseIds.length) {
      failures.push(`Subtitle ${subtitle.id} repeats a phrase ID`);
    }
    for (const phraseId of subtitle.phraseIds) {
      if (!owners.has(phraseId)) {
        failures.push(`Subtitle ${subtitle.id} references unknown phrase ${phraseId}`);
      } else if (owners.get(phraseId) !== subtitle.id) {
        failures.push(`Subtitle ${subtitle.id} references another cue's phrase ${phraseId}`);
      }
    }
  }

  if (withoutSoundCards(output) !== output) failures.push("Sound label used as a learning card");
  const correctedEnglish = output.subtitles.map((subtitle) => subtitle.english).join(" ").toLowerCase();
  if (correctedEnglish.includes("i gonna")) {
    failures.push("English correction left the obvious error 'I gonna'");
  }
  if (correctedEnglish.includes("need catch")) {
    failures.push("English correction left the obvious error 'need catch'");
  }

  for (const phrase of output.phrases) {
    if (!sourceById.has(phrase.cueId)) {
      failures.push(`Phrase ${phrase.id} points to unknown cue ${phrase.cueId}`);
    }
    if (!referencedPhraseIds.has(phrase.id)) {
      failures.push(`Phrase ${phrase.id} is not referenced by any subtitle`);
    }
    if (phrase.phrase.trim().length < 2) {
      failures.push(`Phrase ${phrase.id} is missing phrase text`);
    }
    if (!hasHanText(phrase.meaningZh)) {
      failures.push(`Phrase ${phrase.id} is missing Chinese meaning`);
    }
    if (wordCount(phrase.explanationEn) < 3) {
      failures.push(`Phrase ${phrase.id} is missing English explanation`);
    }
    if (!difficulties.has(phrase.difficulty)) {
      failures.push(`Phrase ${phrase.id} has invalid difficulty`);
    }
  }

  return failures;
}
