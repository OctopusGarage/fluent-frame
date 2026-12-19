import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { bindSavedVideos } from "../src/savedVideos.js";
import { bindVideoBookmark } from "../src/videoBookmark.js";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("keeps bookmarks isolated by ID and lets a failed save be retried without generating subtitles", async () => {
  document.open();
  document.write(await readFile(resolve(import.meta.dirname, "../src/popup.html"), "utf8"));
  document.close();
  const data: Record<string, unknown> = { translation: { engine: "chrome" } };
  const set = vi
    .fn(async (value) => {
      Object.assign(data, value);
    })
    .mockRejectedValueOnce(Error("quota"));
  const remove = vi.fn(async (key: string) => {
    delete data[key];
  });
  vi.stubGlobal("chrome", {
    tabs: { query: async () => [{ url: "https://youtu.be/dQw4w9WgXcQ", title: "Highlights - YouTube" }] },
    storage: { local: { set, remove, get: async () => data }, onChanged: { addListener: vi.fn() } },
  });
  const history = vi.fn();
  const open = bindSavedVideos(false, history);
  await open();
  const button = document.querySelector<HTMLButtonElement>("#save-current")!;
  button.click();
  await vi.waitFor(() => expect(document.querySelector("#save-status")?.textContent).toContain("Could not save"));
  button.click();
  await vi.waitFor(() => expect(button.disabled).toBe(true));
  expect(document.querySelector("#saved-list strong")?.textContent).toBe("Highlights");
  expect(history).not.toHaveBeenCalled();
  document.querySelector<HTMLButtonElement>("#saved-list button")!.click();
  await vi.waitFor(() => expect(document.querySelector("#save-status button")).not.toBeNull());
  expect(Object.keys(data)).toEqual(["translation"]);
  document.querySelector<HTMLButtonElement>("#save-status button")!.click();
  await vi.waitFor(() => expect(data["savedVideo:dQw4w9WgXcQ"]).toBeDefined());
});

it("ignores stale reads when YouTube navigates during a lookup", async () => {
  document.body.innerHTML = '<button id="ff-save-video" hidden><span></span></button>';
  let resolveOld!: (value: Record<string, unknown>) => void;
  const old = new Promise<Record<string, unknown>>((resolve) => {
    resolveOld = resolve;
  });
  let id = "dQw4w9WgXcQ";
  const get = vi.fn().mockReturnValueOnce(old).mockResolvedValue({});
  const set = vi.fn(async () => {});
  const sync = bindVideoBookmark(document, () => id, {
    local: { get, set },
    onChanged: { addListener: vi.fn() },
  } as unknown as typeof chrome.storage);
  const key = "savedVideo:" + id;
  id = "o3RPPjzciqo";
  sync();
  resolveOld({ [key]: { videoId: "dQw4w9WgXcQ" } });
  await old;
  const button = document.querySelector("button")!;
  expect(button.title).toBe("Save to Library");
  button.click();
  await vi.waitFor(() => expect(button.title).toBe("Open Library"));
  expect(set).toHaveBeenCalledWith({ ["savedVideo:" + id]: expect.objectContaining({ videoId: id }) });
  sync();
  expect(get).toHaveBeenCalledTimes(3);
});

it("shares the title shortcut with the panel and resumes only the bookmarked main player", async () => {
  document.body.innerHTML =
    '<div id="ff-panel" lang="zh-CN"><button id="ff-save-video"><span></span></button></div><ytd-watch-metadata><div id="title"><h1>Football match</h1></div></ytd-watch-metadata><div id="movie_player"><video></video></div><video class="preview"></video>';
  const local: Record<string, unknown> = {};
  const storage = {
    local: { get: async () => ({ ...local }), set: vi.fn(async (data) => Object.assign(local, data)) },
    onChanged: { addListener: vi.fn() },
  };
  let videoId: string | undefined = "dQw4w9WgXcQ";
  const sync = bindVideoBookmark(document, () => videoId, storage as unknown as typeof chrome.storage);
  const inline = document.querySelector<HTMLButtonElement>("#ff-bookmark-inline")!;
  await vi.waitFor(() => expect(inline.disabled).toBe(false));
  inline.click();
  await vi.waitFor(() => expect(inline.textContent).toContain("已收藏"));
  document.querySelector(".preview")!.dispatchEvent(new Event("pause"));
  expect(storage.local.set).toHaveBeenCalledOnce();
  const video = document.querySelector("video")!;
  video.currentTime = 57;
  video.dispatchEvent(new Event("pause"));
  await vi.waitFor(() =>
    expect(local["savedVideo:dQw4w9WgXcQ"]).toMatchObject({ title: "Football match", position: 57 }),
  );
  videoId = undefined;
  sync();
  expect(inline.isConnected).toBe(false);
});
