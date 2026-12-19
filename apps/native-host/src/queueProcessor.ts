import type { QueueJob } from "@fluent-frame/shared";
import type { HostConfig } from "./config.js";
import type { Logger } from "./logger.js";
import type { ProcessVideoOutput } from "./processor.js";
import type { QueueStore } from "./queueStore.js";
import { runVideoProcessingPipeline } from "./videoProcessingPipeline.js";

export function isQueueReadyOutput(mode: ProcessVideoOutput["mode"]): boolean {
  return mode === "generated" || mode === "cache" || mode === "remoteCache";
}

export function createQueuedJobProcessor(config: HostConfig, logger: Logger, store: QueueStore) {
  return async function processQueuedJob(job: QueueJob): Promise<void> {
    if (!job.claimId) throw new Error("Queue claim missing ownership ID");
    const claimId = job.claimId;
    await logger.log({
      level: "info",
      component: "queueProcessor",
      event: "generation.started",
      message: "Starting queued learning subtitle generation",
      jobId: job.id,
      videoId: job.videoId,
      details: { captionLanguage: job.captionLanguage, title: job.title },
    });
    const controller = new AbortController();
    const playback = {positionMs:0,cancelled:false,signal:controller.signal};
    const output = await runVideoProcessingPipeline({...config,playback}, {
      videoId: job.videoId,
      captionLanguage: job.captionLanguage,
      ...(job.title ? { title: job.title } : {}),
      async onPartialResult(_result, progress) {
        const updated = await store.markProgress(job.id, {
          completedBatches: progress.completedBatches,
          totalBatches: progress.totalBatches,
        }, claimId);
        if (!updated || updated.cancelRequested) {
          playback.cancelled = true;
          controller.abort();
          throw Error(updated ? "Stopped by you" : "Queue claim lost");
        }
        await logger.log({
          level: "info",
          component: "queueProcessor",
          event: "generation.batchCompleted",
          message: `Completed queued learning subtitle batch ${progress.completedBatches} of ${progress.totalBatches}`,
          jobId: job.id,
          videoId: job.videoId,
          details: {
            completedBatches: progress.completedBatches,
            totalBatches: progress.totalBatches,
          },
        });
      },
    });
    if (!isQueueReadyOutput(output.mode)) {
      await logger.log({
        level: "warn",
        component: "queueProcessor",
        event: "generation.fallback",
        message: "Queued learning subtitle generation produced a non-cacheable fallback",
        jobId: job.id,
        videoId: job.videoId,
        details: { mode: output.mode, fallbackReason: output.fallbackReason },
      });
      throw new Error(output.fallbackReason ?? "Learning subtitle generation failed");
    }
    await logger.log({
      level: "info",
      component: "queueProcessor",
      event: "generation.completed",
      message: "Queued learning subtitle generation completed",
      jobId: job.id,
      videoId: job.videoId,
      details: { mode: output.mode },
    });
  };
}
