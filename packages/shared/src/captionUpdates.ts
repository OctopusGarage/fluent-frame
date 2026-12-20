import type { LearningSubtitleResult, HostResponse } from "./protocol.js";
type PartialFrame = Extract<HostResponse, { type: "partialResult" }>;

// Native ports preserve order. A new connection always starts with a full snapshot.
export function captionEncoder() {
  let previous: LearningSubtitleResult | undefined;
  return (frame: PartialFrame): PartialFrame | undefined => {
    const before = previous;
    const { result } = frame;
    previous = result;
    if (
      !before ||
      before.videoId !== result.videoId ||
      before.workflowVersion !== result.workflowVersion ||
      before.sourceLanguage !== result.sourceLanguage ||
      before.subtitles.length !== result.subtitles.length
    )
      return frame;
    const changed = new Set<number>();
    for (const [i, cue] of result.subtitles.entries()) {
      const old = before.subtitles[i]!;
      if (cue.id !== old.id || cue.startMs !== old.startMs || cue.endMs !== old.endMs) return frame;
      if (
        cue.english !== old.english ||
        cue.chinese !== old.chinese ||
        cue.phraseIds.length !== old.phraseIds.length ||
        cue.phraseIds.some((id, j) => old.phraseIds[j] !== id)
      )
        changed.add(cue.id);
    }
    const oldPhrases = new Map(before.phrases.map((p) => [p.id, p]));
    for (const phrase of result.phrases) {
      const old = oldPhrases.get(phrase.id);
      if (old && old.cueId !== phrase.cueId) return frame;
      if (old !== phrase && JSON.stringify(old) !== JSON.stringify(phrase)) changed.add(phrase.cueId);
      oldPhrases.delete(phrase.id);
    }
    for (const phrase of oldPhrases.values()) changed.add(phrase.cueId);
    if (!changed.size) return undefined;
    const subtitles = result.subtitles.filter((c) => changed.has(c.id));
    const phrases = result.phrases.filter((p) => changed.has(p.cueId));
    const ids = new Set(phrases.map((p) => p.id));
    if (subtitles.some((c) => c.phraseIds.some((id) => !ids.has(id)))) return frame;
    return { ...frame, delta: true, result: { ...result, subtitles, phrases } };
  };
}

export function applyCaptionUpdate(
  previous: LearningSubtitleResult | undefined,
  frame: PartialFrame,
): LearningSubtitleResult {
  const { result } = frame;
  if (!frame.delta) return result;
  if (
    !previous ||
    previous.videoId !== result.videoId ||
    previous.workflowVersion !== result.workflowVersion ||
    previous.sourceLanguage !== result.sourceLanguage
  )
    throw Error("Missing subtitle snapshot");
  const changes = new Map(result.subtitles.map((c) => [c.id, c]));
  const phrases = previous.phrases
    .filter((p) => !changes.has(p.cueId))
    .concat(result.phrases)
    .sort((a, b) => a.cueId - b.cueId);
  let applied = 0;
  const subtitles = previous.subtitles.map((c) => {
    const next = changes.get(c.id);
    if (!next) return c;
    if (c.startMs !== next.startMs || c.endMs !== next.endMs) throw Error("Subtitle timing changed");
    applied++;
    return next;
  });
  if (applied !== result.subtitles.length) throw Error("Unknown subtitle update");
  return { ...result, subtitles, phrases };
}
