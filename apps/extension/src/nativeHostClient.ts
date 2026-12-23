import { readTranslationPreference } from "./translationPreference.js";
import {
  NATIVE_HOST_NAME,
  parseHostResponse,
  type HostRequest,
  type NativeRequest,
  type HostResponse,
} from "@fluent-frame/shared";
import { createRequestId } from "./requestId.js";

export type ExtensionError = {
  code: string;
  message: string;
};

export type RuntimePort = {
  name: string;
  sender?: chrome.runtime.MessageSender;
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: {
    addListener(callback: (message: unknown) => void): void;
  };
  onDisconnect: {
    addListener(callback: () => void): void;
  };
};

export type NativeClientRuntime = {
  lastError: chrome.runtime.LastError | undefined;
  connectNative?(hostName: string): RuntimePort;
  sendNativeMessage(hostName: string, request: NativeRequest, callback: (response: unknown) => void): void;
};

export type NativeStreamSink = {
  playerCaptions?: (videoId: string) => Promise<unknown>;
  onMessage(response: HostResponse): void;
  onDisconnectBeforeTerminal(requestId: string, reason?: string): void;
};

export function normalizeExtensionError(error: unknown): ExtensionError {
  return {
    code: "EXTENSION_ERROR",
    message: error instanceof Error ? error.message : "Unknown extension error",
  };
}

export function createErrorResponse(id: string, code: string, message: string): HostResponse {
  return { id, ok: false, type: "error", code, message };
}

export function createExtensionErrorResponse(error: unknown): HostResponse {
  const extensionError = normalizeExtensionError(error);
  return createErrorResponse(createRequestId(), extensionError.code, extensionError.message);
}

export function normalizeNativeResponse(expectedId: string, response: unknown): HostResponse {
  try {
    return parseHostResponse(expectedId, response);
  } catch {
    return createErrorResponse(expectedId, "INVALID_NATIVE_RESPONSE", "Invalid native host response");
  }
}

async function configuredRequest(request: HostRequest): Promise<NativeRequest> {
  if (request.type === "listPlaylist") return request;
  if (request.type === "processVideo") {
    const { sportsLookup } = await chrome.storage.local.get("sportsLookup");
    if (sportsLookup === true) request = { ...request, sportsLookup: true };
  }
  const selected = await readTranslationPreference();
  if (!selected || request.type === "getPersonalNotes" || request.type === "savePersonalNotes") return request;
  if (selected.engine === "chrome") {
    if (request.type === "healthCheck" && !selected.enhance) return request;
    if (
      selected.enhance &&
      (request.type === "processVideo" || request.type === "healthCheck" || request.type === "listCachedVideos")
    )
      return selected.refinementProfile
        ? {
            id: request.id,
            type: "translateV2",
            request,
            translation: {
              engine: "api",
              mode: "refine",
              target: "zh-Hans",
              enhance: true,
              profile: selected.refinementProfile,
              ...(selected.learningProfile ? { learningProfile: selected.learningProfile } : {}),
            },
          }
        : selected.learningProfile
          ? {
              id: request.id,
              type: "translateV1",
              request,
              translation: {
                engine: "api",
                mode: "learn",
                target: "zh-Hans",
                enhance: false,
                profile: selected.learningProfile,
              },
            }
          : request;
    throw Error("Chrome live translation is available only in a YouTube tab.");
  }
  return {
    id: request.id,
    type: selected.learningProfile || (selected.enhance && selected.mode === "refine") ? "translateV2" : "translateV1",
    request,
    translation: selected,
  };
}

// One short-lived result per worker. Key by the configured host payload so
// changing a model profile cannot reuse the previous profile's diagnostics.
const healthChecks = new WeakMap<NativeClientRuntime, {
  key: string;
  expires: number;
  result: Promise<HostResponse>;
}>();

export async function sendNativeRequest(
  runtime: NativeClientRuntime, request: HostRequest, allowCached = false,
): Promise<HostResponse> {
  const wire = typeof chrome !== "undefined" && chrome.storage?.local ? await configuredRequest(request) : request;
  if (request.type !== "healthCheck") return sendWire(runtime, wire, request.id);
  const key = JSON.stringify("translation" in wire ? wire.translation : null);
  const cached = healthChecks.get(runtime);
  if (allowCached && cached?.key === key && cached.expires > Date.now()) {
    return { ...await cached.result, id: request.id };
  }
  const result = sendWire(runtime, wire, request.id);
  healthChecks.set(runtime, { key, expires: Date.now() + 15_000, result });
  try {
    const response = await result;
    const healthy = response.ok && response.type === "health" && response.health.checks.ytDlp &&
      response.health.checks[response.health.agent];
    if (!healthy && healthChecks.get(runtime)?.result === result) healthChecks.delete(runtime);
    return response;
  } catch (error) {
    if (healthChecks.get(runtime)?.result === result) healthChecks.delete(runtime);
    throw error;
  }
}

function sendWire(runtime: NativeClientRuntime, wire: NativeRequest, id: string): Promise<HostResponse> {
  return new Promise((resolve) => {
    runtime.sendNativeMessage(NATIVE_HOST_NAME, wire, (response) => {
      const error = runtime.lastError;
      if (error) {
        resolve(createErrorResponse(id, "NATIVE_HOST_UNAVAILABLE", error.message ?? "Native host unavailable"));
        return;
      }
      resolve(normalizeNativeResponse(id, response));
    });
  });
}

