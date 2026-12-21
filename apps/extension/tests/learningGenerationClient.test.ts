import { describe, expect, it, vi } from "vitest";
import { createRuntimeLearningGenerationClient, type ContentScriptRuntime } from "../src/learningGenerationClient.js";

function handlers() {
  return {
    onProgress: vi.fn(),
    onPartialResult: vi.fn(),
    onResult: vi.fn(),
    onError: vi.fn(),
    onDisconnect: vi.fn(),
  };
}

describe("createRuntimeLearningGenerationClient", () => {
  it("surfaces synchronous streaming connection failures", () => {
    const runtime = {
      lastError: undefined,
      connect: vi.fn(() => {
        throw new Error("Extension context invalidated");
      }),
      sendMessage: vi.fn(),
    } satisfies ContentScriptRuntime;
    const nextHandlers = handlers();
    const client = createRuntimeLearningGenerationClient(runtime);

    const active = client.start("dQw4w9WgXcQ", nextHandlers);

    expect(active.disconnect).toEqual(expect.any(Function));
    expect(nextHandlers.onError).toHaveBeenCalledWith("Extension was reloaded. Refresh this YouTube tab.");
  });
});

it("only reads roster labels from the active video, not links, comments or a stale watch page", async () => {
  const { videoMetadata } = await import("../src/learningGenerationClient.js");
  const doc = document.implementation.createHTMLDocument();
  doc.body.innerHTML = `<ytd-watch-flexy video-id="abcdefghijk"><ytd-watch-metadata>
    <h1>Game highlights</h1><div id="description-inline-expander">Line-up: Piero Hincapié, Ben White
    https://example.org
    Email: private@example.org
    Bench: 7 Reece Munro</div></ytd-watch-metadata></ytd-watch-flexy>`;
  expect(videoMetadata(doc, "abcdefghijk")).toEqual({
    title: "Game highlights",
    pageNames: ["Piero Hincapié", "Ben White", "Reece Munro"],
  });
  expect(videoMetadata(doc, "another")).toEqual({});
});
