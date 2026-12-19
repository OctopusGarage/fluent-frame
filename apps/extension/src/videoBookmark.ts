import { cleanVideoTitle } from "./contentVideoActions.js";

export function bindVideoBookmark(doc: Document, current: () => string | undefined, storage: typeof chrome.storage) {
  const button = doc.querySelector<HTMLButtonElement>("#ff-save-video")!;
  let id: string | undefined;
  let revision = 0;
  function render(saved: boolean) {
    button.dataset.saved = String(saved);
    button.querySelector("span")!.textContent = saved ? "Library ↗" : "Save to Library";
    button.title = saved ? "Open Library" : "Save to Library";
    button.setAttribute("aria-label", button.title);
    button.disabled = false;
  }
  function sync() {
    if (current() === id) return;
    id = current();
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
