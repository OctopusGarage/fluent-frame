import type { HostResponse } from "@fluent-frame/shared";

export function playlistId(text: string): string | undefined {
  try {
    const url = new URL(text.trim());
    if (
      url.protocol !== "https:" ||
      !["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(url.hostname)
    )
      return;
    const id = url.searchParams.get("list");
    return id && /^[\w-]{10,100}$/.test(id) ? id : undefined;
  } catch {
    return;
  }
}

export function bindPlaylistImport() {
  const field = document.querySelector<HTMLTextAreaElement>("#playlist-url")!;
  const preview = document.querySelector<HTMLButtonElement>("#preview-playlist")!;
  const save = document.querySelector<HTMLButtonElement>("#save-playlist")!;
  const state = document.getElementById("playlist-state")!;
  const list = document.getElementById("playlist-items")!;
  document.getElementById("playlist")!.hidden = false;
  let revision = 0;
  let items: { videoId: string; title: string }[] = [];
  function clear() {
    revision++;
    items = [];
    list.replaceChildren();
    save.hidden = true;
    preview.disabled = false;
    state.textContent = "";
  }
  field.oninput = clear;
  preview.onclick = async () => {
    clear();
    const id = playlistId(field.value);
    if (!id) {
      state.textContent = "Paste a YouTube playlist link.";
      return;
    }
    const current = revision;
    preview.disabled = true;
    state.textContent = "Reading playlist…";
    try {
      const result: HostResponse = await chrome.runtime.sendMessage({ type: "listPlaylist", playlistId: id });
      if (current !== revision) return;
      if (!result?.ok || result.type !== "playlist") {
        state.textContent =
          result && !result.ok && result.code === "PLAYLIST_UNAVAILABLE"
            ? result.message
            : "Playlist import needs the updated local helper.";
        return;
      }
      const existing = await chrome.storage.local.get(result.videos.map((item) => "savedVideo:" + item.videoId));
      if (current !== revision) return;
      items = result.videos.filter((item) => !existing["savedVideo:" + item.videoId]);
      state.textContent = (result.truncated ? "First 500 items only. " : "") + "New videos · " + items.length;
      list.replaceChildren(
        ...items.map((item) => {
          const li = document.createElement("li");
          li.textContent = item.title;
          return li;
        }),
      );
      save.hidden = !items.length;
    } catch {
      if (current === revision) state.textContent = "Playlist import needs the updated local helper.";
    } finally {
      if (current === revision) preview.disabled = false;
    }
  };
  save.onclick = async () => {
    field.disabled = save.disabled = preview.disabled = true;
    try {
      const existing = await chrome.storage.local.get(items.map((item) => "savedVideo:" + item.videoId));
      const now = Date.now();
      const additions = Object.fromEntries(
        items
          .filter((item) => !existing["savedVideo:" + item.videoId])
          .map((item, index) => ["savedVideo:" + item.videoId, { ...item, savedAt: now - index }]),
      );
      await chrome.storage.local.set(additions);
      field.value = "";
      clear();
      state.textContent = Object.keys(additions).length ? "Saved to Library." : "Already in Library.";
    } catch {
      state.textContent = "Could not save changes.";
    } finally {
      field.disabled = save.disabled = preview.disabled = false;
    }
  };
}
