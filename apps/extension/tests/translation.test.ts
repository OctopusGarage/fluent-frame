import { afterEach, expect, it, vi } from "vitest";
import { liveTranslator, type TranslatorWindow } from "../src/browserTranslator.js";
import { sendNativeRequest, streamNativeRequest } from "../src/nativeHostClient.js";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});
const selected = { engine: "chrome", mode: "quick", profile: "default", enhance: false, target: "zh-Hans" };
const request = { type: "processVideo", videoId: "o3RPPjzciqo", captionLanguage: "en", id: "abc" } as const;
function storage(translation: unknown) {
  vi.stubGlobal("chrome", { storage: { local: { get: async () => ({ translation }) } } });
}
it("blocks native calls in browser mode and uses a versioned envelope for explicit native selections", async () => {
  const sendNativeMessage = vi.fn((_host, _request, callback) => callback({ ok: true, id: "abc", type: "cacheMiss" }));
  const runtime = { lastError: undefined, sendNativeMessage, connectNative: vi.fn() };
  storage(selected);
  await expect(sendNativeRequest(runtime, request)).rejects.toThrow("Chrome live");
  expect(sendNativeMessage).not.toHaveBeenCalled();
  const sink = { onMessage: vi.fn(), onDisconnectBeforeTerminal: vi.fn() };
  streamNativeRequest(runtime, request, sink);
  await vi.waitFor(() =>
    expect(sink.onMessage).toHaveBeenCalledWith(expect.objectContaining({ code: "TRANSLATION_SETTINGS" })),
  );
  expect(runtime.connectNative).not.toHaveBeenCalled();
  storage({ ...selected, engine: "apple" });
  await sendNativeRequest(runtime, request);
  expect(sendNativeMessage.mock.calls[0]?.[1]).toMatchObject({
    type: "translateV1",
    translation: { engine: "apple" },
    request,
  });
  storage({ ...selected, enhance: true });
  await sendNativeRequest(runtime, request);
  expect(sendNativeMessage.mock.calls[1]?.[1]).toEqual(request);
});

it("serializes live captions, discards stale output and releases the session", async () => {
  document.body.innerHTML = '<div id="movie_player"><video></video><span class="ytp-caption-segment">one</span></div>';
  const video = document.querySelector("video")!;
  const segment = document.querySelector("span")!;
  const destroy = vi.fn();
  let finish!: (value: string) => void;
  const pending = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const translate = vi.fn().mockReturnValueOnce(pending).mockResolvedValue("最新");
  const api = { availability: async () => "available", create: async () => ({ translate, destroy }) };
  const live = liveTranslator(document, { Translator: api } as unknown as TranslatorWindow, () => "id", vi.fn());
  await live.start("id", "zh-Hans");
  live.update(video);
  segment.textContent = "two";
  live.update(video);
  segment.textContent = "three";
  live.update(video);
  expect(translate).toHaveBeenCalledTimes(1);
  finish("旧");
  await new Promise((resolve) => setTimeout(resolve, 0));
  live.update(video);
  expect(document.querySelector("#ff-live")).toBeNull();
  expect(translate).toHaveBeenLastCalledWith("three");
  await new Promise((resolve) => setTimeout(resolve, 0));
  live.update(video);
  expect(document.querySelector("#ff-live")?.textContent).toBe("最新");
  segment.textContent = "";
  live.update(video);
  expect(document.querySelector("#ff-live")).toBeNull();
  live.stop();
  expect(destroy).toHaveBeenCalledOnce();
});

it("reports unsupported pairs without creating a session", async () => {
  const create = vi.fn(),
    status = vi.fn();
  const live = liveTranslator(
    document,
    { Translator: { availability: async () => "unavailable", create } } as unknown as TranslatorWindow,
    () => "id",
    status,
  );
  await live.start("id", "ja");
  expect(create).not.toHaveBeenCalled();
  expect(status).toHaveBeenLastCalledWith(expect.stringContaining("unavailable"));
  expect(live.active()).toBe(false);
});

it("cancels a pending Chrome language download and ignores late sessions", async () => {
  let finish!: (session: { destroy(): void; translate(text: string): Promise<string> }) => void;
  const create = vi.fn(
    (_options: { signal: AbortSignal }) =>
      new Promise<{ destroy(): void; translate(text: string): Promise<string> }>((resolve) => {
        finish = resolve;
      }),
  );
  const api = { availability: async () => "downloadable", create };
  const live = liveTranslator(document, { Translator: api } as unknown as TranslatorWindow, () => "id", vi.fn());
  const started = live.start("id", "zh-Hans");
  await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
  live.stop();
  expect(create.mock.calls[0]?.[0].signal.aborted).toBe(true);
  const destroy = vi.fn();
  finish({ destroy, translate: vi.fn() });
  await started;
  expect(destroy).toHaveBeenCalledOnce();
  expect(live.active()).toBe(false);
});
