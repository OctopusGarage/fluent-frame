import { sourceDigest } from "./sourceDigest.js";
import {
  assertBatchOutput,
  parseSrt,
  WORKFLOW_VERSION,
  type LearningSubtitleResult,
  type SubtitleCue,
} from "@fluent-frame/shared";
import type { AgentBatchProgress, AgentRunner } from "./agentTypes.js";
import {
  clearCachedPartialResult,
  clearCachedResult,
  readCachedPartialResult,
  readCacheEntry,
  writeCachedPartialResult,
  writeCachedResult,
  writeCachedVideoTitle,
} from "./cache.js";
import { prepareCaptionBatches } from "./agentBatcher.js";
import type { RemoteCacheProvider } from "./remoteCache.js";

export type ProcessVideoMode = "cache" | "remoteCache" | "generated" | "partialFallback" | "sourceFallback";

export type ProcessVideoEvent =
  | {
      type: "cacheStatus";
      localResult: boolean;
      remoteResult: boolean;
      partialResult: boolean;
      cachedBatches: number;
      totalBatches?: number;
    }
  | { type: "partialResult"; study?: boolean; result: LearningSubtitleResult; completedBatches: number; totalBatches: number }
  | { type: "fallback"; mode: Extract<ProcessVideoMode, "partialFallback" | "sourceFallback">; reason: string };

export type ProcessVideoDeps = {
  regenerate?: boolean;
  refreshSource?: boolean;
  previewOnly?: boolean;
  cacheDir: string;
  verifySource?: boolean;
  cueProgress?: boolean;
  title?: string;
  remoteCache?: RemoteCacheProvider;
  readCachedCaptions?: (videoId: string, captionLanguage: string) => Promise<string | undefined>;
  writeCachedCaptions?: (videoId: string, captionLanguage: string, captionText: string) => Promise<void>;
  downloadCaptions: (videoId: string, captionLanguage: string) => Promise<string>;
  runAgent: AgentRunner;
  onEvent?: (event: ProcessVideoEvent) => Promise<void> | void;
  usedSports?: () => boolean;
  onPartialResult?: (result: LearningSubtitleResult, progress: AgentBatchProgress) => Promise<void> | void;
  backfillRemoteCache?: (result: LearningSubtitleResult) => Promise<unknown>;
};

export type ProcessVideoOutput = {
  result: LearningSubtitleResult;
  cacheHit: boolean;
  mode: ProcessVideoMode;
  fallbackReason?: string;
};

function mergeWithSourceCues(source: readonly SubtitleCue[], subtitles: SubtitleCue[]): SubtitleCue[] {
  const subtitleById = new Map(subtitles.map((subtitle) => [subtitle.id, subtitle]));
  return source.map((sourceCue) => {
    const subtitle = subtitleById.get(sourceCue.id);
    return subtitle
      ? { ...subtitle, startMs: sourceCue.startMs, endMs: sourceCue.endMs }
      : sourceCue;
  });
}

function sourceSubtitles(captionText: string): SubtitleCue[] {
  return parseSrt(captionText).map((sourceCue) => ({
    id: sourceCue.id,
    startMs: sourceCue.startMs,
    endMs: sourceCue.endMs,
    english: sourceCue.text,
    chinese: "",
    phraseIds: [],
  }));
}

function buildLearningSubtitleResult(
  videoId: string,
  captionLanguage: string,
  source: SubtitleCue[],
  agentOutput: { subtitles: SubtitleCue[]; phrases: LearningSubtitleResult["phrases"] } | undefined,
): LearningSubtitleResult {
  return {
    videoId,
    sourceLanguage: captionLanguage,
    workflowVersion: WORKFLOW_VERSION,
    generatedAt: new Date().toISOString(),
    subtitles: agentOutput ? mergeWithSourceCues(source, agentOutput.subtitles) : source,
    phrases: agentOutput?.phrases ?? [],
  };
}

