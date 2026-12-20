import { applyCaptionUpdate } from "@fluent-frame/shared/dist/captionUpdates.js";
import type { HostResponse, LearningSubtitleResult } from "@fluent-frame/shared";
import { isExtensionContextInvalidated } from "./chromeRuntimeErrors.js";

export type LearningGenerationResultMeta = {
  mode?: Extract<HostResponse, { type: "result" }>["mode"];
  cacheHit?: boolean;
  fallbackReason?: string;
};

export type RuntimePort = {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: {
    addListener(listener: (message: unknown) => void): void;
  };
  onDisconnect: {
    addListener(listener: () => void): void;
  };
};

export type ContentScriptRuntime = {
  lastError: chrome.runtime.LastError | undefined;
  connect?(connectInfo?: { name?: string }): RuntimePort;
  onMessage?: {
    addListener(
      listener: (message: unknown, sender: unknown, sendResponse: (response: unknown) => void) => void | boolean,
    ): void;
  };
  sendMessage(message: unknown, callback: (response: HostResponse | undefined) => void): void;
};

export type LearningGenerationHandlers = {
  onProgress(progress: {
    message: string;
    completedBatches?: number;
    totalBatches?: number;
    activeBatch?: number;
    cache?: {
      localResult: boolean;
      remoteResult: boolean;
      partialResult: boolean;
      cachedBatches: number;
      totalBatches?: number;
    };
  }): void;
  onPartialResult(result: LearningSubtitleResult, progress: { completedBatches: number; totalBatches: number }): void;
  onResult(result: LearningSubtitleResult, meta?: LearningGenerationResultMeta): void;
  onError(message: string): void;
  onDisconnect(): void;
};

export type ActiveLearningGeneration = {
  disconnect(): void;
};

export type LearningGenerationClient = {
  start(videoId: string, handlers: LearningGenerationHandlers): ActiveLearningGeneration;
};

function connectionErrorMessage(error: unknown): string {
  return isExtensionContextInvalidated(error)
    ? "Extension was reloaded. Refresh this YouTube tab."
    : "Local helper failed";
}

function handleResponse(
  videoId: string,
  response: HostResponse | undefined,
  handlers: LearningGenerationHandlers,
): void {
  if (!response || !response.ok) {
    handlers.onError(response?.message ?? "Local helper failed");
    return;
  }
  if (response.type === "progress") {
    handlers.onProgress({
      message: response.progress.message,
      ...(response.progress.completedBatches === undefined
        ? {}
        : { completedBatches: response.progress.completedBatches }),
      ...(response.progress.totalBatches === undefined ? {} : { totalBatches: response.progress.totalBatches }),
      ...(response.progress.activeBatch === undefined ? {} : { activeBatch: response.progress.activeBatch }),
      ...(response.progress.cache === undefined ? {} : { cache: response.progress.cache }),
    });
    return;
  }
  if (response.type === "partialResult" && response.result.videoId === videoId) {
    handlers.onPartialResult(response.result, {
      completedBatches: response.completedBatches,
      totalBatches: response.totalBatches,
    });
    return;
  }
  if (response.type === "result" && response.result.videoId === videoId) {
    handlers.onResult(response.result, {
      ...(response.mode ? { mode: response.mode } : {}),
      ...(response.cacheHit === undefined ? {} : { cacheHit: response.cacheHit }),
      ...(response.fallbackReason ? { fallbackReason: response.fallbackReason } : {}),
    });
  }
}

export function createRuntimeLearningGenerationClient(
  runtime: ContentScriptRuntime,
  doc?: Document,
): LearningGenerationClient {
  return {
    start(videoId, handlers) {
      if (runtime.connect) {
        try {
          const port = runtime.connect({ name: "fluent-frame-process-video" });
          let snapshot: LearningSubtitleResult | undefined;
          port.onMessage.addListener((message: unknown) => {
            const frame = message as HostResponse | undefined;
            if (frame?.type === "partialResult" && frame.result.videoId === videoId) {
              try {
                snapshot = applyCaptionUpdate(snapshot, frame);
              } catch {
                handlers.onError("Subtitle stream out of sync. Start again.");
                return;
              }
              handlers.onPartialResult(snapshot, {
                completedBatches: frame.completedBatches,
                totalBatches: frame.totalBatches,
              });
              return;
            }
            handleResponse(videoId, frame, handlers);
          });
          const position = () => Math.round((doc?.querySelector("video")?.currentTime ?? 0) * 1000);
          let last = position();
          const tick = (event: Event) => {
            if (event.target !== doc?.querySelector("video")) return;
            if (Math.abs(position() - last) >= 15000) seek();
          };
          const seek = () => {
            last = position();
            try {
              port.postMessage({ type: "seek", positionMs: position() });
            } catch {
              detach();
            }
          };
          const detach = () => {
            doc?.removeEventListener("seeked", seek, true);
            doc?.removeEventListener("timeupdate", tick, true);
          };
          port.onDisconnect.addListener(() => {
            void runtime.lastError;
            detach();
            handlers.onDisconnect();
          });
          port.postMessage({
            type: "processCurrentVideoStream",
            videoId,
            ...(doc ? { positionMs: position(), captionUpdates: true } : {}),
          });
          doc?.addEventListener("seeked", seek, true);
          doc?.addEventListener("timeupdate", tick, true);
          return {
            disconnect() {
              detach();
              port.disconnect();
            },
          };
        } catch (error) {
          handlers.onError(connectionErrorMessage(error));
          return {
            disconnect() {},
          };
        }
      }
      try {
        runtime.sendMessage({ type: "processCurrentVideo", videoId }, (response: HostResponse | undefined) => {
          const error = runtime.lastError;
          if (error) {
            handlers.onError(error.message ?? "Local helper failed");
            return;
          }
          handleResponse(videoId, response, handlers);
        });
      } catch (error) {
        handlers.onError(connectionErrorMessage(error));
      }
      return {
        disconnect() {},
      };
    },
  };
}
