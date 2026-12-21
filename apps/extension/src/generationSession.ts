import type { LearningSubtitleResult } from "@fluent-frame/shared";
import type { CoachUi } from "./ui.js";
import { estimateGenerationDuration, formatDuration, writeGenerationRecord } from "./generationHistory.js";
import { generationProgressMessage } from "./generationProgress.js";
import type {
  ActiveLearningGeneration,
  LearningGenerationClient,
  LearningGenerationResultMeta,
} from "./learningGenerationClient.js";

type CacheProgress = {
  localResult: boolean;
  remoteResult: boolean;
  partialResult: boolean;
  cachedBatches: number;
  totalBatches?: number;
};

export type VideoLearningSession = {
  active(): boolean;
  start(videoId: string, regenerate?: boolean | "force"): void;
  cancel(): void;
  handleNavigation(videoId: string | undefined): void;
};

export type VideoLearningSessionDeps = {
  doc: Document;
  win: Window;
  generationClient: LearningGenerationClient;
  ui: CoachUi;
  currentVideoId(): string | undefined;
  markVideoWatched?(videoId: string, captionLanguage: string): void;
  engine?(): string | undefined;
  onFailure?(message: string): void;
  onProvider?(provider: string): void;
  onRunning?(running: boolean): void;
  onProgress?(ready: number, total: number): void;
  onComplete?(state: "complete" | "partial", study: boolean): void;
  reconcilePlayerUi(): void;
};

