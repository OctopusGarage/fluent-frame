import { expect, it, vi } from "vitest";
import { browserCaptionChannel } from "../src/nativeMessaging.js";

const id = "dQw4w9WgXcQ";
const cue = { startMs: 0, endMs: 6000, text: "Hello\nworld" };
const track = { videoId: id, durationMs: 6000, cues: [cue, cue] };

it("accepts only a requested, matching track and normalizes it before caching", async () => {
  const send = vi.fn();
  const channel = browserCaptionChannel(new AbortController().signal, send);
  channel.receive(track);
  const response = channel.request(id);
  expect(send).toHaveBeenCalledWith(id);
  channel.receive(track);
  expect((await response)?.cues).toEqual([{ ...cue, text: "Hello world" }]);
});

it.each([
  null, { ...track, videoId: "aaaaaaaaaaa" }, { ...track, durationMs: 3600000 },
  { ...track, cues: [{ ...cue, startMs: -1 }] }, { ...track, cues: [{ ...cue, text: " ".repeat(5000) }] },
  { ...track, cues: [{ ...cue, startMs: 1000 }, cue] },
])("rejects missing, mismatched, partial or unsafe replies", async (value) => {
  const channel = browserCaptionChannel(new AbortController().signal, vi.fn());
  const response = channel.request(id);
  channel.receive(value);
  expect(await response).toBeUndefined();
});

it("releases timers on abort and ignores late replies after a timeout", async () => {
  vi.useFakeTimers();
  try {
    const controller = new AbortController();
    const channel = browserCaptionChannel(controller.signal, vi.fn());
    const a = channel.request(id);
    await vi.advanceTimersByTimeAsync(5500);
    channel.receive(track);
    expect(await a).toBeUndefined();
    const b = channel.request(id);
    controller.abort();
    expect(await b).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});
