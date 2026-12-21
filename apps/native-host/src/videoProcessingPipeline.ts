import { supplement } from "./rosterHints.js";
import { sportsReference } from "./sportsReference.js";
import type { RawSubtitleCue } from "@fluent-frame/shared";
import { footballReference } from "./footballReference.js";
import { readCacheMetadata } from "./cache.js";
import { readVideoReference, type VideoContext } from "./videoContext.js";
import { formatCue } from "./agentBatcher.js";
import type { LearningSubtitleResult } from "@fluent-frame/shared";
import { scopeTranslation } from "./translationConfig.js";
import { scheduleCaptions } from "./playbackRunner.js";
import { reviewNames } from "./nameReview.js";
import { chat, createTranslationRunner } from "./translationRunner.js";
import { createConfiguredRunner } from "./agentRunner.js";
import { backfillRemoteCache } from "./cacheBackfill.js";
import { readCachedCaptions, writeCachedCaptions } from "./captionCache.js";
import { downloadCaptions } from "./captionDownloader.js";
import type { HostConfig } from "./config.js";
import { processVideo, type ProcessVideoEvent, type ProcessVideoOutput } from "./processor.js";
import { createRemoteCacheProvider } from "./remoteCache.js";

export type VideoProcessingPipelineInput = {
  sportsLookup?: boolean;
  regenerate?: boolean;
  refreshSource?: boolean;
  videoId: string;
  captionLanguage: string;
  title?: string;
  pageNames?: string[];
  onEvent?: (event: ProcessVideoEvent) => Promise<void> | void;
  onPartialResult?: (
    result: LearningSubtitleResult,
    progress: { completedBatches: number; totalBatches: number },
  ) => Promise<void> | void;
};

