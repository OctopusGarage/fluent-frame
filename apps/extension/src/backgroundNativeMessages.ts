import type { HostRequest, HostResponse } from "@fluent-frame/shared";
import {
  createCancelQueueJobRequest,
  createEnqueueVideoRequest,
  createGetPersonalNotesRequest,
  createGetQueueRequest,
  createHealthCheckRequest,
  createListPlaylistRequest,
  createListCachedVideosRequest,
  createMarkCachedVideoWatchedRequest,
  createProcessVideoRequest,
  createRemoveQueueJobRequest,
  createRetryQueueJobRequest,
  createSavePersonalNotesRequest,
} from "./backgroundRequests.js";
import {
  createExtensionErrorResponse,
  createErrorResponse,
  normalizeExtensionError,
  sendNativeRequest,
  type NativeClientRuntime,
} from "./nativeHostClient.js";
import { isBackgroundMessage } from "./backgroundMessages.js";

export type NativeMessageRuntime = NativeClientRuntime & {
  onMessage: {
    addListener(
      callback: (message: unknown, sender: unknown, sendResponse: (response: HostResponse) => void) => boolean,
    ): void;
  };
};

type BackgroundMessage = Record<string, unknown>;
type NativeBackgroundMessage =
  | { type: "getQueue" }
  | { type: "listPlaylist"; playlistId: unknown }
  | { type: "listCachedVideos" }
  | { type: "markCachedVideoWatched"; videoId: unknown; captionLanguage?: unknown; title?: unknown }
  | { type: "enqueueVideo"; videoId: unknown; url?: unknown; title?: unknown }
  | { type: "cancelQueueJob"; jobId: unknown; claimId: unknown }
  | { type: "removeQueueJob"; jobId: unknown }
  | { type: "retryQueueJob"; jobId: unknown }
  | { type: "healthCheck"; allowCached?: boolean }
  | { type: "getPersonalNotes" }
  | { type: "savePersonalNotes"; notes: unknown }
  | { type: "processCurrentVideo"; videoId: unknown; regenerate?: boolean; refreshSource?: boolean };
type NativeMessageHandler<Message extends NativeBackgroundMessage = NativeBackgroundMessage> = (
  runtime: NativeMessageRuntime,
  message: Message,
  sendResponse: (response: HostResponse) => void,
) => true | false;
type NativeMessageHandlers = {
  [MessageType in NativeBackgroundMessage["type"]]: NativeMessageHandler<
    Extract<NativeBackgroundMessage, { type: MessageType }>
  >;
};

function forwardNativeRequest(
  runtime: NativeMessageRuntime,
  request: HostRequest,
  sendResponse: (response: HostResponse) => void,
  allowCached = false,
): true {
  sendNativeRequest(runtime, request, allowCached).then(sendResponse, (error) => {
    const extensionError = normalizeExtensionError(error);
    sendResponse(createErrorResponse(request.id, extensionError.code, extensionError.message));
  });
  return true;
}

function forwardCreatedNativeRequest(
  runtime: NativeMessageRuntime,
  createRequest: () => HostRequest,
  sendResponse: (response: HostResponse) => void,
): true | false {
  try {
    return forwardNativeRequest(runtime, createRequest(), sendResponse);
  } catch (error) {
    sendResponse(createExtensionErrorResponse(error));
    return false;
  }
}

const nativeMessageHandlers = {
  getQueue: (runtime, _message, sendResponse) => {
    return forwardNativeRequest(runtime, createGetQueueRequest(), sendResponse);
  },
  listPlaylist: (runtime, message, sendResponse) =>
    forwardCreatedNativeRequest(runtime, () => createListPlaylistRequest(message.playlistId), sendResponse),
  listCachedVideos: (runtime, _message, sendResponse) => {
    return forwardNativeRequest(runtime, createListCachedVideosRequest(), sendResponse);
  },
  markCachedVideoWatched: (runtime, message, sendResponse) => {
    return forwardCreatedNativeRequest(
      runtime,
      () => createMarkCachedVideoWatchedRequest({
        videoId: message.videoId,
        captionLanguage: message.captionLanguage,
        title: message.title,
      }),
      sendResponse,
    );
  },
  enqueueVideo: (runtime, message, sendResponse) => {
    return forwardCreatedNativeRequest(
      runtime,
      () => createEnqueueVideoRequest({
        videoId: message.videoId,
        url: message.url,
        title: message.title,
      }),
      sendResponse,
    );
  },
  cancelQueueJob: (runtime, message, sendResponse) => {
    return forwardCreatedNativeRequest(runtime, () => createCancelQueueJobRequest(message.jobId,message.claimId), sendResponse);
  },
  removeQueueJob: (runtime, message, sendResponse) => {
    return forwardCreatedNativeRequest(runtime, () => createRemoveQueueJobRequest(message.jobId), sendResponse);
  },
  retryQueueJob: (runtime, message, sendResponse) => {
    return forwardCreatedNativeRequest(runtime, () => createRetryQueueJobRequest(message.jobId), sendResponse);
  },
  healthCheck: (runtime, message, sendResponse) => {
    return forwardNativeRequest(runtime, createHealthCheckRequest(), sendResponse, message.allowCached === true);
  },
  getPersonalNotes: (runtime, _message, sendResponse) => {
    return forwardNativeRequest(runtime, createGetPersonalNotesRequest(), sendResponse);
  },
  savePersonalNotes: (runtime, message, sendResponse) => {
    return forwardCreatedNativeRequest(runtime, () => createSavePersonalNotesRequest(message.notes), sendResponse);
  },
  processCurrentVideo: (runtime, message, sendResponse) => {
    return forwardCreatedNativeRequest(runtime, () => createProcessVideoRequest(message.videoId, false, message.regenerate === true, message.refreshSource === true), sendResponse);
  },
} satisfies NativeMessageHandlers;

function isNativeBackgroundMessage(message: BackgroundMessage): message is NativeBackgroundMessage {
  return typeof message.type === "string" && message.type in nativeMessageHandlers;
}

export function registerNativeMessageListener(runtime: NativeMessageRuntime): void {
  runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!isBackgroundMessage(message)) {
      return false;
    }

    if (!isNativeBackgroundMessage(message)) {
      return false;
    }

    const handler = nativeMessageHandlers[message.type] as NativeMessageHandler<typeof message>;
    return handler(runtime, message, sendResponse);
  });
}
