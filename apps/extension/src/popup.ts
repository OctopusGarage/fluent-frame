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

document.getElementById("generate")?.addEventListener("click", async () => {
  await tabs.generate();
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
    if (!native) {
      void tabs.readLiveState();
      return;
    }
    void health.refresh();

    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("#views button"));
    let timer: number | undefined;
    for (const button of buttons) {
      button.addEventListener("click", () => {
        const view = button.getAttribute("aria-controls")!;
        if (button.getAttribute("aria-pressed") === "true") return;
        setStatus("");
        document.querySelector("footer")!.hidden = view !== "translate";
        document.getElementById("setup")!.hidden = view !== "translate";
        for (const item of buttons) {
          item.setAttribute("aria-pressed", String(item === button));
          document.getElementById(item.getAttribute("aria-controls")!)!.hidden = item !== button;
        }
        window.clearInterval(timer);
        if (view === "queue") {
          void queue.refresh();
          timer = window.setInterval(() => {
            if (!document.hidden && !document.activeElement?.closest("#queue-list")) {
              void queue.refresh({ preserveStatusOnFailure: true });
            }
          }, QUEUE_REFRESH_INTERVAL_MS);
        }
        if (view === "library") void library.refresh();
      });
    }
  })
  .catch(() => setStatus("Cannot read translation settings."));
