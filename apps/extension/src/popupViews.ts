import { bindLibraryTransfer } from "./libraryTransfer.js";
import { bindPlaylistImport } from "./playlistImport.js";
import { bindStudyLibrary } from "./studyLibrary.js";
import { bindSavedVideos } from "./savedVideos.js";
import { createPopupLibrary } from "./popupLibrary.js";
import { createPopupQueue } from "./popupQueue.js";
import type { createPopupTabs } from "./popupTabs.js";

const QUEUE_REFRESH_INTERVAL_MS = 5_000;

export function bindPopupViews(
  tabs: ReturnType<typeof createPopupTabs>,
  native: boolean,
  helper: boolean,
  setStatus: (message: string) => void,
  statusFor: (view: string) => (message: string) => void,
) {
  const queue = createPopupQueue({
    doc: document,
    runtime: chrome.runtime,
    openTab: async (url) => {
      await chrome.tabs.create({ url });
    },
    setStatus: statusFor("queue"),
  });

  const library = createPopupLibrary({
    doc: document,
    runtime: chrome.runtime,
    openTab: async (url) => {
      await chrome.tabs.create({ url });
    },
    setStatus: statusFor("library"),
  });

  document.getElementById("enqueue-current")?.addEventListener("click", async () => {
    await tabs.enqueueCurrent((input) => queue.sendAction({ type: "enqueueVideo", ...input }));
  });

  queue.bindUrlForm();

  const openLibrary = bindSavedVideos(helper, () => void library.refresh());
  let timer: number | undefined;
  function stop() {
    window.clearInterval(timer);
  }
  function openQueue() {
    stop();
    void queue.refresh();
    timer = window.setInterval(() => {
      if (!document.hidden) void queue.refresh({ preserveStatusOnFailure: true });
    }, QUEUE_REFRESH_INTERVAL_MS);
  }
  if (location.hash === "#library") {
    document.body.classList.add("collection");
    bindLibraryTransfer();
    bindPlaylistImport();
    const study = bindStudyLibrary();
    const field = (id: string) => document.getElementById(id)!;
    field("library-views").hidden = false;
    field("study-view").hidden = false;
    field("jobs-view").hidden = !native;
    field("history-view").hidden = !helper;
    for (const id of ["saved-view", "history-view", "study-view", "jobs-view"]) {
      field(id).addEventListener("click", () => {
        for (const item of Array.from(document.querySelectorAll("#library-views button")))
          item.setAttribute("aria-pressed", String(item.id === id));
        field("study-card").hidden = id !== "study-view";
        field("saved-card").hidden = id !== "saved-view";
        field("subtitle-library-card").hidden = id !== "history-view";
        field("queue").hidden = id !== "jobs-view";
        stop();
        if (id === "study-view") void study();
        setStatus("");
        if (id === "jobs-view") {
          field("library").after(field("queue"));
          field("enqueue-current").hidden = true;
          openQueue();
        }
      });
    }
    document.getElementById("open-collection")!.hidden = true;
    document.getElementById("views")!.hidden = true;
    document.querySelector("header span")!.textContent = "Video library";
    document.title = document.documentElement.lang === "zh-CN" ? "视频库 · FluentFrame" : "Library · FluentFrame";
  }
  return { openLibrary, openQueue, stop };
}