export function streamNativeRequest(
  runtime: NativeClientRuntime,
  request: HostRequest,
  sink: NativeStreamSink,
  positionMs?: number,
  captionUpdates = false,
): { disconnect(): void; seek?(positionMs: number): void } {
  if (typeof chrome === "undefined" || !chrome.storage?.local)
    return openStream(runtime, request, sink, positionMs, captionUpdates);
  let cancelled = false;
  let stream: { disconnect(): void; seek?(positionMs: number): void } | undefined;
  void configuredRequest(request).then(
    (configured) => {
      if (!cancelled) stream = openStream(runtime, configured, sink, positionMs, captionUpdates);
    },
    (error) => {
      if (!cancelled)
        sink.onMessage(createErrorResponse(request.id, "TRANSLATION_SETTINGS", normalizeExtensionError(error).message));
    },
  );
  return {
    seek(ms) {
      positionMs = ms;
      stream?.seek?.(ms);
    },
    disconnect() {
      cancelled = true;
      stream?.disconnect();
    },
  };
}

function openStream(
  runtime: NativeClientRuntime,
  request: NativeRequest,
  sink: NativeStreamSink,
  positionMs?: number,
  captionUpdates = false,
) {
  if (!runtime.connectNative) {
    sink.onMessage(createErrorResponse(request.id, "NATIVE_HOST_UNAVAILABLE", "Native host streaming is unavailable"));
    return { disconnect() {} };
  }
  let nativePort: RuntimePort;
  try {
    nativePort = runtime.connectNative(NATIVE_HOST_NAME);
  } catch (error) {
    sink.onMessage(
      createErrorResponse(
        request.id,
        "NATIVE_HOST_UNAVAILABLE",
        error instanceof Error ? error.message : "Native host unavailable",
      ),
    );
    return { disconnect() {} };
  }
  let terminalResponseReceived = false;
  let closedByClient = false;
  let chunks = "";
  let asked = false;
  nativePort.onMessage.addListener((nativeMessage: unknown) => {
    const frame = nativeMessage as { type?: string; data?: string; last?: boolean; videoId?: string };
    if (frame?.type === "requestPlayerCaptions" && sink.playerCaptions) {
      if (asked || closedByClient || terminalResponseReceived || !frame.videoId) return;
      asked = true;
      sink.onMessage({
        id: request.id, ok: true, type: "progress",
        progress: { stage: "download", message: "Reading English captions from the player" },
      });
      void sink.playerCaptions(frame.videoId).catch(() => undefined).then((track) => {
        if (closedByClient || terminalResponseReceived) return;
        sink.onMessage({
          id: request.id, ok: true, type: "progress",
          progress: { stage: "download", message: track ? "Player captions ready" : "Trying the local subtitle downloader" },
        });
        try { nativePort.postMessage({ type: "playerCaptions", track: track ?? null }); }
        catch { /* The native deadline releases a disconnected or oversized reply. */ }
      });
      return;
    }
    if (frame?.type === "captionChunk" && typeof frame.data === "string") {
      chunks += frame.data;
      if (chunks.length > 32 * 1024 * 1024) {
        terminalResponseReceived = true;
        sink.onMessage(createErrorResponse(request.id, "INVALID_NATIVE_RESPONSE", "Subtitle result too large"));
        nativePort.disconnect();
        return;
      }
      if (!frame.last) return;
      try {
        nativeMessage = JSON.parse(chunks);
      } catch {
        nativeMessage = null;
      }
      chunks = "";
    }
    const response = normalizeNativeResponse(request.id, nativeMessage);
    if (response.type === "result" || response.type === "error") {
      terminalResponseReceived = true;
    }
    sink.onMessage(response);
  });
  nativePort.onDisconnect.addListener(() => {
    // Chrome reports an exit even after the one-shot host has delivered its final frame.
    // Read lastError inside this callback before checking whether the exit was expected.
    const reason = runtime.lastError?.message;
    if (!closedByClient && !terminalResponseReceived) {
      sink.onDisconnectBeforeTerminal(request.id, reason);
    }
  });
  try {
    nativePort.postMessage(
      positionMs === undefined
        ? request
        : { ...request, positionMs, ...(captionUpdates ? { captionUpdates: true } : {}), ...(sink.playerCaptions ? { playerCaptions: true } : {}) },
    );
  } catch (error) {
    terminalResponseReceived = true;
    sink.onMessage(
      createErrorResponse(
        request.id,
        "NATIVE_HOST_UNAVAILABLE",
        error instanceof Error ? error.message : "Native host unavailable",
      ),
    );
    nativePort.disconnect();
  }
  return {
    seek(ms: number) {
      if (!terminalResponseReceived && !closedByClient) {
        try {
          nativePort.postMessage({ type: "seek", positionMs: ms });
        } catch {
          /* disconnected */
        }
      }
    },
    disconnect() {
      if (!terminalResponseReceived && positionMs !== undefined) {
        try {
          nativePort.postMessage({ type: "cancel" });
        } catch {
          /* disconnected */
        }
      }
      closedByClient = true;
      nativePort.disconnect();
    },
  };
}
