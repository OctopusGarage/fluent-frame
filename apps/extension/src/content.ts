import { bindVideoBookmark } from "./videoBookmark.js";
import type { Translation } from "@fluent-frame/shared";
import { liveTranslator } from "./browserTranslator.js";
import { cleanVideoTitle, createContentVideoActions } from "./contentVideoActions.js";
import { createVideoLearningSession } from "./generationSession.js";
import { createRuntimeLearningGenerationClient, type ContentScriptRuntime } from "./learningGenerationClient.js";
import { createNativePersonalNotesStore } from "./nativePersonalNotesStore.js";
import { createCoachUi } from "./ui.js";
import { extractVideoIdFromUrl } from "./video.js";
import { createYouTubePage } from "./youtubePage.js";
export type { ContentScriptRuntime };

type BootstrapWindow = Window & {
  __fluentFrameBootstrapped?: boolean;
  MutationObserver?: typeof MutationObserver;
};

const SYNC_INTERVAL_MS = 50;

const VIDEO_CARD_SELECTOR = [
  "ytd-compact-video-renderer",
  "ytd-video-renderer",
  "ytd-rich-item-renderer",
  "ytd-grid-video-renderer",
  "ytd-playlist-panel-video-renderer",
].join(",");

function titleForRightClickedVideo(anchor: HTMLAnchorElement): string | undefined {
  const card = anchor.closest(VIDEO_CARD_SELECTOR);
  const titleElement = card?.querySelector("#video-title, a#video-title, h3, h3 a, yt-formatted-string#video-title");
  return (
    cleanVideoTitle(titleElement?.textContent) ??
    cleanVideoTitle(anchor.getAttribute("title")) ??
    cleanVideoTitle(anchor.getAttribute("aria-label")) ??
    cleanVideoTitle(card?.querySelector("[title]")?.getAttribute("title")) ??
    cleanVideoTitle(card?.querySelector("[aria-label]")?.getAttribute("aria-label"))
  );
}

