import { bindProviders } from "./providerForm.js";
import { createPopupHealth } from "./popupHealth.js";
import { createPopupTabs } from "./popupTabs.js";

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

document.getElementById("refresh-health")?.addEventListener("click", () => {
  void health.refresh();
});

void bindProviders(setStatus)
  .then((native) => {
    const layered = document.body.hasAttribute("data-layered");
    const helper = native || layered;
    if (helper && !location.hash) {
      requestAnimationFrame(() => requestAnimationFrame(() => health.checkOnOpen()));
    }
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
    const loadViews = () => import("./popupViews.js").then(({ bindPopupViews }) =>
      bindPopupViews(tabs, native, helper, setStatus, statusFor),
    );
    let loading: ReturnType<typeof loadViews> | undefined;
    let views: Awaited<ReturnType<typeof loadViews>> | undefined;
    let navigation = 0;
    for (const button of buttons) {
      button.addEventListener("click", async () => {
        const view = button.getAttribute("aria-controls")!;
        const current = ++navigation;
        if (button.getAttribute("aria-pressed") === "true") return;
        if (view !== "translate" && !views) {
          try {
            views = await (loading ??= loadViews());
          } catch {
            loading = undefined;
            if (current === navigation) setStatus("Could not open view. Please try again.");
            return;
          }
          if (current !== navigation) return;
        }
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
        views?.stop();
        if (view === "queue") views?.openQueue();
        if (view === "library") void views?.openLibrary();
      });
    }
    if (location.hash === "#library") {
      document.querySelector<HTMLButtonElement>('[aria-controls="library"]')!.click();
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