export async function processVideo(
  videoId: string,
  captionLanguage: string,
  deps: ProcessVideoDeps,
): Promise<ProcessVideoOutput> {
  const refresh = deps.regenerate && deps.refreshSource;
  const source = !refresh && deps.verifySource ? await deps.readCachedCaptions?.(videoId, captionLanguage) : undefined;
  const matches = (result: LearningSubtitleResult) => !source || result.sourceDigest === sourceDigest(source);
  const cached = deps.regenerate ? { status: "miss" as const } : await readCacheEntry(deps.cacheDir, videoId, captionLanguage);
  if (cached.status === "hit" && matches(cached.result)) {
    await writeCachedVideoTitle(deps.cacheDir, videoId, captionLanguage, deps.title).catch(() => undefined);
    await deps.onEvent?.({
      type: "cacheStatus",
      localResult: true,
      remoteResult: false,
      partialResult: false,
      cachedBatches: 0,
    });
    return { result: cached.result, cacheHit: true, mode: "cache" };
  }
  if (cached.status === "corrupt") {
    await clearCachedResult(deps.cacheDir, videoId, captionLanguage);
  } else if (cached.status === "fatal") {
    throw cached.error;
  }

  const remoteResult = deps.regenerate ? undefined : await deps.remoteCache?.readResult(videoId, captionLanguage).catch(() => undefined);
  if (remoteResult && matches(remoteResult)) {
    await deps.onEvent?.({
      type: "cacheStatus",
      localResult: false,
      remoteResult: true,
      partialResult: false,
      cachedBatches: 0,
    });
    await writeCachedResult(deps.cacheDir, remoteResult);
    await writeCachedVideoTitle(deps.cacheDir, videoId, captionLanguage, deps.title).catch(() => undefined);
    return { result: remoteResult, cacheHit: true, mode: "remoteCache" };
  }

  const cachedCaptionText =
    refresh ? undefined : source ?? (await deps.readCachedCaptions?.(videoId, captionLanguage).catch(() => undefined));
  const captionText = cachedCaptionText ?? (await deps.downloadCaptions(videoId, captionLanguage));
  const fallbackSubtitles = sourceSubtitles(captionText);
  if (fallbackSubtitles.length === 0) {
    throw new Error("No subtitles parsed from downloaded captions");
  }
  if (!cachedCaptionText && !refresh) {
    await deps.writeCachedCaptions?.(videoId, captionLanguage, captionText).catch(() => undefined);
  }
  const digest = deps.verifySource ? { sourceDigest: sourceDigest(captionText) } : {};
  let cachedPartial = deps.regenerate ? undefined : await readCachedPartialResult(deps.cacheDir, videoId, captionLanguage).catch(() => undefined);
  if (cachedPartial && deps.verifySource && cachedPartial.result.sourceDigest !== digest.sourceDigest)
    cachedPartial = undefined;
  // Older checkpoints can include cues discarded by today's parser. Resuming
  // them would count missing IDs as completed work and stall playback.
  if (cachedPartial) {
    const ids = new Set(fallbackSubtitles.map((cue) => cue.id));
    if (cachedPartial.output.subtitles.some((cue) => !ids.has(cue.id))) cachedPartial = undefined;
  }
  const totalBatches = deps.cueProgress ? fallbackSubtitles.length : prepareCaptionBatches(captionText).length;
  await deps.onEvent?.({
    type: "cacheStatus",
    localResult: false,
    remoteResult: false,
    partialResult: Boolean(cachedPartial),
    cachedBatches: (deps.cueProgress ? cachedPartial?.output.subtitles.length : cachedPartial?.completedBatches) ?? 0,
    totalBatches,
  });
  let lastSuccessfulAgentOutput: Awaited<ReturnType<AgentRunner>> | undefined;
  if (cachedPartial) {
    lastSuccessfulAgentOutput = cachedPartial.output;
    await deps.onEvent?.({
      type: "partialResult",
      result: cachedPartial.result,
      completedBatches: cachedPartial.completedBatches,
      totalBatches: cachedPartial.totalBatches,
    });
  }
  // Reuse the last committed timeline while the next batch streams. Never write
  // a speculative preview into this snapshot or the on-disk checkpoint.
  let committed = lastSuccessfulAgentOutput
    ? buildLearningSubtitleResult(videoId, captionLanguage, fallbackSubtitles, lastSuccessfulAgentOutput)
    : undefined;
  let preview: LearningSubtitleResult | undefined;
  const sportsSource = () => deps.usedSports?.() || cachedPartial?.result.sportsSource === "sportscore"
    ? { sportsSource: "sportscore" as const } : {};
  function withPreview(result: LearningSubtitleResult, preferLearning = false) {
    result = { ...result, ...sportsSource() };
    if (!preview) return result;
    // Both arrays were projected onto the same source order, even for sparse IDs.
    const prior = preview.subtitles;
    const retained = new Set<number>();
    const subtitles = result.subtitles.map((cue, index) => {
      const old = prior[index];
      if (!old?.chinese || (cue.chinese && !(preferLearning && old.phraseIds.length && !cue.phraseIds.length))) return cue;
      retained.add(cue.id);
      return old;
    });
    const phrases = [...result.phrases, ...preview.phrases.filter(p=>retained.has(p.cueId))];
    return {...result,subtitles,phrases:phrases.sort((a,b)=>a.cueId-b.cueId)};
  }
  const runnerOptions: Parameters<AgentRunner>[1] = {
    async onPreview({ output, completedBatches, totalBatches }) {
      const update = buildLearningSubtitleResult(videoId, captionLanguage, fallbackSubtitles, output);
      preview = withPreview(update,true);
      await deps.onEvent?.({
        type: "partialResult",
        result: committed ? withPreview(committed) : preview,
        completedBatches,
        totalBatches,
      });
    },
    async onBatch(progress) {
      lastSuccessfulAgentOutput = progress.output;
      const partialResult = {
        ...buildLearningSubtitleResult(videoId, captionLanguage, fallbackSubtitles, progress.output),
        ...sportsSource(),
        ...digest,
      };
      committed = partialResult;
      if (!deps.regenerate) await writeCachedPartialResult(deps.cacheDir, partialResult, progress).catch(() => undefined);
      await deps.onEvent?.({
        type: "partialResult",
        result: withPreview(partialResult),
        ...(!progress.output.translationOnly && deps.cueProgress ? { study: true } : {}),
        completedBatches: progress.completedBatches,
        totalBatches: progress.totalBatches,
      });
      await deps.onPartialResult?.(partialResult, progress);
    },
  };
  if (cachedPartial) {
    runnerOptions.resumeFrom = cachedPartial;
  }
  const agentOutput = await deps.runAgent(captionText, runnerOptions).catch(async (error: unknown) => {
    const reason = error instanceof Error ? error.message : "Local agent failed";
    return { error: reason } as const;
  });
  const agentFailure = agentOutput && "error" in agentOutput ? agentOutput.error : undefined;
  const successfulAgentOutput = agentOutput && !("error" in agentOutput) ? agentOutput : undefined;
  const bestAgentOutput = successfulAgentOutput ?? lastSuccessfulAgentOutput;
  if (bestAgentOutput) {
    assertBatchOutput(bestAgentOutput);
  }
  const rawResult: LearningSubtitleResult = bestAgentOutput
    ? buildLearningSubtitleResult(videoId, captionLanguage, fallbackSubtitles, bestAgentOutput)
    : {
        videoId,
        sourceLanguage: captionLanguage,
        workflowVersion: WORKFLOW_VERSION,
        generatedAt: new Date().toISOString(),
        subtitles: fallbackSubtitles,
        phrases: [],
      };
  const result = { ...withPreview(rawResult), ...digest };
  if (successfulAgentOutput && !deps.previewOnly) {
    // Keep the previous source and its digest valid until generation succeeds.
    await writeCachedResult(deps.cacheDir, result);
    if (refresh) await deps.writeCachedCaptions?.(videoId, captionLanguage, captionText);
    await writeCachedVideoTitle(deps.cacheDir, videoId, captionLanguage, deps.title).catch(() => undefined);
    await clearCachedPartialResult(deps.cacheDir, videoId, captionLanguage).catch(() => undefined);
    const remoteWrite = await deps.remoteCache?.writeResult(result).catch(() => false);
    if (deps.remoteCache && remoteWrite !== false) {
      await deps.backfillRemoteCache?.(result).catch(() => undefined);
    }
  }
  const mode: ProcessVideoMode = successfulAgentOutput
    ? "generated"
    : bestAgentOutput || preview
      ? "partialFallback"
      : "sourceFallback";
  if (agentFailure && mode !== "generated") {
    await deps.onEvent?.({ type: "fallback", mode, reason: agentFailure });
  }
  return {
    result,
    cacheHit: false,
    mode,
    ...(agentFailure && mode !== "generated" ? { fallbackReason: agentFailure } : {}),
  };
}
