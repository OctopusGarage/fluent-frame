type Pair = { sourceLanguage: string; targetLanguage: string };
type Session = { translate(text: string): Promise<string>; destroy(): void };
export type TranslatorWindow = Window & {
  Translator?: {
    availability(pair: Pair): Promise<string>;
    create(pair: Pair & { signal?: AbortSignal }): Promise<Session>;
  };
};

export function liveTranslator(
  doc: Document,
  win: TranslatorWindow,
  currentId: () => string | undefined,
  status: (text: string) => void,
  onActive?: (active: boolean) => void,
) {
  let generation = 0,
    videoId: string | undefined,
    session: Session | undefined;
  let preparation: AbortController | undefined;
  let busy = false,
    latest = "",
    translated = "";
  const overlay = doc.createElement("div");
  overlay.id = "ff-live";
  overlay.setAttribute("aria-live", "polite");
  function stop() {
    generation++;
    preparation?.abort();
    preparation = undefined;
    session?.destroy();
    session = undefined;
    if (videoId) onActive?.(false);
    videoId = undefined;
    busy = false;
    latest = translated = "";
    overlay.remove();
  }
  async function start(id: string, target: string) {
    stop();
    const token = generation;
    videoId = id;
    onActive?.(true);
    status("Preparing Chrome translation…");
    try {
      if (!win.Translator) throw Error("Chrome Translator API unavailable. Check your desktop Chrome version.");
      const pair = { sourceLanguage: "en", targetLanguage: target };
      const availability = await win.Translator.availability(pair);
      if (availability === "unavailable") throw Error("This language pair is unavailable in Chrome.");
      if (token !== generation) return;
      if (availability !== "available") status("Preparing Chrome language pack. Press Stop to cancel.");
      preparation = new AbortController();
      const ready = await win.Translator.create({ ...pair, signal: preparation.signal });
      if (token !== generation || currentId() !== id) {
        ready.destroy();
        return;
      }
      preparation = undefined;
      session = ready;
      status("Live translation on · Use English CC");
    } catch (e) {
      if (token === generation) {
        stop();
        status(
          e instanceof Error && e.name === "Error"
            ? e.message
            : "Start translation on the YouTube page to download the Chrome language pack.",
        );
      }
    }
  }
  function update(video: HTMLVideoElement | null | undefined) {
    if (!videoId) return;
    if (currentId() !== videoId || video?.ended) {
      stop();
      return;
    }
    if (!video || !session) {
      overlay.remove();
      latest = translated = "";
      return;
    }
    const player = video.closest("#movie_player,.html5-video-player") ?? video.parentElement;
    if (!player) return;
    let text = Array.from(player.querySelectorAll(".ytp-caption-segment"), (node) => node.textContent)
      .join(" ")
      .trim();
    if (!text)
      for (const track of Array.from(video.textTracks ?? [])) {
        if (track.mode === "disabled" || !/^en(-|$)/i.test(track.language)) continue;
        text = Array.from(track.activeCues ?? [], (cue) => (cue as VTTCue).text)
          .join(" ")
          .trim();
        if (text) break;
      }
    if (player.classList.contains("ad-showing")) text = "";
    if (latest !== text) {
      latest = text;
      translated = "";
      overlay.remove();
    }
    if (!text) return;
    if (translated) {
      if (
        doc.getElementById("ff-chinese")?.hidden ||
        doc.getElementById("ff-chinese")?.textContent ||
        doc.getElementById("ff-root")?.dataset.overlayHidden === "true"
      ) {
        overlay.remove();
        return;
      }
      if (overlay.parentElement !== player) {
        overlay.textContent = translated;
        player.appendChild(overlay);
      }
      return;
    }
    if (busy) return;
    busy = true;
    const token = generation;
    void session
      .translate(text)
      .then(
        (value) => {
          if (token === generation && latest === text && currentId() === videoId) translated = value;
        },
        () => {
          if (token === generation) {
            stop();
            status("Chrome translation failed. Start again to retry.");
          }
        },
      )
      .finally(() => {
        if (token === generation) busy = false;
      });
  }
  return { start, stop, update, active: () => Boolean(videoId) };
}
