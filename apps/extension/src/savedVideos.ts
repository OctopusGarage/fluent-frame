import { extractYoutubeVideoIdFromUrl, parseYoutubeLink } from "./youtubeUrl.js";
import { formatPopupRelativeTime } from "./popupRelativeTime.js";

type SavedVideo = { videoId: string; title: string; savedAt: number; position?: number };
const prefix = "savedVideo:";

export function bindSavedVideos(native: boolean, loadHistory: () => void) {
  const byId = (id: string) => document.getElementById(id)!;
  const button = (id: string) => byId(id) as HTMLButtonElement;
  const search = byId("saved-search") as HTMLInputElement;
  const url = byId("save-url") as HTMLInputElement;
  const label = byId("save-title") as HTMLInputElement;
  url.oninput = () => {
    url.removeAttribute("aria-invalid");
    label.hidden = !extractYoutubeVideoIdFromUrl(url.value.trim());
    label.value = "";
    notice.textContent = "";
  };
  const list = byId("saved-list");
  const notice = byId("save-status");
  const current = button("save-current");
  const full = location.hash === "#library";
  if (full) {
    byId("saved-hint").hidden = false;
    const importer = byId("import-links");
    importer.hidden = false;
    const lines = importer.querySelector("textarea")!;
    importer.querySelector("button")!.onclick = async () => {
      const links = lines.value.trim().split(/\s+/).map(parseYoutubeLink);
      if (!links.every((link) => link !== undefined)) {
        notice.textContent = "Paste a YouTube video or Shorts link.";
        return;
      }
      try {
        const additions: Record<string, SavedVideo> = {};
        const existing = await chrome.storage.local.get(links.map(({ videoId }) => prefix + videoId));
        for (const link of links) {
          const key = prefix + link.videoId;
          if (!existing[key]) additions[key] ??= { ...link, title: link.videoId, savedAt: Date.now() };
        }
        await chrome.storage.local.set(additions);
        lines.value = "";
        notice.textContent = Object.keys(additions).length ? "Saved to Library." : "Already in Library.";
        await load();
      } catch {
        notice.textContent = "Could not save changes.";
      }
    };
  }
  let saved: SavedVideo[] = [];
  let limit = 20;
  let revision = 0;
  let active: SavedVideo | undefined;
  function view(history: boolean) {
    byId("saved-card").hidden = history;
    byId("subtitle-library-card").hidden = !history;
    button("saved-view").setAttribute("aria-pressed", String(!history));
    button("history-view").setAttribute("aria-pressed", String(history));
    if (history) loadHistory();
  }
  byId("library-views").hidden = !native;
  button("saved-view").onclick = () => view(false);
  button("history-view").onclick = () => view(true);
  function render() {
    const query = search.value.trim().toLowerCase();
    const rows = saved.filter((v) => (v.title + " " + v.videoId).toLowerCase().includes(query));
    button("saved-view").textContent = "Saved · " + saved.length;
    if (active) {
      const exists = saved.some((v) => v.videoId === active?.videoId);
      current.hidden = false;
      current.disabled = exists;
      current.textContent = exists ? "✓ Current video saved" : "Save current video";
      current.title = active.title;
    }
    search.hidden = !saved.length && !query;
    byId("saved-more").hidden = rows.length <= limit;
    byId("saved-summary").textContent = rows.length
      ? ""
      : query
        ? "No matching videos."
        : "Save a video from the YouTube panel or paste a link above. No subtitles required.";
    list.replaceChildren(
      ...rows.slice(0, limit).map((v) => {
        const row = document.createElement("article");
        row.className = "subtitle-library-item";
        const link = document.createElement("a");
        link.href = "https://www.youtube.com/watch?v=" + v.videoId;
        link.target = "_blank";
        link.rel = "noopener";
        link.title = v.title;
        const title = document.createElement("strong");
        title.textContent = v.title;
        const detail = document.createElement("small");
        detail.textContent =
          "Saved " + formatPopupRelativeTime(new Date(v.savedAt).toISOString()) + " · Open on YouTube ↗";
        link.append(title, detail);
        const remove = document.createElement("button");
        remove.textContent = "Remove";
        remove.setAttribute("aria-label", "Remove " + v.title + " from Library");
        remove.onclick = async () => {
          try {
            await chrome.storage.local.remove(prefix + v.videoId);
            notice.textContent = "Removed from saved videos. ";
            const undo = document.createElement("button");
            undo.textContent = "Undo";
            undo.onclick = () => void save(v);
            notice.append(undo);
          } catch {
            notice.textContent = "Could not remove video. Try again.";
          }
        };
        row.append(link);
        if (v.position && Number.isFinite(v.position) && v.position > 0) {
          link.href += "&t=" + Math.floor(v.position) + "s";
          if (full)
            detail.textContent +=
              " · " + Math.floor(v.position / 60) + ":" + String(Math.floor(v.position % 60)).padStart(2, "0");
        }
        if (full) {
          const rename = document.createElement("button");
          rename.textContent = "Rename";
          rename.onclick = () => {
            const editor = document.createElement("input");
            editor.value = v.title;
            editor.maxLength = 300;
            editor.setAttribute("aria-label", "Enter a video title");
            link.replaceWith(editor);
            editor.select();
            rename.textContent = "Save";
            const submit = async () => {
              const title = editor.value.trim();
              if (!title) return editor.focus();
              const key = prefix + v.videoId;
              try {
                const latest = (await chrome.storage.local.get(key))[key];
                if (latest) await chrome.storage.local.set({ [key]: { ...latest, title, custom: true } });
                await load();
              } catch {
                notice.textContent = "Could not save changes.";
              }
            };
            rename.onclick = submit;
            editor.onkeydown = (event) => {
              if (event.key === "Enter" && !event.isComposing) void submit();
              if (event.key === "Escape") render();
            };
          };
          row.append(rename);
        }
        row.append(remove);
        return row;
      }),
    );
  }
  async function load() {
    const request = ++revision;
    try {
      const data = (await chrome.storage.local.get(chrome.storage.local.getKeys ? (await chrome.storage.local.getKeys()).filter(k=>k.startsWith(prefix)) : null)) as Record<string, SavedVideo>;
      if (request !== revision) return;
      saved = Object.entries(data)
        .filter(
          ([key, v]) =>
            key.startsWith(prefix) &&
            key === prefix + v?.videoId &&
            /^[\w-]{11}$/.test(v.videoId) &&
            typeof v.title === "string" &&
            Number.isFinite(v.savedAt) &&
            Math.abs(v.savedAt) < 8.64e15,
        )
        .map(([, v]) => v as SavedVideo)
        .sort((a, b) => b.savedAt - a.savedAt);
      render();
    } catch {
      notice.textContent = "Could not read saved videos. Reopen Library.";
    }
  }
  async function save(video: SavedVideo) {
    try {
      const key = prefix + video.videoId;
      const exists = (await chrome.storage.local.get(key))[key] as (SavedVideo & { custom?: boolean }) | undefined;
      if (!exists) await chrome.storage.local.set({ [key]: { ...video, savedAt: video.savedAt || Date.now() } });
      else if (exists.title === video.videoId && video.title !== video.videoId && !exists.custom)
        await chrome.storage.local.set({ [key]: { ...exists, title: video.title } });
      notice.textContent = exists ? "Already in Library." : "Saved to Library.";
      url.removeAttribute("aria-invalid");
      url.value = search.value = label.value = "";
      label.hidden = true;
      list.scrollTop = 0;
      await load();
    } catch {
      notice.textContent = "Could not save video. Check extension storage.";
    }
  }
  byId("save-form").onsubmit = (event) => {
    event.preventDefault();
    const link = parseYoutubeLink(url.value);
    if (!link) {
      notice.textContent = "Paste a YouTube video or Shorts link.";
      url.setAttribute("aria-invalid", "true");
      url.select();
      return;
    }
    const { videoId } = link;
    void save({
      ...link,
      title: label.value.trim() || (active?.videoId === videoId ? active.title : videoId),
      savedAt: 0,
    });
  };
  current.onclick = () => {
    if (active) void save(active);
  };
  search.oninput = () => {
    notice.textContent = "";
    limit = 20;
    list.scrollTop = 0;
    render();
  };
  button("saved-more").onclick = () => {
    limit += 20;
    render();
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (!byId("library").hidden && area === "local" && Object.keys(changes).some((key) => key.startsWith(prefix)))
      void load();
  });
  return async () => {
    view(false);
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const videoId = extractYoutubeVideoIdFromUrl(tab?.url);
    active = videoId ? { videoId, title: tab?.title?.replace(/ - YouTube$/, "") || videoId, savedAt: 0 } : undefined;
    current.hidden = !active;
    await load();
  };
}