export function bootstrapContentScript(doc: Document, win: Window, runtime: ContentScriptRuntime): void {
  const bootstrapWindow = win as BootstrapWindow;
  if (bootstrapWindow.__fluentFrameBootstrapped) {
    return;
  }
  bootstrapWindow.__fluentFrameBootstrapped = true;

  const storage = typeof chrome !== "undefined" ? chrome.storage : undefined;
  let selection: Translation | undefined;
  let loaded = !storage?.local;
  const page = createYouTubePage(doc);
  const videoActions = createContentVideoActions(runtime, {
    fallbackTitle: () => doc.title,
  });
  let lastMarkedVideoMetadataKey = "";

  doc.addEventListener(
    "contextmenu",
    (event) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }
      const anchor = target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor) {
        return;
      }
      let videoId: string | undefined;
      try {
        videoId = extractVideoIdFromUrl(anchor.href);
      } catch {
        return;
      }
      if (!videoId) {
        return;
      }
      const title = titleForRightClickedVideo(anchor);
      videoActions.rememberContextMenuLink({ videoId, url: anchor.href, ...(title ? { title } : {}) });
    },
    true,
  );

  function markCurrentVideoMetadata(): void {
    if (!loaded || selection?.engine === "chrome") return;
    const videoId = page.currentVideoId();
    const title = cleanVideoTitle(doc.title);
    if (!videoId || !title) {
      return;
    }
    const key = `${videoId}:en:${title}`;
    if (key === lastMarkedVideoMetadataKey) {
      return;
    }
    lastMarkedVideoMetadataKey = key;
    videoActions.markVideoWatched({ videoId, captionLanguage: "en", title });
  }

  const ui = createCoachUi(doc, {
    notesStore: createNativePersonalNotesStore(runtime),
    onJumpToMs(startMs) {
      const video = page.mainVideo();
      if (video) {
        video.currentTime = startMs / 1000;
      }
    },
    onEnqueueVideo() {
      const videoId = page.currentVideoId();
      if (!videoId) {
        ui.setError("Open a YouTube video first.");
        return;
      }
      ui.setStatus("Adding video to queue...");
      videoActions.enqueueVideo(
        { videoId, url: doc.location.href, title: doc.title },
        {
          onSuccess(message) {
            ui.setStatus(message);
          },
          onError(message) {
            ui.setError(message);
          },
        },
      );
    },
  });
  ui.mount(doc.body);
  const syncBookmark = storage?.local ? bindVideoBookmark(doc, page.currentVideoId, storage) : undefined;

  function updateAction(active: boolean) {
    const button = doc.getElementById("ff-generate");
    const title = button?.querySelector(".ff-command-title");
    if (!button || !title) return;
    const local = selection?.engine === "chrome";
    title.textContent = local ? (active ? "Stop live translation" : "Start live translation") : "Generate subtitles";
    button.setAttribute("aria-label", local ? title.textContent : "Generate learning subtitles");
    if (!local) title.textContent = "Generate";
  }
  const live = liveTranslator(doc, win, page.currentVideoId, (message) => ui.setStatus(message), updateAction);
  function reconcilePlayerUi(): void {
    if (live.active()) live.update(page.mainVideo());
    if (!page.currentVideoId()) {
      ui.attachPlayerButton();
      return;
    }
    const video = page.mainVideo();
    if (!video) {
      ui.attachPlayerButton();
      return;
    }
    ui.attachPlayerButton(video);
    ui.placeSubtitleOverlay(video);
    ui.sync(video.currentTime * 1000);
  }

  const session = createVideoLearningSession({
    doc,
    win,
    generationClient: createRuntimeLearningGenerationClient(runtime, doc),
    ui,
    currentVideoId: page.currentVideoId,
    markVideoWatched(videoId, captionLanguage) {
      videoActions.markVideoWatched({ videoId, captionLanguage });
    },
    reconcilePlayerUi,
  });

  function generate(videoId: string) {
    if (!loaded) {
      ui.setError("Translation settings unavailable. Reload the page.");
      return;
    }
    if (selection?.engine === "chrome") {
      if (live.active()) {
        live.stop();
        session.cancel();
        ui.clearResult("Live translation stopped.");
        return;
      }
      ui.clearResult("Starting live translation…");
      void live.start(videoId, selection.target);
      if (!selection.enhance) return;
    }
    session.start(videoId);
  }
  function apply(raw: unknown) {
    const value =
      raw === undefined && typeof __FF_DEFAULT_TRANSLATION__ !== "undefined"
        ? __FF_DEFAULT_TRANSLATION__
        : (raw as Translation | undefined);
    selection = value;
    loaded = true;
    const local = value?.engine === "chrome";
    const enqueue = doc.getElementById("ff-enqueue");
    if (enqueue) enqueue.hidden = local;
    updateAction(false);
    const subtitle = doc.querySelector("#ff-panel .ff-subtitle");

    if (subtitle) {
      const languages: Record<string, string> = { "zh-Hans": "简体中文", "zh-Hant": "繁體中文" };
      subtitle.textContent = value
        ? "English → " +
          (languages[value.target] ??
            new Intl.DisplayNames(["en"], { type: "language" }).of(value.target) ??
            value.target)
        : "English captions";
    }
    const translationOnly = value && value.mode !== "learn" && !value.enhance;
    for (const item of Array.from(doc.querySelectorAll<HTMLElement>("#ff-display [data-learning-only]"))) {
      item.hidden = Boolean(translationOnly);
    }
  }
  if (storage?.local) {
    storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes.translation) return;
      session.cancel();
      live.stop();
      lastMarkedVideoMetadataKey = "";
      ui.clearResult("Translation settings updated.");
      apply(changes.translation.newValue);
    });
    void storage.local.get("translation").then(
      (data) => {
        if (!loaded) apply(data.translation);
      },
      () => ui.setError("Cannot read translation settings."),
    );
    win.addEventListener("pagehide", () => live.stop());
  }

  function bindGenerateButton(): void {
    const button = doc.getElementById("ff-generate");
    button?.addEventListener("click", () => {
      const videoId = page.currentVideoId();
      if (!videoId) {
        ui.setError("Open a YouTube video first.");
        return;
      }
      generate(videoId);
    });
  }

  function bindPopupMessageListener(): void {
    runtime.onMessage?.addListener((message: unknown, _sender: unknown, sendResponse: (response: unknown) => void) => {
      const acknowledge = (response: unknown): void => {
        if (typeof sendResponse === "function") {
          sendResponse(response);
        }
      };
      if (!message || typeof message !== "object") {
        return;
      }
      if ((message as { type?: unknown }).type === "popupTogglePanel") {
        ui.togglePanel();
        acknowledge({ ok: true });
        return true;
      }
      if ((message as { type?: unknown }).type === "popupResetUi") {
        ui.resetUiState();
        acknowledge({ ok: true });
        return true;
      }
      if ((message as { type?: unknown }).type === "popupLiveState") {
        acknowledge({ ok: true, active: live.active() });
        return true;
      }
      if ((message as { type?: unknown }).type !== "popupGenerate") {
        return;
      }
      const videoId = page.currentVideoId();
      if (!videoId) {
        ui.setError("Open a YouTube video first.");
        acknowledge({ ok: false, message: "Open a YouTube video first." });
        return true;
      }
      generate(videoId);
      acknowledge(selection?.engine === "chrome" ? { ok: true, active: live.active() } : { ok: true });
      return true;
    });
  }

  function startSyncLoop(): void {
    win.setInterval(() => {
      reconcilePlayerUi();
    }, SYNC_INTERVAL_MS);
  }

  function startPlayerObserver(): void {
    const Observer = (win as BootstrapWindow).MutationObserver;
    if (!Observer) {
      return;
    }
    function isExtensionOwnedMutation(record: MutationRecord): boolean {
      const ElementCtor = doc.defaultView?.Element;
      if (!ElementCtor) {
        return false;
      }
      const target = record.target;
      if (
        target instanceof ElementCtor &&
        target.closest("#ff-root,#ff-overlay,#ff-video-now,#ff-video-badge,#ff-panel")
      ) {
        return true;
      }
      const changedNodes = [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)];
      return (
        changedNodes.length > 0 &&
        changedNodes.every((node) => {
          return (
            node instanceof ElementCtor &&
            Boolean(node.closest("#ff-root,#ff-overlay,#ff-video-now,#ff-video-badge,#ff-panel"))
          );
        })
      );
    }
    const observer = new Observer((records) => {
      if (records.length > 0 && records.every(isExtensionOwnedMutation)) {
        return;
      }
      reconcilePlayerUi();
    });
    observer.observe(doc.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["class", "style", "hidden"],
    });
    reconcilePlayerUi();
  }

  function startNavigationLoop(): void {
    win.setInterval(() => {
      session.handleNavigation(page.currentVideoId());
      syncBookmark?.();
      markCurrentVideoMetadata();
    }, 500);
  }

  bindGenerateButton();
  bindPopupMessageListener();
  startPlayerObserver();
  startSyncLoop();
  markCurrentVideoMetadata();
  startNavigationLoop();
}

if (typeof chrome !== "undefined" && chrome.runtime) {
  bootstrapContentScript(document, window, chrome.runtime);
}