export async function runVideoProcessingPipeline(
  config: HostConfig,
  input: VideoProcessingPipelineInput,
): Promise<ProcessVideoOutput> {
  const scope = config.translation;
  const preview = scope?.settings.enhance;
  const raw = scope?.learningModel
    ? createTranslationRunner(config, {
        ...scope,
        model: scope.learningModel,
        settings: { ...scope.settings, engine: "api", mode: "learn", enhance: false },
      })
    : scope && !preview
      ? createTranslationRunner(config, scope)
      : await createConfiguredRunner(config.agent, config);
  const plain = !!scope && !preview && scope.settings.mode !== "learn";
  const parallel = scope && ["api", "cloud"].includes(scope.settings.engine);
  // Resolve once, only after the result cache misses. Share across learning and refinement.
  let context: Promise<VideoContext> | undefined;
  let usedSports = false;
  let sourceCues: RawSubtitleCue[] | undefined;
  let available: VideoContext["reference"];
  function loadContext(cues: RawSubtitleCue[]) {
    return context ??= Promise.all([
      readVideoReference(config.dataDir, input.videoId),
      input.title ? undefined : readCacheMetadata(config.cacheDir, input.videoId, input.captionLanguage).catch(() => undefined),
    ]).then(async ([reference, metadata]) => {
      const title = input.title || metadata?.title || "";
      const base = { title, names: input.pageNames ?? [] };
      sourceCues = cues;
      available = reference;
      if (input.sportsLookup) {
        const sports = await sportsReference(config.dataDir, title, cues, config.playback?.signal, input.refreshSource);
        const onReference = () => { usedSports = true; };
        if (sports.reference) {
          available = supplement(reference, sports.reference);
          return { ...base, reference: available, onReference };
        }
        if (sports.lookup) {
          void sports.lookup.then(remote => { if (remote) available = supplement(reference, remote); });
          return { ...base, ...(reference ? { reference } : {}), lookup: sports.lookup, onReference };
        }
      }
      if (reference) return { ...base, reference };
      const token = process.env.FF_FOOTBALL_DATA_TOKEN;
      return token ? { ...base, lookup: footballReference(title, token, config.playback?.signal) } : base;
    });
  }
  const scheduled = scheduleCaptions(
    raw,
    config.playback,
    scope?.learningModel || (parallel && !preview) ? 2 : 1,
    plain,
    !plain || scope?.settings.mode === "refine" ? loadContext : undefined,
  );
  const generate: typeof raw = async (text, options = {}) => {
    if (!scope || !preview) return scheduled(text, options);
    const { learningProfile, ...settings } = scope.settings;
    const quick = scopeTranslation(
      { ...config, cacheDir: scope.captions, remoteCache: { enabled: false } },
      { ...settings, enhance: false },
    );
    const fast = async () => {
      const translated = await processVideo(input.videoId, input.captionLanguage, {
        cacheDir: quick.cacheDir,
        regenerate: input.regenerate === true,
        previewOnly: input.regenerate === true,
        usedSports: () => usedSports,
        cueProgress: true,
        verifySource: true,
        readCachedCaptions: async () => text,
        downloadCaptions: async () => text,
        runAgent: scheduleCaptions(
          createTranslationRunner(quick, quick.translation!),
          config.playback,
          parallel ? 2 : 1,
          true,
          settings.mode === "refine" ? loadContext : undefined,
        ),
        onPartialResult: async (_, progress) => options.onPreview?.(progress),
      });
      if (translated.cacheHit || translated.mode === "partialFallback") {
        const subtitles = translated.result.subtitles.filter((s) => s.chinese);
        if (subtitles.length)
          await options.onPreview?.({
            output: { translationOnly: true, subtitles, phrases: [] },
            completedBatches: 1,
            totalBatches: 1,
          });
      }
    };
    const [learning, translation] = await Promise.allSettled([scheduled(text, options), fast()]);
    if (learning.status === "fulfilled") return learning.value;
    if (translation.status === "rejected") throw translation.reason;
    throw learning.reason;
  };
  const runAgent: typeof raw = async (text, options) => {
    const output = await generate(text, options);
    const model = scope?.learningModel ?? (!preview && !plain ? scope?.model : undefined);
    const playback = config.playback;
    if (!model || !available?.sport || !sourceCues || playback?.cancelled) return output;
    const reviewed = await reviewNames(output, sourceCues, available, prompt => {
      const timeout = AbortSignal.timeout(20000);
      const signal = playback?.signal ? AbortSignal.any([timeout,playback.signal]) : timeout;
      return chat(model, prompt, signal, undefined, undefined, false);
    }).catch(()=>output);
    playback?.signal?.throwIfAborted();
    return reviewed;
  };
  const remoteCache = createRemoteCacheProvider(config.remoteCache);
  return processVideo(input.videoId, input.captionLanguage, {
    regenerate: input.regenerate === true,
    refreshSource: input.refreshSource === true,
    usedSports: () => usedSports,
    cacheDir: config.cacheDir,
    cueProgress: true,
    verifySource: Boolean(config.translation),
    ...(input.title ? { title: input.title } : {}),
    ...(remoteCache ? { remoteCache } : {}),
    readCachedCaptions: (videoId, captionLanguage) =>
      readCachedCaptions(config.translation?.captions ?? config.cacheDir, videoId, captionLanguage),
    writeCachedCaptions: (videoId, captionLanguage, captionText) =>
      writeCachedCaptions(config.translation?.captions ?? config.cacheDir, videoId, captionLanguage, captionText),
    async downloadCaptions(videoId, captionLanguage) {
      const playback = config.playback;
      const track = captionLanguage === "en" ? await playback?.requestCaptions?.(videoId) : undefined;
      playback?.signal?.throwIfAborted();
      if (track) return track.cues.map((cue, i) => formatCue({ ...cue, id: i + 1 })).join("\n\n");
      return downloadCaptions(videoId, captionLanguage, config.ytDlpPath);
    },
    runAgent,
    ...(input.onEvent ? { onEvent: input.onEvent } : {}),
    ...(input.onPartialResult ? { onPartialResult: input.onPartialResult } : {}),
    ...(remoteCache
      ? {
          backfillRemoteCache: (result: LearningSubtitleResult) =>
            backfillRemoteCache({ cacheDir: config.cacheDir, remoteCache, syncedResults: [result] }),
        }
      : {}),
  });
}
