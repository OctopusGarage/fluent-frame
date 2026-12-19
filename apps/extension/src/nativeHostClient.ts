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
  onMessage(response: HostResponse): void;
  onDisconnectBeforeTerminal(requestId: string): void;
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
  const selected = await readTranslationPreference();
  if (!selected) return request;
  if (selected.engine === "chrome") {
    if (
      selected.enhance &&
      (request.type === "processVideo" || request.type === "getPersonalNotes" || request.type === "savePersonalNotes")
    )
      return request;
    throw Error("Chrome live translation is available only in a YouTube tab.");
  }
  return { id: request.id, type: "translateV1", request, translation: selected };
}

export async function sendNativeRequest(runtime: NativeClientRuntime, request: HostRequest): Promise<HostResponse> {
  const wire = typeof chrome !== "undefined" && chrome.storage?.local ? await configuredRequest(request) : request;
  return new Promise((resolve) => {
    runtime.sendNativeMessage(NATIVE_HOST_NAME, wire, (response) => {
      const error = runtime.lastError;
      if (error) {
        resolve(createErrorResponse(request.id, "NATIVE_HOST_UNAVAILABLE", error.message ?? "Native host unavailable"));
        return;
      }
      resolve(normalizeNativeResponse(request.id, response));
    });
  });
}

export function streamNativeRequest(
  runtime: NativeClientRuntime,
  request: HostRequest,
  sink: NativeStreamSink,
): { disconnect(): void } {
  if (typeof chrome === "undefined" || !chrome.storage?.local) return openStream(runtime, request, sink);
  let cancelled = false;
  let stream: { disconnect(): void } | undefined;
  void configuredRequest(request).then(
    (configured) => {
      if (!cancelled) stream = openStream(runtime, configured, sink);
    },
    (error) => {
      if (!cancelled)
        sink.onMessage(createErrorResponse(request.id, "TRANSLATION_SETTINGS", normalizeExtensionError(error).message));
    },
  );
  return {
    disconnect() {
      cancelled = true;
      stream?.disconnect();
    },
  };
}

function openStream(runtime: NativeClientRuntime, request: NativeRequest, sink: NativeStreamSink) {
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
  nativePort.onMessage.addListener((nativeMessage: unknown) => {
    const response = normalizeNativeResponse(request.id, nativeMessage);
    if (response.type === "result" || response.type === "error") {
      terminalResponseReceived = true;
    }
    sink.onMessage(response);
  });
  nativePort.onDisconnect.addListener(() => {
    if (!closedByClient && !terminalResponseReceived) {
      sink.onDisconnectBeforeTerminal(request.id);
    }
  });
  try {
    nativePort.postMessage(request);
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
    disconnect() {
      closedByClient = true;
      nativePort.disconnect();
    },
  };
}
