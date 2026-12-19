import { readFileSync } from "node:fs";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { collectLibrary, additions, encodeSync, decodeSync, bindLibraryTransfer } from "../src/libraryTransfer.js";
import { playlistId, bindPlaylistImport } from "../src/playlistImport.js";
const videoId = "abcdefghijk",
  key = "savedVideo:" + videoId,
  suffix = videoId + ':["yes","是"]';
const video = { videoId, title: "Hello", savedAt: 23, position: 90, custom: true };
const entry = { videoId, phrase: "Yes", meaningZh: "是", sentenceEnglish: "Yes", startMs: 30, savedAt: "2026-01-01" };
const snapshot = {
  [key]: video,
  ["study:" + suffix]: entry,
  ["mastered:" + suffix]: entry,
  ["reviewed:" + suffix]: 20,
  ["due:" + suffix]: 30,
  ["reflection:" + suffix]: "心".repeat(3000),
};
const field = (id: string) => document.getElementById(id) as HTMLInputElement;
const click = (id: string) => field(id).click();
let local: Record<string, unknown>, sync: Record<string, unknown>;
const send = vi.fn();
beforeEach(() => {
  document.body.innerHTML = readFileSync("src/popup.html", "utf8");
  local = {};
  sync = { unrelated: true };
  send.mockReset();
  vi.stubGlobal("chrome", {
    runtime: { sendMessage: send },
    storage: {
      local: { get: async () => ({ ...local }), set: async (data: object) => Object.assign(local, data) },
      sync: {
        get: async () => ({ ...sync }),
        set: async (data: object) => Object.assign(sync, data),
        remove: async (keys: string[]) => keys.forEach((k) => delete sync[k]),
      },
    },
  });
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});
it("limits backups to validated library fields and preserves local card groups", () => {
  expect(
    collectLibrary({ ...snapshot, [key]: { ...video, apiKey: "excluded" }, auth: "excluded", "study:foo": entry }),
  ).toEqual(snapshot);
  expect(additions(snapshot, { ["study:" + suffix]: entry })).toEqual({ [key]: video });
  const chunks = encodeSync(snapshot);
  expect(decodeSync(chunks)).toEqual(snapshot);
  expect(() => decodeSync({ ...chunks, "ffLibraryV1.1": encodeSync(snapshot)["ffLibraryV1.1"] })).toThrow();
  expect(() => decodeSync({})).toThrow();
  expect(() =>
    encodeSync({ ...snapshot, ["study:" + suffix]: { ...entry, sentenceEnglish: "a".repeat(70000) } }),
  ).toThrow("capacity");
});
it("requires confirmation and rechecks existing records before merging", async () => {
  local = { ...snapshot };
  sync["ffLibraryV1.9"] = true;
  bindLibraryTransfer();
  click("sync-write");
  expect(sync["ffLibraryV1.index"]).toBeUndefined();
  click("confirm-transfer");
  await vi.waitFor(() => expect(field("transfer-state").textContent).toMatch(/Saved/));
  expect(sync["ffLibraryV1.9"]).toBeUndefined();
  local = {};
  click("sync-read");
  await vi.waitFor(() => expect(field("transfer-state").textContent).toContain("· 2"));
  local[key] = { ...video, position: 200 };
  click("confirm-transfer");
  await vi.waitFor(() => expect(local).toEqual({ ...snapshot, [key]: { ...video, position: 200 } }));
  click("sync-read");
  await vi.waitFor(() => expect(field("transfer-state").textContent).toContain("Nothing new"));
  click("sync-clear");
  expect(sync["ffLibraryV1.index"]).toBeTruthy();
  click("confirm-transfer");
  await vi.waitFor(() => expect(sync).toEqual({ unrelated: true }));
  expect(local[key]).toBeTruthy();
});
it("rejects malformed files and previews valid imports", async () => {
  bindLibraryTransfer();
  const input = document.querySelector("input[type=file]")!;
  for (const version of [2, 1]) {
    Object.defineProperty(input, "files", {
      configurable: true,
      value: [{ size: 500, text: async () => JSON.stringify({ version, records: snapshot }) }],
    });
    input.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(field("transfer-state").textContent).toContain(version === 2 ? "failed" : "· 2"));
  }
  expect(local).toEqual({});
  click("confirm-transfer");
  await vi.waitFor(() => expect(local).toEqual(snapshot));
});
it("ignores stale previews, untrusted links and saves only missing videos", async () => {
  bindPlaylistImport();
  expect(playlistId("https://example.com/?list=PL123456789")).toBeUndefined();
  const url = field("playlist-url");
  click("preview-playlist");
  expect(send).not.toHaveBeenCalled();
  url.value = "https://www.youtube.com/playlist?list=PL123456789";
  const response = {
    ok: true,
    type: "playlist",
    truncated: true,
    videos: [video, { videoId: "01234567890", title: "Next" }],
  };
  send.mockResolvedValue(response);
  click("preview-playlist");
  url.dispatchEvent(new Event("input"));
  await Promise.resolve();
  expect(field("save-playlist").hidden).toBe(true);
  click("preview-playlist");
  await vi.waitFor(() => expect(field("playlist-items").children).toHaveLength(2));
  expect(local).toEqual({});
  local[key] = video;
  click("save-playlist");
  await vi.waitFor(() => expect(field("playlist-state").textContent).toContain("Saved"));
  expect(local[key]).toEqual(video);
  expect(local["savedVideo:01234567890"]).toMatchObject({ title: "Next" });
  send.mockRejectedValue(Error("offline"));
  url.value = "https://youtu.be/abcdefghijk?list=PL123456789";
  click("preview-playlist");
  await vi.waitFor(() => expect(field("playlist-state").textContent).toContain("helper"));
});
