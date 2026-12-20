import { parseVtt } from "@fluent-frame/shared/dist/subtitles.js";
import { validateBrowserTrack, type BrowserCue } from "@fluent-frame/shared/dist/browserCaptions.js";

type PageResult = { durationMs: number; vtt?: string; cues?: BrowserCue[] };

// Serialized by chrome.scripting. Keep this function self-contained. Only
// the player page handles its signed track URLs, session and response headers.
export async function readPlayerTrack(videoId: string): Promise<PageResult | null> {
  type Track = { languageCode?: string; kind?: string; baseUrl?: string };
  type ResponseData = {
    videoDetails?: { videoId?: string; isLive?: boolean; lengthSeconds?: string };
    captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: Track[] } };
  };
  const player = document.querySelector<HTMLElement>("#movie_player") as (HTMLElement & {
    getPlayerResponse?: () => ResponseData;
    getVideoData?: () => { video_id?: string };
  }) | null;
  const current = () => {
    const url = new URL(location.href);
    const id = url.pathname === "/watch" ? url.searchParams.get("v") : url.pathname.split("/")[2];
    return url.origin === "https://www.youtube.com" && id === videoId && player?.isConnected &&
      !player.classList.contains("ad-showing") && (player.getVideoData?.()?.video_id ?? videoId) === videoId;
  };
  if (!player || !current()) return null;
  const response = player.getPlayerResponse?.() ??
    (window as Window & { ytInitialPlayerResponse?: ResponseData }).ytInitialPlayerResponse;
  if (response?.videoDetails?.videoId !== videoId || response.videoDetails.isLive) return null;
  const video = player.querySelector("video");
  const durationMs = Math.round((Number(response.videoDetails.lengthSeconds) || video?.duration || 0) * 1000);
  if (!Number.isSafeInteger(durationMs) || durationMs < 1) return null;
  const english = (lang?: string) => /^en(?:-[a-z]{2,4})?$/i.test(lang ?? "");
  const tracks = (response.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [])
    .filter((t) => english(t.languageCode) && t.baseUrl)
    .sort((a, b) => Number(a.kind === "asr") - Number(b.kind === "asr"));
  // The active CC track can be available even when a fresh VTT request
  // returns an empty body. Reuse only the matching same-origin player request
  // as-is. Do not copy request parameters into a different URL.
  const active = performance.getEntriesByType?.("resource").reverse().find(({ name }) => {
    if (!name.startsWith(location.origin + "/api/timedtext?")) return false;
    const params = new URL(name).searchParams;
    return params.get("v") === videoId && english(params.get("lang") ?? "") &&
      !params.has("tlang") && ["json3", "vtt"].includes(params.get("fmt") ?? "");
  });
  const sources: { baseUrl: string; player: boolean }[] =
    tracks.slice(0, 2).map((t) => ({ baseUrl: t.baseUrl!, player: false }));
  if (active) sources.unshift({ baseUrl: active.name, player: true });
  const signal = AbortSignal.timeout(4000);
  for (const source of sources) {
    if (!current() || signal.aborted) break;
    try {
      const url = new URL(source.baseUrl, location.origin);
      if (url.origin !== location.origin || url.pathname !== "/api/timedtext" ||
          url.searchParams.get("v") !== videoId || url.searchParams.has("tlang") ||
          !english(url.searchParams.get("lang") ?? "")) continue;
      if (!source.player) url.searchParams.set("fmt", "vtt");
      const res = await fetch(url, { credentials: "same-origin", redirect: "error", signal });
      if (!res.ok || !res.body) continue;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let size = 0, vtt = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 8000000 || !current()) {
          await reader.cancel();
          return null;
        }
        vtt += decoder.decode(value, { stream: true });
      }
      vtt += decoder.decode();
      if (!current()) return null;
      if (url.searchParams.get("fmt") === "json3") {
        const events = JSON.parse(vtt).events;
        if (!Array.isArray(events) || events.length > 100000) continue;
        const cues: BrowserCue[] = [];
        for (const { tStartMs, dDurationMs, segs } of events) {
          if (!Array.isArray(segs)) continue;
          const text = segs.map((segment) => segment.utf8).join("").trim();
          if (text) cues.push({ startMs: tStartMs, endMs: tStartMs + dDurationMs, text });
        }
        if (cues.length && cues.at(-1)!.endMs >= durationMs * 0.8) return { durationMs, cues };
      }
      if (/^WEBVTT\b/.test(vtt) && vtt.includes("-->")) return { durationMs, vtt };
    } catch { /* Try another English source without disclosing the request URL. */ }
  }
  if (!current()) return null;
  for (const track of Array.from(video?.textTracks ?? [])) {
    if (!english(track.language) || !track.cues?.length || track.cues.length > 50000) continue;
    const cues = Array.from(track.cues, (cue) => ({
      startMs: Math.round(cue.startTime * 1000), endMs: Math.round(cue.endTime * 1000),
      text: (cue as VTTCue).text,
    }));
    if (cues.at(-1)!.endMs >= durationMs * 0.8) return { durationMs, cues };
  }
  // Only reuse an already rendered, explicitly English transcript. Do not
  // click through YouTube menus or infer a full track from active CC lines.
  const panel = document.querySelector(`ytd-watch-flexy[video-id="${videoId}"] ytd-transcript-renderer`);
  const language = panel?.querySelector("ytd-transcript-footer-renderer button")?.textContent?.trim();
  if (!panel || !(english(panel.getAttribute("lang") ?? "") || /^(English\b|英语|英文)/i.test(language ?? ""))) return null;
  const rows = panel.querySelectorAll("ytd-transcript-segment-renderer");
  if (!rows.length || rows.length > 50000) return null;
  const cues = Array.from(rows, (row) => {
    const data = (row as Element & { data?: { startMs?: string; endMs?: string } }).data;
    const stamp = row.querySelector(".segment-timestamp")?.textContent?.trim() ?? "";
    const startMs = data?.startMs !== undefined ? Number(data.startMs)
      : /^\d+(?::\d\d){1,2}$/.test(stamp) ? stamp.split(":").reduce((v, n) => v * 60 + Number(n), 0) * 1000 : NaN;
    return { startMs, endMs: Number(data?.endMs), text: row.querySelector(".segment-text")?.textContent?.trim() ?? "" };
  });
  cues.forEach((cue, i) => {
    if (!Number.isFinite(cue.endMs)) cue.endMs = Math.min(cues[i + 1]?.startMs ?? durationMs, cue.startMs + 8000);
  });
  return { durationMs, cues };
}

export async function getBrowserCaptions(tabId: number, videoId: string) {
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] }, world: "MAIN", func: readPlayerTrack, args: [videoId],
  });
  const track = frame?.result;
  if (!track) return;
  const cues = typeof track.vtt === "string" && track.vtt.length <= 8000000 ? parseVtt(track.vtt) : track.cues;
  return validateBrowserTrack({ videoId, durationMs: track.durationMs, cues }, videoId);
}