export function createVideoLearningSession(deps: VideoLearningSessionDeps): VideoLearningSession {
  let latestRequestSequence = 0;
  let progressTimer: number | undefined;
  let activeGeneration:
    | {
        videoId: string;
        requestSequence: number;
        startedMs: number;
        request?: ActiveLearningGeneration;
        disconnecting: boolean;
        statusPrefix?: string;
        study?: { first: number; since: number; at: number; count: number; total: number };
        cache?: CacheProgress;
      }
    | undefined;
  let lastVideoId = deps.currentVideoId();

  function stopGenerationProgress(): void {
    if (progressTimer !== undefined) {
      const clear = deps.win.clearInterval ?? deps.doc.defaultView?.clearInterval ?? globalThis.clearInterval;
      clear(progressTimer);
      progressTimer = undefined;
    }
  }

  function statusMessage(startedMs: number, estimate: string | undefined): string {
    const study = activeGeneration?.study;
    let suffix = generationProgressMessage(startedMs, estimate);
    if (study) {
      const now = Date.now();
      const span = study.at - study.since;
      const gained = study.count - study.first;
      suffix = study.count + "/" + study.total + " studied · elapsed " + formatDuration(now - startedMs);
      if (study.count < study.total && now - study.at >= 90000) {
        suffix += " · Slow generation. Check the engine.";
      } else if (span >= 5000 && gained > 0 && study.count < study.total) {
        suffix += " · " + (60000 * gained / span).toFixed(1) + " cues/min · Remaining ~" +
          formatDuration((study.total - study.count) * span / gained);
      }
    }
    return activeGeneration?.statusPrefix ? `${activeGeneration.statusPrefix} · ${suffix}` : suffix;
  }

  function startGenerationProgress(startedMs: number, estimate: string | undefined): void {
    stopGenerationProgress();
    deps.ui.setProgress(statusMessage(startedMs, estimate));
    progressTimer = deps.win.setInterval(() => {
      deps.ui.setProgress(statusMessage(startedMs, estimate));
    }, 1000) as unknown as number;
  }

  function duration() {
    const seconds = deps.doc.querySelector("video")?.duration;
    return seconds && Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
  }
  function record(videoId: string, startedMs: number, status: "success" | "failed", cached = false): number {
    const seconds = duration();
    const engine = deps.engine?.();
    const finishedMs = Date.now();
    const elapsedMs = Math.max(0, finishedMs - startedMs);
    writeGenerationRecord(deps.win, {
      videoId,
      startedAt: new Date(startedMs).toISOString(),
      finishedAt: new Date(finishedMs).toISOString(),
      elapsedMs,
      ...(engine ? { engine } : {}),
      ...(seconds ? { duration: seconds } : {}),
      ...(cached ? { cached } : {}),
      status,
    });
    return elapsedMs;
  }

  function cancel(): void {
    if (!activeGeneration) {
      return;
    }
    latestRequestSequence++;
    activeGeneration.disconnecting = true;
    activeGeneration.request?.disconnect();
    activeGeneration = undefined;
    deps.onRunning?.(false);
    stopGenerationProgress();
  }

  function isStale(requestSequence: number, videoId: string): boolean {
    const currentVideoId = deps.currentVideoId();
    return requestSequence !== latestRequestSequence || currentVideoId !== videoId;
  }

  function finishFailure(videoId: string, startedMs: number, message: string): void {
    cancel();
    record(videoId, startedMs, "failed");
    deps.ui.setError(message);
    deps.onFailure?.(message);
  }

  function finishSuccess(videoId: string, startedMs: number, result: LearningSubtitleResult, cached = false): void {
    cancel();
    const elapsedMs = record(videoId, startedMs, "success", cached);
    deps.ui.setResult(
      result,
      `${result.sourceDigest && !result.phrases.length ? "Translated" : "Learning"} subtitles ready in ${formatDuration(elapsedMs)}`,
    );
    deps.onComplete?.("complete", result.phrases.length > 0);
    deps.markVideoWatched?.(result.videoId, result.sourceLanguage);
    deps.reconcilePlayerUi();
  }

  function finishIncomplete(
    videoId: string,
    startedMs: number,
    result: LearningSubtitleResult,
    meta: LearningGenerationResultMeta,
    regenerating: boolean,
  ): void {
    cancel();
    record(videoId, startedMs, "failed");
    const detail = meta.fallbackReason ? `: ${meta.fallbackReason}` : "";
    const pending = /^Learning captions pending: (\d+)\/(\d+)$/.exec(meta.fallbackReason ?? "");
    const message = regenerating
      ? `Regeneration incomplete. Previous saved results are unchanged${detail}`
      : pending
      ? `Study notes · ${Number(pending[2]) - Number(pending[1])}/${pending[2]} ready. Generate again to retry ${pending[1]}.`
      : meta.mode === "sourceFallback"
        ? `Source subtitles only${detail}`
        : `Partial subtitles saved${detail}`;
    deps.ui.setResult(result, message);
    if (!regenerating) deps.onComplete?.("partial", result.phrases.length > 0);
    deps.markVideoWatched?.(result.videoId, result.sourceLanguage);
    deps.reconcilePlayerUi();
  }

  function cacheProgressPrefix(cache: CacheProgress, totalBatches?: number): string {
    if (cache.localResult || cache.remoteResult) return "Opening saved captions";
    const total = totalBatches ?? cache.totalBatches;
    if (cache.partialResult) return "Resuming · " + cache.cachedBatches + (total ? "/" + total : "") + " saved";
    return "Preparing current captions";
  }

  function startClientRequest(
    videoId: string,
    requestSequence: number,
    startedMs: number,
    estimate: string | undefined,
    regenerate: boolean | "force",
  ): void {
    const request = deps.generationClient.start(videoId, {
      ...(regenerate ? { regenerate } : {}),
      onProgress(progress) {
        if (isStale(requestSequence, videoId)) {
          return;
        }
        if (activeGeneration && progress.study && progress.totalBatches && progress.completedBatches !== undefined) {
          const previous = activeGeneration.study;
          const at = Date.now();
          const count = progress.completedBatches;
          activeGeneration.study = {
            first: previous?.first ?? count, since: previous?.since ?? at,
            at, count, total: progress.totalBatches,
          };
        }
        if (progress.provider) deps.onProvider?.(progress.provider);
        if (progress.cache) {
          activeGeneration = activeGeneration ? { ...activeGeneration, cache: progress.cache } : activeGeneration;
          activeGeneration = activeGeneration
            ? { ...activeGeneration, statusPrefix: cacheProgressPrefix(progress.cache, progress.totalBatches) }
            : activeGeneration;
        } else {
          if (activeGeneration && !progress.totalBatches) activeGeneration.statusPrefix = progress.message;
        }
        deps.ui.setProgress(statusMessage(startedMs, estimate));
      },
      onPartialResult(result) {
        if (isStale(requestSequence, videoId)) {
          return;
        }
        deps.ui.setResult(result, "Learning subtitles streaming...");
        const now = (deps.doc.querySelector("video")?.currentTime ?? 0) * 1000;
        let until = now;
        let ready = 0;
        let gap = false;
        for (const cue of result.subtitles) {
          if (cue.chinese) ready++;
          if (cue.endMs <= now || gap) continue;
          if (!cue.chinese) gap = true;
          else until = Math.max(until, cue.endMs);
        }
        deps.onProgress?.(ready, result.subtitles.length);
        const ahead = until > now ? formatDuration(until - now) + " ahead" : "Preparing current captions";
        if (activeGeneration)
          activeGeneration.statusPrefix = ahead + " · " + ready + "/" + result.subtitles.length + " translated";
        deps.ui.setProgress(statusMessage(startedMs, estimate));
        deps.reconcilePlayerUi();
      },
      onResult(result, meta) {
        if (!isStale(requestSequence, videoId)) {
          if (meta?.mode === "partialFallback" || meta?.mode === "sourceFallback") {
            finishIncomplete(videoId, startedMs, result, meta, Boolean(regenerate));
            return;
          }
          finishSuccess(videoId, startedMs, result, meta?.cacheHit);
        }
      },
      onError(message) {
        if (!isStale(requestSequence, videoId)) {
          finishFailure(videoId, startedMs, message);
        }
      },
      onDisconnect() {
        if (
          !activeGeneration ||
          activeGeneration.requestSequence !== requestSequence ||
          activeGeneration.disconnecting
        ) {
          return;
        }
        cancel();
        deps.ui.setError("Local helper disconnected before generation finished.");
      },
    });
    if (activeGeneration?.requestSequence === requestSequence) {
      activeGeneration.request = request;
    } else {
      request.disconnect();
    }
  }

  function start(videoId: string, regenerate: boolean | "force" = false): void {
    if (activeGeneration?.videoId === videoId) {
      deps.ui.setProgress(
        `Already generating this video · ${statusMessage(activeGeneration.startedMs, estimateGenerationDuration(deps.win, deps.engine?.(), duration()))}`,
      );
      return;
    }
    cancel();
    lastVideoId = videoId;
    const requestSequence = latestRequestSequence + 1;
    latestRequestSequence = requestSequence;
    const startedMs = Date.now();
    const estimate = estimateGenerationDuration(deps.win, deps.engine?.(), duration());
    activeGeneration = { videoId, requestSequence, startedMs, disconnecting: false };
    deps.ui.clearResult(
      estimate
        ? `Generating learning subtitles... ETA about ${estimate}`
        : "Generating learning subtitles... ETA after first run",
    );
    deps.onRunning?.(true);
    startGenerationProgress(startedMs, estimate);
    startClientRequest(videoId, requestSequence, startedMs, estimate, regenerate);
  }

  function handleNavigation(videoId: string | undefined): void {
    if (videoId !== lastVideoId) {
      lastVideoId = videoId;
      latestRequestSequence += 1;
      cancel();
      deps.ui.clearResult("Ready");
    }
  }

  return { active: () => Boolean(activeGeneration), start, cancel, handleNavigation };
}
