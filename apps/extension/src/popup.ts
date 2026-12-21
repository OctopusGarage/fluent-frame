import {bindLibraryTransfer} from "./libraryTransfer.js";
import { bindPlaylistImport } from "./playlistImport.js";
import { bindStudyLibrary } from "./studyLibrary.js";
import { bindSavedVideos } from "./savedVideos.js";
import { bindProviders } from "./providerForm.js";
import { createPopupHealth } from "./popupHealth.js";
import { createPopupLibrary } from "./popupLibrary.js";
import { createPopupQueue } from "./popupQueue.js";
import { createPopupTabs } from "./popupTabs.js";

const QUEUE_REFRESH_INTERVAL_MS = 5_000;

function setStatus(message: string): void {
  const status = document.getElementById("status");
  if (status) {
    status.textContent = message;
  }
}

function statusFor(view: string) {
  return (message: string) => {
    if (!document.getElementById(view)?.hidden) setStatus(message);
  };
}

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

const tabs = createPopupTabs({
  tabs: chrome.tabs,
  onLiveState(active) {
    document.getElementById("generate")!.textContent = active ? "Stop live translation" : "Start live translation";
  },
  setStatus,
});

const health = createPopupHealth({
  doc: document,
  runtime: chrome.runtime,
  setStatus: statusFor("translate"),
});

const sports = document.querySelector<HTMLInputElement>("#sports-lookup");
if (sports && chrome.storage?.local) {
  void chrome.storage.local.get("sportsLookup").then(({ sportsLookup }) => {
    sports.checked = sportsLookup === true;
    sports.disabled = false;
  }).catch(() => setStatus("Cannot read sports settings"));
  sports.addEventListener("change", async () => {
    sports.disabled = true;
    try {
      await chrome.storage.local.set({ sportsLookup: sports.checked });
    } catch {
      sports.checked = !sports.checked;
      setStatus("Cannot save sports settings");
    } finally {
      sports.disabled = false;
    }
  });
}

const generateButton = document.getElementById("generate")!;
let taskRevision = 0;
async function refreshTask() {
  const revision = ++taskRevision;
  const task = await tabs.readTask();
  if (revision !== taskRevision) return;
  const label = document.getElementById("task-provider")!;
  label.textContent = typeof task?.provider === "string" ? task.provider : "";
  document.getElementById("task-state")!.hidden = !label.textContent;
  if (generateButton.dataset.repair) return;
  if (task?.pending) {
    generateButton.dataset.switch = "true";
    generateButton.textContent = "Switch now";
  } else if (generateButton.dataset.switch) {
    location.reload();
  }
}

document.getElementById("generate")?.addEventListener("click", async () => {
  if (document.getElementById("generate")!.dataset.repair) {
    const setup = document.querySelector<HTMLDetailsElement>("#setup")!;
    setup.open = true;
    document.getElementById("refresh-health")!.focus();
    return;
  }
  if (generateButton.dataset.switch) await tabs.switchTask();
  else await tabs.generate();
  await refreshTask();
});

document.getElementById("toggle-page-pane")?.addEventListener("click", async () => {
  await tabs.togglePane();
});

document.getElementById("reset-page-pane")?.addEventListener("click", async () => {
  await tabs.resetPane();
});

document.getElementById("enqueue-current")?.addEventListener("click", async () => {
  await tabs.enqueueCurrent((input) => queue.sendAction({ type: "enqueueVideo", ...input }));
});

queue.bindUrlForm();

document.getElementById("refresh-health")?.addEventListener("click", () => {
  void health.refresh();
});

void bindProviders(setStatus)
  .then((native) => {
    const layered = document.body.hasAttribute("data-layered");
    const helper = native || layered;
    const openLibrary = bindSavedVideos(helper, () => void library.refresh());
    if (helper && !location.hash) void health.refresh();
    void tabs
      .videoTitle()
      .then((title) => {
        if (!title) return;
        const label = document.getElementById("video-context")!;
        label.textContent = title;
        label.title = label.textContent;
        label.hidden = false;
      })
      .catch(() => {});
    if (!location.hash) {
      chrome.runtime.onMessage?.addListener((message) => {
        if (message?.type === "taskStateChanged") void refreshTask();
      });
      void refreshTask();
    }
    if (!native) {
      void tabs.readLiveState();
      document.querySelector<HTMLButtonElement>('[aria-controls="queue"]')!.hidden = true;
    }

    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("#views button"));
    let timer: number | undefined;
    for (const button of buttons) {
      button.addEventListener("click", () => {
        const view = button.getAttribute("aria-controls")!;
        if (button.getAttribute("aria-pressed") === "true") return;
        setStatus("");
        document.getElementById("status")!.hidden = view === "translate" && document.body.hasAttribute("data-editing");
        (document.getElementById("setup") as HTMLDetailsElement).open = false;
        document.querySelector("footer")!.hidden = view !== "translate";
        document.getElementById("setup")!.hidden =
          !helper || view !== "translate" || document.body.hasAttribute("data-editing");
        for (const item of buttons) {
          item.setAttribute("aria-pressed", String(item === button));
          document.getElementById(item.getAttribute("aria-controls")!)!.hidden = item !== button;
        }
        window.clearInterval(timer);
        if (view === "queue") {
          void queue.refresh();
          timer = window.setInterval(() => {
            if (!document.hidden) {
              void queue.refresh({ preserveStatusOnFailure: true });
            }
          }, QUEUE_REFRESH_INTERVAL_MS);
        }
        if (view === "library") void openLibrary();
      });
    }
    if (location.hash === "#library") {
      document.querySelector<HTMLButtonElement>('[aria-controls="library"]')!.click();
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
          window.clearInterval(timer);
          if (id === "study-view") void study();
          setStatus("");
          if (id === "jobs-view") {
            field("library").after(field("queue"));
            field("enqueue-current").hidden = true;
            void queue.refresh();
            timer = window.setInterval(() => {
              if (!document.hidden) void queue.refresh({ preserveStatusOnFailure: true });
            }, QUEUE_REFRESH_INTERVAL_MS);
          }
        });
      }
      document.getElementById("open-collection")!.hidden = true;
      document.getElementById("views")!.hidden = true;
      document.querySelector("header span")!.textContent = "Video library";
      document.title = document.documentElement.lang === "zh-CN" ? "视频库 · FluentFrame" : "Library · FluentFrame";
    }
  })
  .catch(() => setStatus("Cannot read translation settings."));

if (chrome.runtime.getManifest?.().key) {
  const guide = document.createElement("a");
  guide.href = chrome.runtime.getURL("welcome.html");
  guide.target = "_blank";
  guide.textContent = "FluentFrame " + chrome.runtime.getManifest().version + " · Setup / 安装与更新 ↗";
  guide.style.cssText = "display:block;text-align:center;color:#86e6ca;font-size:12px;padding:6px";
  document.body.append(guide);
  document.getElementById("setup-guide")?.replaceChildren(guide.cloneNode(true));
}
