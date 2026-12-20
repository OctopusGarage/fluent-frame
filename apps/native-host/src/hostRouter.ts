import { loadReviewedText } from "./reviewedText.js";
import { parseHostRequest, type HostResponse } from "@fluent-frame/shared";
import { scopeTranslation } from "./translationConfig.js";
import { loadHostConfig } from "./config.js";
import { handleParsedRequest } from "./hostRequestHandlers.js";
import { createLogger } from "./logger.js";

export async function handleRequest(input: unknown, emit?: (response: HostResponse) => void, playback?: import("./playbackRunner.js").Playback): Promise<HostResponse> {
  let request;
  let config = loadHostConfig();
  const logger = createLogger(config.logFile);
  try {
    const wire = input as { type?: unknown; request?: unknown; translation?: unknown; id?: unknown };
    if (wire?.type === "translateV1" || wire?.type === "translateV2") {
      request = parseHostRequest(wire.request);
      if (request.id !== wire.id || wire.translation === undefined) throw Error("Invalid translation request");
      config = scopeTranslation(config, wire.translation);
    } else {
      request = parseHostRequest(input);
    }
  } catch (error) {
    await logger.log({
      level: "warn",
      component: "hostRouter",
      event: "request.rejected",
      message: "Rejected invalid native host request",
      details: { error },
    });
    return {
      id: request?.id ?? "unknown",
      ok: false,
      type: "error",
      code: "BAD_REQUEST",
      message: error instanceof Error ? error.message : "Invalid request",
    };
  }

  await logger.log({
    level: "info",
    component: "hostRouter",
    event: "request.started",
    message: `Handling ${request.type}`,
    requestId: request.id,
    ...("videoId" in request ? { videoId: request.videoId } : {}),
    details: { type: request.type },
  });
  if (playback && request.type === "processVideo" && request.stream) config.playback = playback;
  const startedAt = Date.now();
  const review = request.type === "getCachedVideo" || request.type === "processVideo"
    ? await loadReviewedText(config, request.videoId)
    : (message: HostResponse) => message;
  const response = review(await handleParsedRequest(request, {
    config, logger, ...(emit ? { emit: (message: HostResponse) => emit(review(message)) } : {}),
  }));
  await logger.log({
    level: response.ok ? "info" : "error",
    component: "hostRouter",
    event: response.ok ? "request.completed" : "request.failed",
    message: response.ok ? `Handled ${request.type}` : `Failed ${request.type}`,
    requestId: request.id,
    ...("videoId" in request ? { videoId: request.videoId } : {}),
    details: {
      type: request.type,
      responseType: response.type,
      elapsedMs: Date.now() - startedAt,
      ...(!response.ok ? { code: response.code, errorMessage: response.message } : {}),
    },
  });
  return response;
}
