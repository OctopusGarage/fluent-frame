import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readPlayerTrack } from "../src/browserCaptions.js";

const id = "dQw4w9WgXcQ";
let original: string;
const track = { languageCode: "en", baseUrl: "/api/timedtext?v=" + id + "&lang=en" };
function player(tracks = [track], videoId = id) {
  Object.assign(document.getElementById("movie_player")!, {
    getPlayerResponse: () => ({
      videoDetails: { videoId, lengthSeconds: "6" },
      captions: { playerCaptionsTracklistRenderer: { captionTracks: tracks } },
    }),
  });
}
beforeEach(() => {
  original = location.href;
  vi.stubGlobal("location", new URL("https://www.youtube.com/watch?v=" + id));
  document.body.innerHTML = '<div id="movie_player"><video></video></div>';
  player();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  expect(location.href).toBe(original);
});

it("discards a response after SPA navigation", async () => {
  vi.stubGlobal("fetch", async () => {
    location.search = "?v=aaaaaaaaaaa";
    return new Response("WEBVTT\n\n00:00.000 --> 00:06.000\nold video");
  });
  expect(await readPlayerTrack(id)).toBeNull();
});

it("rejects foreign origins, translated tracks, ads and stale player data", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  player([{ ...track, baseUrl: "https://example.com" + track.baseUrl },
    { ...track, baseUrl: track.baseUrl + "&tlang=en" }, { ...track, languageCode: "fr" }]);
  expect(await readPlayerTrack(id)).toBeNull();
  player([track], "aaaaaaaaaaa");
  expect(await readPlayerTrack(id)).toBeNull();
  player();
  document.getElementById("movie_player")!.classList.add("ad-showing");
  expect(await readPlayerTrack(id)).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it("uses a matching English transcript after a blocked track without opening menus", async () => {
  vi.stubGlobal("fetch", async () => new Response("", { status: 403 }));
  document.body.insertAdjacentHTML("beforeend", `<ytd-watch-flexy video-id="${id}">
    <ytd-transcript-renderer lang="en"><ytd-transcript-segment-renderer>
    <span class="segment-timestamp">0:00</span><span class="segment-text">Hello.</span>
    </ytd-transcript-segment-renderer></ytd-transcript-renderer></ytd-watch-flexy>`);
  expect((await readPlayerTrack(id))?.cues).toEqual([{ startMs: 0, endMs: 6000, text: "Hello." }]);
  document.querySelector("ytd-transcript-renderer")!.setAttribute("lang", "fr");
  expect(await readPlayerTrack(id)).toBeNull();
});

it("reads an already selected English JSON3 track without transferring URL parameters", async () => {
  const name = location.origin + track.baseUrl + "&fmt=json3&sig=private";
  vi.stubGlobal("performance", { getEntriesByType: () => [{ name }, { name: name + "&tlang=it" }] });
  const fetch = vi.fn(async () => Response.json({ events: [
    { tStartMs: 0, dDurationMs: 3000, segs: [{ utf8: "Nice" }, { utf8: " pass!" }] },
    { tStartMs: 3000, segs: [{ utf8: "\n" }] },
    { tStartMs: 3000, dDurationMs: 3000, segs: [{ utf8: "Thanks!" }] },
  ] }));
  vi.stubGlobal("fetch", fetch);
  expect(await readPlayerTrack(id)).toEqual({ durationMs: 6000, cues: [
    { startMs: 0, endMs: 3000, text: "Nice pass!" },
    { startMs: 3000, endMs: 6000, text: "Thanks!" },
  ] });
  expect(fetch).toHaveBeenCalledWith(new URL(name), expect.objectContaining({ credentials: "same-origin", redirect: "error" }));
});

it("recovers when English CC finishes loading after an empty VTT response", async () => {
  const button = document.createElement("button");
  button.className = "ytp-subtitles-button";
  button.setAttribute("aria-pressed", "true");
  document.getElementById("movie_player")!.append(button);
  const name = location.origin + track.baseUrl;
  const entries: { name: string }[] = [];
  vi.stubGlobal("performance", { getEntriesByType: () => [...entries] });
  const fetch = vi.fn(async (url: URL) => {
    entries.push({ name: url.href });
    if (url.searchParams.get("fmt") === "vtt") return new Response("");
    return Response.json({ events: [{ tStartMs: 0, dDurationMs: 6000, segs: [{ utf8: "Playing" }] }] });
  });
  vi.stubGlobal("fetch", fetch);
  const disconnect = vi.fn();
  vi.stubGlobal("PerformanceObserver", class {
    constructor(private callback: (list: unknown) => void) {}
    observe() {
      queueMicrotask(() => this.callback({ getEntries: () => [{ name: name + "&fmt=json3" }] }));
    }
    disconnect = disconnect;
  });
  const result = readPlayerTrack(id);
  expect((await result)?.cues?.[0]?.text).toBe("Playing");
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(disconnect).toHaveBeenCalledOnce();
  expect(button.getAttribute("aria-pressed")).toBe("true");
});

it.each(["off", "zh", "user", "navigation", "failed"])("temporarily requests English CC and respects %s state", async mode => {
  const p = document.getElementById("movie_player")!;
  const button = document.createElement("button");
  button.className = "ytp-subtitles-button";
  p.append(button);
  const video = p.querySelector("video")!;
  Object.defineProperty(video, "readyState", { value: mode === "off" ? 0 : 4 });
  const choice = { languageCode: "en-GB" };
  let selected = mode === "off" ? {} : { languageCode: "zh" };
  button.setAttribute("aria-pressed", String(mode !== "off"));
  const entries: { name: string }[] = [];
  vi.stubGlobal("performance", { getEntriesByType: () => [...entries] });
  const setOption = vi.fn((_: string, __: string, value: typeof selected) => {
    selected = value;
    button.setAttribute("aria-pressed", String("languageCode" in value));
    entries.push({ name: location.origin + track.baseUrl + "-GB&fmt=json3" });
  });
  Object.assign(p, { getOption: (_: string, key: string) => key === "tracklist" ? [choice] : selected, setOption });
  vi.stubGlobal("fetch", async (url: URL) => {
    if (url.searchParams.get("fmt") === "vtt") return new Response("");
    if (mode === "user") selected = { languageCode: "fr" };
    if (mode === "navigation") location.search = "?v=aaaaaaaaaaa";
    if (mode === "failed") throw Error("offline");
    return Response.json({ events: [{ tStartMs: 0, dDurationMs: 6000, segs: [{ utf8: "Playing" }] }] });
  });
  const pending = readPlayerTrack(id);
  if (mode === "off") {
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(setOption).not.toHaveBeenCalled();
    video.dispatchEvent(new Event("loadeddata"));
  }
  const result = await pending;
  expect(Boolean(result)).toBe(!["navigation", "failed"].includes(mode));
  expect(setOption).toHaveBeenCalledTimes(["user", "navigation"].includes(mode) ? 1 : 2);
  expect(selected).toEqual(mode === "off" ? {} : mode === "navigation" ? choice : { languageCode: mode === "user" ? "fr" : "zh" });
});
