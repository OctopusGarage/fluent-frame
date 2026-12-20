#!/usr/bin/env node
import { enterRelease, updateRelease } from "./releaseUpdate.js";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { captionEncoder } from "@fluent-frame/shared/dist/captionUpdates.js";
import type { HostResponse } from "@fluent-frame/shared";
import { loadHostConfig } from "./config.js";
import { handleRequest } from "./hostRouter.js";
import { browserCaptionChannel, NativeFrameReader, readFrame, writeNativeMessage } from "./nativeMessaging.js";
import { runQueueWorker } from "./queueRuntime.js";

export { handleRequest };

async function main(): Promise<void> {
  enterRelease();
  if (process.env.FF_QUEUE_WORKER === "1") {
    const config = loadHostConfig();
    if (process.env.FF_TRANSLATION) config.translation = JSON.parse(process.env.FF_TRANSLATION);
    await runQueueWorker(config);
    return;
  }
  const reader = new NativeFrameReader(process.stdin);
  const input = (await readFrame(reader)) as {
    type?: string;
    target?: unknown;
    request?: { stream?: boolean };
    stream?: boolean;
    positionMs?: number;
    captionUpdates?: boolean;
    playerCaptions?: boolean;
  };
  if (input?.type === "libraryV1") {
    const { libraryRequest } = await import("./localLibrary.js");
    writeNativeMessage(await libraryRequest(loadHostConfig(), input as unknown as Parameters<typeof libraryRequest>[1]));
    return;
  }
  if (input?.type === "updateRelease") {
    writeNativeMessage(updateRelease(input.target));
    return;
  }
  const controller = new AbortController();
  const channel = input?.playerCaptions === true
    ? browserCaptionChannel(controller.signal, (videoId) => writeNativeMessage({ type: "requestPlayerCaptions", videoId }))
    : undefined;
  const playback = {
    positionMs: 0, cancelled: false, signal: controller.signal,
    ...(channel ? { requestCaptions: channel.request } : {}),
  };
  const stream = input?.request?.stream || input?.stream;
  if (stream) {
    const update = (ms: unknown) => {
      if (typeof ms === "number" && Number.isSafeInteger(ms) && ms >= 0) playback.positionMs = ms;
    };
    update(input?.positionMs);
    // Caption replies and seeks belong only to this playback connection.
    void (async () => {
      while (!playback.cancelled) {
        const message = (await readFrame(reader)) as { type?: string; positionMs?: number; track?: unknown };
        if (message?.type === "playerCaptions") channel?.receive(message.track);
        if (message?.type === "seek") update(message.positionMs);
        if (message?.type === "cancel") {
          playback.cancelled = true;
          controller.abort();
        }
      }
    })().catch(() => {
      // Only interactive, negotiated clients need stdin for the reply.
      // Legacy one-shot callers may close it immediately after dispatch.
      if (channel) {
        playback.cancelled = true;
        controller.abort();
      }
    });
  }
  const encode = input?.captionUpdates === true && stream ? captionEncoder() : undefined;
  function publish(response: HostResponse) {
    if (encode && response.type === "partialResult") {
      const update = encode(response);
      if (!update) return;
      response = update;
    }
    if (stream && (response.type === "partialResult" || response.type === "result")) {
      const body = JSON.stringify(response);
      if (Buffer.byteLength(body) > 950000) {
        // Keep every frame below Chrome's one MiB native-to-browser limit even after escaping.
        for (let i = 0; i < body.length; i += 120000) {
          writeNativeMessage({
            type: "captionChunk",
            data: body.slice(i, i + 120000),
            last: i + 120000 >= body.length,
          });
        }
        return;
      }
    }
    writeNativeMessage(response);
  }
  publish(await handleRequest(input, publish, stream ? playback : undefined));
  if (stream) process.stdin.destroy();
}

function isEntrypoint(): boolean {
  const invokedPath = process.argv[1];
  return invokedPath ? realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(invokedPath)) : false;
}

if (isEntrypoint()) {
  main().catch((error) => {
    const response: HostResponse = {
      id: "unknown",
      ok: false,
      type: "error",
      code: "HOST_CRASH",
      message: error instanceof Error ? error.message : "Native host crashed",
    };
    writeNativeMessage(response);
  });
}
