// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { reconcile, registerLibrarySync } from "../src/librarySync.js";

const key = "savedVideo:abcdefghijk";
const video = { videoId: "abcdefghijk", title: "Example", savedAt: 123, position: 42 };
const reply = {
  ok: true,
  library: "device",
  records: 1,
  assets: 2,
  backup: "daily",
  backups: ["daily"],
  more: false,
  rows: [] as { key: string; rev: number; body: string | null }[],
  ack: [] as number[],
  drive: { saved: 1234 },
};
function storage(data: Record<string, unknown>) {
  return {
    get: async (keys: string[] | null) =>
      structuredClone(Object.fromEntries(Object.entries(data).filter(([k]) => !keys || keys.includes(k)))),
    set: async (patch: object) => {
      Object.assign(data, structuredClone(patch));
    },
    remove: async (keys: string[]) => {
      for (const k of keys) delete data[k];
    },
  } as unknown as chrome.storage.StorageArea;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("pages uploads, requests one restore and takes the snapshot after the last write", async () => {
  const data = Object.fromEntries(Array.from({ length: 101 }, (_, i) => ["note:" + i, { id: String(i) }]));
  const area = storage(data);
  const send = vi
    .fn()
    .mockResolvedValueOnce({ ...reply, ack: Array.from({ length: 100 }, (_, i) => i + 1), more: true })
    .mockResolvedValueOnce({ ...reply, ack: [101] });
  expect(await reconcile(area, send, true, "old")).toMatchObject({ conflicts: 0, drive: reply.drive });
  expect(send.mock.calls[0]![0]).toMatchObject({ restore: "old", backup: false });
  expect(send.mock.calls[1]![0]).toMatchObject({ identity: "device", restore: undefined, backup: true });
  expect(send.mock.calls[0]![0].changes).toHaveLength(100);
  expect(send.mock.calls[1]![0].changes).toHaveLength(1);
});

it("keeps position local, detects a lost mirror, and handles explicit deletes separately", async () => {
  const data: Record<string, unknown> = { [key]: video, ffLibraryStatus: { conflicts: 0 } };
  const area = storage(data);
  const row = { key, rev: 2, body: JSON.stringify({ ...video, title: "New", position: 1 }) };
  const send = vi.fn().mockResolvedValueOnce({ ...reply, ack: [1], rows: [row] });
  await reconcile(area, send);
  expect(send.mock.calls[0]![0].changes[0].value).not.toHaveProperty("position");
  expect(data[key]).toMatchObject({ title: "New", position: 42 });
  delete data[key];
  send.mockResolvedValueOnce({ ...reply, rows: [row] });
  await reconcile(area, send);
  expect(send.mock.calls[1]![0]).toMatchObject({ changes: [], cursor: 0 });
  expect(data[key]).toMatchObject({ title: "New" });
  delete data[key];
  data["ffRemoved:" + key] = true;
  send.mockResolvedValueOnce({ ...reply, ack: [3], rows: [{ key, rev: 3, body: null }] });
  await reconcile(area, send, false, undefined, [key]);
  expect(send.mock.calls[2]![0].changes).toEqual([{ key, base: 2, value: null }]);
  expect(data).not.toHaveProperty("ffRemoved:" + key);
});

it("resists concurrent edits, stale writes and malformed pages", async () => {
  const data: Record<string, unknown> = { [key]: video };
  const area = storage(data);
  const row = { key, rev: 2, body: null };
  expect(await reconcile(area, async () => ({ ...reply, ack: [-1], rows: [row] }))).toMatchObject({
    conflictKeys: [key],
  });
  expect(data[key]).toEqual(video);
  await expect(reconcile(area, async () => reply)).rejects.toThrow("unavailable");
  await expect(reconcile(area, async () => ({ ...reply, ack: [4], rows: [row] }))).rejects.toThrow("Invalid page");
  delete data[key];
  expect(
    await reconcile(area, async () => {
      data[key] = video;
      return { ...reply, rows: [{ ...row, rev: 4 }] };
    }),
  ).toMatchObject({ conflicts: 1 });
  expect(data[key]).toEqual(video);
});

it("serializes reconnects, ignores playback updates and restricts restore to the popup", async () => {
  vi.useFakeTimers();
  const data: Record<string, unknown> = {};
  const change = vi.fn(),
    message = vi.fn(),
    startup = vi.fn();
  const send = vi.fn().mockRejectedValueOnce(Error("offline")).mockResolvedValue(reply);
  vi.stubGlobal("chrome", {
    runtime: {
      id: "ff",
      getURL: (p: string) => "chrome-extension://ff/" + p,
      sendNativeMessage: send,
      onStartup: { addListener: startup },
      onInstalled: { addListener: vi.fn() },
      onMessage: { addListener: message },
    },
    storage: { local: storage(data), onChanged: { addListener: change } },
  });
  registerLibrarySync();
  const changed = change.mock.calls[0]![0],
    handle = message.mock.calls[0]![0];
  changed({ [key]: { oldValue: video, newValue: { ...video, position: 65 } } }, "local");
  await vi.advanceTimersByTimeAsync(300);
  expect(send).not.toHaveBeenCalled();
  startup.mock.calls[0]![0]();
  await vi.advanceTimersByTimeAsync(300);
  expect(data.ffLibraryStatus).toEqual({ offline: true });
  const request = { type: "syncLibrary", restore: "manual", backup: true };
  expect(handle(request, { id: "other" }, vi.fn())).toBe(false);
  await new Promise((done) => handle(request, { id: "ff", url: "https://www.youtube.com" }, done));
  expect(send.mock.lastCall![1]).toMatchObject({ backup: false, restore: undefined });
  await new Promise((done) => handle(request, { id: "ff", url: "chrome-extension://ff/popup.html#library" }, done));
  expect(send.mock.lastCall![1]).toMatchObject({ backup: true, restore: "manual" });
  changed({ "study:abcdefghijk:item": { oldValue: {} } }, "local");
  await vi.advanceTimersByTimeAsync(300);
  expect(send).toHaveBeenCalledTimes(4);
  expect(data.ffLibraryStatus).toMatchObject({ drive: reply.drive, conflicts: 0 });
});
