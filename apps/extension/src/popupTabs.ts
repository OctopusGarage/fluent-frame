import { extractYoutubeVideoIdFromUrl } from "./youtubeUrl.js";

export type PopupTabsDeps = {
  tabs: typeof chrome.tabs;
  setStatus(message: string): void;
  onLiveState?(active: boolean): void;
};

function tabMessageErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  return /Receiving end does not exist|Could not establish connection|Extension context invalidated/i.test(message)
    ? "Refresh the YouTube tab, then try again."
    : "Could not reach the YouTube page.";
}

function failedTabResponseMessage(response: unknown): string | undefined {
  if (!response || typeof response !== "object" || (response as { ok?: unknown }).ok !== false) {
    return undefined;
  }
  const message = (response as { message?: unknown }).message;
  return typeof message === "string" && message.trim() ? message : "Could not complete the page command.";
}

export function createPopupTabs(deps: PopupTabsDeps) {
  // Share concurrent reads only. A later command must see the current tab.
  let pending: Promise<chrome.tabs.Tab | undefined> | undefined;
  function activeTab() {
    return pending ??= deps.tabs.query({ active: true, currentWindow: true })
      .then(([tab]) => tab)
      .finally(() => { pending = undefined; });
  }

  async function sendActiveTabMessage(message: unknown, pendingMessage: string, successMessage: string): Promise<void> {
    try {
      const tab = await activeTab();
      if (!tab?.id) {
        deps.setStatus("No active tab.");
        return;
      }
      if (message && (message as {type?: string}).type === "popupGenerate" && tab.url && !extractYoutubeVideoIdFromUrl(tab.url)) {
        deps.setStatus("Open a YouTube video first.");
        return;
      }
      deps.setStatus(pendingMessage);
      const response = await deps.tabs.sendMessage(tab.id, message);
      const failureMessage = failedTabResponseMessage(response);
      if (failureMessage) {
        deps.setStatus(failureMessage);
        return;
      }
      if (typeof response?.active === "boolean") {
        deps.onLiveState?.(response.active);
        deps.setStatus(
          response.active ? "Check the YouTube panel for translation status." : "Live translation stopped.",
        );
      } else deps.setStatus(successMessage);
    } catch (error) {
      deps.setStatus(tabMessageErrorMessage(error));
    }
  }

  return {
    async videoTitle() {
      const tab = await activeTab();
      return extractYoutubeVideoIdFromUrl(tab?.url) ? tab?.title?.replace(/ - YouTube$/, "") : undefined;
    },
    async readTask() {
      try {
        const tab = await activeTab();
        if (!tab?.id || !extractYoutubeVideoIdFromUrl(tab.url)) return;
        return await deps.tabs.sendMessage(tab.id, { type: "popupTask" });
      } catch {
        return undefined;
      }
    },
    switchTask() {
      return sendActiveTabMessage({ type: "popupSwitch" }, "Starting generation on this YouTube tab...", "Generation started on the YouTube page.");
    },
    async readLiveState() {
      try {
        const tab = await activeTab();
        if (!tab?.id || !extractYoutubeVideoIdFromUrl(tab.url)) return;
        const response = await deps.tabs.sendMessage(tab.id, { type: "popupLiveState" });
        if (typeof response?.active === "boolean") deps.onLiveState?.(response.active);
      } catch {
        // A tab opened before installation may have no content script yet.
      }
    },
    generate() {
      return sendActiveTabMessage(
        { type: "popupGenerate" },
        "Starting generation on this YouTube tab...",
        "Generation started on the YouTube page.",
      );
    },
    togglePane() {
      return sendActiveTabMessage({ type: "popupTogglePanel" }, "Toggling page pane...", "Page pane toggled.");
    },
    resetPane() {
      return sendActiveTabMessage({ type: "popupResetUi" }, "Resetting page pane...", "Page pane layout reset.");
    },
    async enqueueCurrent(
      enqueue: (input: { videoId: string; url: string; title?: string }) => Promise<void>,
    ): Promise<void> {
      try {
        const tab = await activeTab();
        const tabUrl = tab?.url;
        const videoId = extractYoutubeVideoIdFromUrl(tabUrl);
        if (!videoId || !tabUrl) {
          deps.setStatus("Open a YouTube video first.");
          return;
        }
        await enqueue({
          videoId,
          url: tabUrl,
          ...(tab.title ? { title: tab.title } : {}),
        });
      } catch {
        deps.setStatus("Could not add current video to queue.");
      }
    },
  };
}
