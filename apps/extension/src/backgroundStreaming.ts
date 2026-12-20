import type { HostRequest, HostResponse } from "@fluent-frame/shared";
import { createProcessVideoRequest } from "./backgroundRequests.js";
import {
  createExtensionErrorResponse,
  createErrorResponse,
  streamNativeRequest,
  type NativeClientRuntime,
  type RuntimePort,
} from "./nativeHostClient.js";
import { isBackgroundMessage } from "./backgroundMessages.js";

export type StreamingRuntime = NativeClientRuntime & {
  onConnect?: {
    addListener(callback: (port: RuntimePort) => void): void;
  };
};

function postToContentPort(contentPort: RuntimePort, response: HostResponse): boolean {
  try {
    contentPort.postMessage(response);
    return true;
  } catch {
    return false;
  }
}

export function registerStreamingPortListener(runtime: StreamingRuntime): void {
  runtime.onConnect?.addListener((contentPort) => {
    if (contentPort.name !== "fluent-frame-process-video") {
      return;
    }
    let nativeStream: ReturnType<typeof streamNativeRequest> | undefined;

    contentPort.onMessage.addListener((message: unknown) => {
      if (isBackgroundMessage(message) && message.type === "seek" && typeof message.positionMs === "number") {
        nativeStream?.seek?.(message.positionMs);
        return;
      }
      if (nativeStream || !isBackgroundMessage(message) || message.type !== "processCurrentVideoStream") {
        return;
      }
      let request: HostRequest;
      try {
        request = createProcessVideoRequest(message.videoId, true);
      } catch (error) {
        postToContentPort(contentPort, createExtensionErrorResponse(error));
        return;
      }
      nativeStream = streamNativeRequest(
        runtime,
        request,
        {
          onMessage(response) {
            if (!postToContentPort(contentPort, response)) {
              nativeStream?.disconnect();
              nativeStream = undefined;
            }
          },
          onDisconnectBeforeTerminal(requestId, reason) {
            postToContentPort(
              contentPort,
              createErrorResponse(
                requestId,
                "NATIVE_HOST_DISCONNECTED",
                reason && reason !== "Native host has exited."
                  ? reason
                  : "Local helper disconnected before generation finished.",
              ),
            );
          },
        },
        typeof message.positionMs === "number" ? message.positionMs : undefined,
        message.captionUpdates === true,
      );
    });

    contentPort.onDisconnect.addListener(() => {
      nativeStream?.disconnect();
      nativeStream = undefined;
    });
  });
}
