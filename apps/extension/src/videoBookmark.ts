import { cleanVideoTitle } from "./contentVideoActions.js";

export function bindVideoBookmark(doc: Document, current: () => string | undefined, storage: typeof chrome.storage) {
  const button = doc.querySelector<HTMLButtonElement>("#ff-save-video")!;
  let id: string | undefined;
  let revision = 0;
  const inline = doc.createElement("button");
  inline.type = "button";
  inline.id = "ff-bookmark-inline";
  inline.onclick = () => {
    if (current() === id) button.click();
    else sync();
  };
  const panel = doc.getElementById("ff-panel");
  function mirror() {
    const zh = panel?.lang === "zh-CN";
    inline.lang = zh ? "zh-CN" : "en";
    inline.disabled = button.disabled;
    const saved = button.dataset.saved === "true";
    inline.dataset.saved = String(saved);
    inline.textContent = saved
      ? zh
        ? "✓ 已收藏 · 视频库 ↗"
        : "✓ Saved · Library ↗"
      : zh
        ? "＋ 收藏到 FluentFrame"
        : "＋ Save to FluentFrame";
    inline.title = button.title;
  }
  const observer = new MutationObserver(mirror);
  observer.observe(button, { attributes: true, attributeFilter: ["disabled", "title", "data-saved"] });
  if (panel) observer.observe(panel, { attributes: true, attributeFilter: ["lang"] });
  function placeInline() {
    if (!id) {
      inline.remove();
      return;
    }
    if (inline.isConnected) return;
    const title = doc.querySelector("ytd-watch-metadata #title h1");
    if (title) {
      mirror();
      title.after(inline);
    }
  }
  function render(saved: boolean) {
    button.dataset.saved = String(saved);
    button.querySelector("span")!.textContent = saved ? "Saved ↗" : "Save to Library";
    button.title = saved ? "Open Library" : "Save to Library";
    button.setAttribute("aria-label", button.title);
    button.disabled = false;
  }
  function sync() {
    const next = current();
    if (next === id) {
      if (id && !inline.isConnected && !doc.hidden) placeInline();
      return;
    }
    id = next;
    button.disabled = true;
    placeInline();
    const request = ++revision;
    button.hidden = !id;
    if (!id) return;
    const key = "savedVideo:" + id;
    render(false);
    button.disabled = true;
    void storage.local.get(key).then(
      (data) => {
        if (request === revision) render(Boolean(data[key]));
      },
      () => {
        if (request === revision) render(false);
      },
    );
  }
  // Save playback only for bookmarked videos and only at explicit viewing boundaries.
  async function remember(event: Event) {
    const video = event.target;
    if (
      !(video instanceof HTMLVideoElement) ||
      video !== doc.querySelector("#movie_player video,.html5-video-player video") ||
      !id ||
      current() !== id ||
      button.dataset.saved !== "true" ||
      video.closest(".ad-showing") ||
      !Number.isFinite(video.currentTime)
    )
      return;
    const key = "savedVideo:" + id;
    const seconds = video.ended ? 0 : Math.floor(video.currentTime);
    try {
      const entry = (await storage.local.get(key))[key] as { title: string; custom?: boolean } | undefined;
      if (!entry || id !== current() || key !== "savedVideo:" + id) return;
      const title = cleanVideoTitle(doc.querySelector("ytd-watch-metadata h1")?.textContent);
      if (title && entry.title === id && !entry.custom) entry.title = title.slice(0, 300);
      await storage.local.set({ [key]: { ...entry, position: seconds } });
    } catch {
      /* Playback remains usable if the profile is read-only. */
    }
  }
  doc.addEventListener("pause", remember, true);
  doc.addEventListener("ended", remember, true);
  storage.onChanged.addListener((changes, area) => {
    const change = changes["savedVideo:" + id];
    if (area === "local" && change && id) {
      revision++;
      render(Boolean(change.newValue));
    }
  });
  button.addEventListener("click", async () => {
    if (!id || id !== current()) return sync();
    const request = ++revision;
    button.disabled = true;
    const saved = button.dataset.saved === "true";
    try {
      if (saved) {
        if (!(await chrome.runtime.sendMessage({ type: "openVideoLibrary" }))) throw Error("Library unavailable");
      } else {
        const title =
          cleanVideoTitle(doc.querySelector("ytd-watch-metadata h1")?.textContent) ?? cleanVideoTitle(doc.title) ?? id;
        const key = "savedVideo:" + id;
        const existing = await storage.local.get(key);
        if (revision !== request) return;
        if (existing[key]) return render(true);
        await storage.local.set({
          ["savedVideo:" + id]: { videoId: id, title: title.slice(0, 300), savedAt: Date.now() },
        });
      }
      if (revision === request) render(true);
    } catch {
      if (revision !== request) return;
      render(saved);
      button.querySelector("span")!.textContent = "Retry";
      button.title = "Could not access Library. Refresh the tab and retry.";
    }
  });
  sync();
  return sync;
}
