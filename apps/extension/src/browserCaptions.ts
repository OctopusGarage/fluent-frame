import { parseVtt } from "@fluent-frame/shared/dist/subtitles.js";
import { validateBrowserTrack, type BrowserCue } from "@fluent-frame/shared/dist/browserCaptions.js";

type PageResult = { durationMs: number; vtt?: string; cues?: BrowserCue[] };

// Serialized by chrome.scripting. Keep this function self-contained. Only
// the player page handles its signed track URLs, session and response headers.
export async function readPlayerTrack(videoId: string): Promise<PageResult | null> {
  type Track = { languageCode?: string; kind?: string; baseUrl?: string; translationLanguage?: unknown; vssId?: string };
  type ResponseData = {
    videoDetails?: { videoId?: string; isLive?: boolean; lengthSeconds?: string };
    captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: Track[] } };
  };
  const player = document.querySelector<HTMLElement>("#movie_player") as (HTMLElement & {
    getPlayerResponse?: () => ResponseData;
    getOption?: { (module: "captions", key: "track"): Track | undefined;
      (module: "captions", key: "tracklist"): Track[] | undefined };
    setOption?: (module: "captions", key: "track", track: Track) => void;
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
  const attempted = new Set<string>();
  const findActive = (entries = performance.getEntriesByType?.("resource")) => entries?.reverse().find(({ name }) => {
    if (attempted.has(name)) return false;
    if (!name.startsWith(location.origin + "/api/timedtext?")) return false;
    const params = new URL(name).searchParams;
    return params.get("v") === videoId && english(params.get("lang") ?? "") &&
      !params.has("tlang") && ["json3", "vtt"].includes(params.get("fmt") ?? "");
  });
  const sources: { baseUrl: string; player: boolean }[] =
    tracks.slice(0, 2).map((t) => ({ baseUrl: t.baseUrl!, player: false }));
  const active = findActive();
  if (active) sources.unshift({ baseUrl: active.name, player: true });
  const signal = AbortSignal.timeout(8000);
  // An empty VTT response is common until YouTube loads its own CC track.
  // Use only the current player's published choices, after passive reads fail.
  const cc = () => player.querySelector(".ytp-subtitles-button")?.getAttribute("aria-pressed");
  function selectEnglish() {
    if (!player?.getOption || !player.setOption || !current()) return;
    const enabled = cc();
    if (enabled !== "true" && enabled !== "false") return;
    const previous = player.getOption("captions", "track");
    if (enabled === "true" && (!previous?.languageCode ||
        (english(previous.languageCode) && !previous.translationLanguage))) return;
    const list = player.getOption("captions", "tracklist");
    const choices = Array.isArray(list) ? list : [];
    const preferred = tracks[0]?.languageCode;
    if (!preferred) return;
    const choice: Track = choices.find(t => t.languageCode === preferred && !t.translationLanguage)
      ?? choices.find(t => english(t.languageCode) && !t.translationLanguage)
      ?? { languageCode: preferred };
    player.setOption("captions", "track", choice);
    return () => {
      if (!current() || cc() === "false") return;
      const selected = player.getOption?.("captions", "track");
      if (!selected || selected.languageCode !== choice.languageCode || selected.translationLanguage ||
          (selected.vssId && choice.vssId && selected.vssId !== choice.vssId)) return;
      player.setOption?.("captions", "track", enabled === "true" ? previous! : {});
    };
  }
  async function* candidates() {
    yield* sources;
    if (!tracks.length || signal.aborted || !current()) return;
    let restore: (() => void) | undefined;
    try {
      // The player may advertise tracks before its caption controls work.
      if (video && video.readyState < 2 && player?.setOption && !findActive()) {
        await new Promise<void>(resolve => {
          const done = () => {
            clearTimeout(timer);
            video.removeEventListener("loadeddata", done);
            signal.removeEventListener("abort", done);
            resolve();
          };
          const timer = setTimeout(done, 2000);
          video.addEventListener("loadeddata", done, { once: true });
          signal.addEventListener("abort", done, { once: true });
        });
      }
      if (signal.aborted || !current()) return;
      if (!findActive()) restore = selectEnglish();
      let observed: PerformanceEntry | undefined;
      if (!findActive() && (restore || cc() === "true")) {
        await new Promise<void>(resolve => {
          let observer: PerformanceObserver | undefined;
          let timer: ReturnType<typeof setTimeout>;
          const done = () => {
            clearTimeout(timer);
            observer?.disconnect();
            signal.removeEventListener("abort", done);
            resolve();
          };
          const check = () => {
            if (signal.aborted || !current() || findActive()) done();
            else if (!observer) timer = setTimeout(check, 200);
          };
          if (typeof PerformanceObserver !== "undefined") {
            observer = new PerformanceObserver(list => {
              observed = findActive(list.getEntries());
              if (observed) done();
              else check();
            });
            observer.observe({ type: "resource" });
          }
          signal.addEventListener("abort", done, { once: true });
          check();
        });
      }
      const late = observed ?? findActive();
      if (late && !signal.aborted && current()) yield { baseUrl: late.name, player: true };
    } catch { /* Player controls can be unavailable during navigation. */ }
    finally {
      try { restore?.(); } catch { /* Player was disposed. */ }
    }
  }
  for await (const source of candidates()) {
    if (!current() || signal.aborted) break;
    try {
      const url = new URL(source.baseUrl, location.origin);
      if (url.origin !== location.origin || url.pathname !== "/api/timedtext" ||
          url.searchParams.get("v") !== videoId || url.searchParams.has("tlang") ||
          !english(url.searchParams.get("lang") ?? "")) continue;
      if (!source.player) url.searchParams.set("fmt", "vtt");
      attempted.add(url.href);
      const res = await fetch(url, { credentials: "same-origin", redirect: "error", cache: "no-store", signal });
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
