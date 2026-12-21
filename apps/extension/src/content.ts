import { canUsePlayerCaptions, captionErrors } from "@fluent-frame/shared/dist/captionErrors.js";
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
    deferNotes: true,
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
    openPhrases = false;
    doc.getElementById("ff-reopen")!.hidden = true;
    const local = selection?.engine === "chrome";
    title.textContent = local ? (active ? "Stop live translation" : "Start live translation") : "Generate subtitles";
    button.setAttribute("aria-label", local ? title.textContent : "Generate learning subtitles");
    if (!local) title.textContent = "Generate";
  }
  const stopButton = doc.getElementById("ff-stop")!;
  const runningLine = doc.getElementById("ff-running")!;
  const provider = doc.getElementById("ff-provider")!;
  const switchButton = doc.getElementById("ff-switch")!;
  const generationOptions = doc.getElementById("ff-generation-options")!;
  const choices = doc.getElementById("ff-generation-choices")!;
  function toggleChoices(open: boolean) {
    choices.hidden = !open;
    generationOptions.setAttribute("aria-expanded", String(open));
  }
  generationOptions.onclick = () => {
    toggleChoices(choices.hidden);
    if (!choices.hidden) doc.getElementById("ff-regenerate")!.focus({ preventScroll: true });
  };
  doc.getElementById("ff-panel")!.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || choices.hidden) return;
    event.stopPropagation();
    toggleChoices(false);
    generationOptions.focus();
  });
  doc.addEventListener("pointerdown", (event) => {
    if (!choices.hidden && !event.composedPath().includes(choices) && !event.composedPath().includes(generationOptions))
      toggleChoices(false);
  }, true);
  let pending: { newValue?: unknown } | undefined;
  function notifyPopup() {
    if (typeof chrome !== "undefined" && chrome.runtime?.id)
      void chrome.runtime.sendMessage({ type: "taskStateChanged" }).catch(() => {});
  }
  function showTask(running: boolean) {
    runningLine.hidden = !running;
    switchButton.hidden = !pending || !(running || live.active());
    toggleChoices(false);
    generationOptions.hidden = !page.currentVideoId() || running || (selection?.engine === "chrome" && !selection.enhance);
  }
  const liveStatus = doc.getElementById("ff-live-status")!;
  const fallback = doc.querySelector<HTMLButtonElement>("#ff-caption-fallback")!;
  const live = liveTranslator(
    doc,
    win,
    page.currentVideoId,
    (message) => {
      if (selection?.engine === "chrome" && selection.enhance) {
        liveStatus.hidden = false;
        liveStatus.textContent = message;
      } else ui.setStatus(message);
    },
    (active) => {
      if (selection?.engine === "chrome") updateAction(active);
      else fallback.textContent = active ? "Stop live translation" : "Translate English CC with Chrome";
    },
  );
  fallback.onclick = () => {
    const id = page.currentVideoId();
    if (!id || fallback.hidden || session.active()) return;
    if (live.active()) {
      live.stop();
      ui.setStatus("Live translation stopped.");
    } else {
      void live.start(id, selection?.target ?? "zh-Hans");
    }
    updateSyncLoop();
  };
  function reconcilePlayerUi(): void {
    const isLive = live.active();
    if (!page.currentVideoId()) {
      ui.attachPlayerButton();
      return;
    }
    const video = page.mainVideo();
    if (isLive) live.update(video);
    if (!video) {
      ui.attachPlayerButton();
      return;
    }
    ui.attachPlayerButton(video);
    ui.placeSubtitleOverlay(video);
    ui.sync(video.currentTime * 1000);
  }

  const completion = doc.querySelector<HTMLProgressElement>("#ff-completion")!;
  let openPhrases = false;
  const session = createVideoLearningSession({
    doc,
    win,
    engine: () => selection
      ? [selection.engine, selection.mode, selection.enhance, selection.profile, selection.learningProfile].join("/")
      : undefined,
    generationClient: createRuntimeLearningGenerationClient(runtime, doc),
    onProgress(ready, total) {
      completion.max = Math.max(1, total);
      completion.value = ready;
      completion.hidden = !total;
    },
    onComplete(state, study) {
      if (selection?.engine === "chrome") return;
      openPhrases = state === "complete" && study;
      doc.getElementById("ff-reopen")!.hidden = !openPhrases;
      if (openPhrases || state === "partial") {
        const label = openPhrases ? "Open phrases" : "Finish subtitles";
        doc.querySelector("#ff-generate .ff-command-title")!.textContent = label;
        doc.getElementById("ff-generate")!.setAttribute("aria-label", label);
      }
    },
    onFailure(message) {
      if (selection?.engine !== "chrome" && (message === captionErrors.verification || message === captionErrors.missing)) {
        ui.setError(message === captionErrors.verification
          ? "YouTube requires verification. Turn on English CC, wait for subtitles, then generate again."
          : "No English track received. Turn on English CC, wait for subtitles, then generate again.");
      }
      fallback.hidden = selection?.engine === "chrome" || !("Translator" in win) || !canUsePlayerCaptions(message);
    },
    onProvider(name) {
      provider.textContent = name;
      notifyPopup();
    },
    onRunning(running) {
      provider.textContent = "…";
      showTask(running);
      if (!running) notifyPopup();
      if (running) fallback.hidden = true;
      openPhrases = false;
      completion.hidden = true;
      stopButton.hidden = !running;
      doc.getElementById("ff-reopen")!.hidden = true;
      stopButton.textContent = selection?.engine === "chrome" ? "Stop AI notes" : "Stop generation";
      const generate = doc.querySelector<HTMLButtonElement>("#ff-generate");
      if (generate && selection?.engine !== "chrome") {
        generate.setAttribute("aria-label", "Generate learning subtitles");
        generate.setAttribute("aria-busy", String(running));
        const label = generate.querySelector(".ff-command-title");
        if (label) label.textContent = running ? "Generating…" : "Generate subtitles";
      }
    },
    ui,
    currentVideoId: page.currentVideoId,
    markVideoWatched(videoId, captionLanguage) {
      videoActions.markVideoWatched({ videoId, captionLanguage });
    },
    reconcilePlayerUi() {
      reconcilePlayerUi();
      updateSyncLoop();
    },
  });

  doc.getElementById("ff-reopen")!.onclick = () => {
    const id = page.currentVideoId();
    if (id && !session.active()) {
      (doc.getElementById("ff-display") as HTMLDetailsElement).open = false;
      generate(id);
    }
  };
  stopButton.addEventListener("click", () => {
    session.cancel();
    ui.setStatus("Generation stopped.");
  });
  function switchNow() {
    const id = page.currentVideoId();
    if (!pending || !id) return false;
    session.cancel();
    live.stop();
    liveStatus.hidden = true;
    applyPending();
    generate(id);
    return true;
  }
  switchButton.onclick = switchNow;
  function regenerate(mode: true | "force") {
    toggleChoices(false);
    const id = page.currentVideoId();
    if (!id) return ui.setError("Open a YouTube video first.");
    if (session.active() || (selection?.engine === "chrome" && !selection.enhance)) return;
    generate(id, mode);
  }
  doc.getElementById("ff-regenerate")!.onclick = () => regenerate(true);
  doc.getElementById("ff-force")!.onclick = () => regenerate("force");
  function applyPending() {
    if (!pending || live.active() || session.active()) return;
    const next = pending.newValue;
    pending = undefined;
    apply(next);
  }
  function generate(videoId: string, fresh: boolean | "force" = false) {
    toggleChoices(false);
    if (!fallback.hidden && live.active()) {
      live.stop();
      updateSyncLoop();
    }
    applyPending();
    if (!loaded) {
      ui.setError("Translation settings unavailable. Reload the page.");
      return;
    }
    if (selection?.engine === "chrome" && !(fresh && selection.enhance && live.active())) {
      if (live.active()) {
        live.stop();
        liveStatus.hidden = true;
        if (!session.active()) ui.setStatus("Live translation stopped.");
        updateSyncLoop();
        return;
      }
      if (!session.active()) ui.clearResult("Starting live translation…");
      void live.start(videoId, selection.target);
      updateSyncLoop();
      if (!selection.enhance || session.active()) return;
    }
    session.start(videoId, fresh);
  }
  function apply(raw: unknown) {
    const value =
      raw === undefined && typeof __FF_DEFAULT_TRANSLATION__ !== "undefined"
        ? __FF_DEFAULT_TRANSLATION__
        : (raw as Translation | undefined);
    fallback.hidden = true;
    selection = value;
    showTask(false);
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
      lastMarkedVideoMetadataKey = "";
      if (live.active() || session.active()) {
        pending = JSON.stringify(selection ?? null) === JSON.stringify(changes.translation.newValue ?? null)
          ? undefined : changes.translation;
        showTask(session.active());
        if (!pending) { ui.setStatus("Translation settings updated."); return; }
        ui.setStatus("New settings apply after the current session.");
        return;
      }
      pending = undefined;
      apply(changes.translation.newValue);
      ui.setStatus("Translation settings updated.");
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
      if (openPhrases) {
        doc.querySelector<HTMLButtonElement>('[aria-controls="ff-phrase-list"]')?.click();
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
      if ((message as { type?: unknown }).type === "popupTask") {
        acknowledge({ ok: true, provider: session.active() ? provider.textContent : "", pending: Boolean(pending) });
        return true;
      }
      if ((message as { type?: unknown }).type === "popupSwitch") {
        acknowledge({ ok: switchNow() });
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
      if (session.active() && selection?.engine !== "chrome") {
        acknowledge({ ok: false, message: "Already generating this video." });
        return true;
      }
      generate(videoId);
      acknowledge(selection?.engine === "chrome" ? { ok: true, active: live.active() } : { ok: true });
      return true;
    });
  }

  let syncTimer: number | undefined;
  function updateSyncLoop() {
    const visible = !doc.hidden;
    const timed =
      live.active() ||
      (doc.getElementById("ff-panel")?.dataset.hasResult === "true" && page.mainVideo()?.paused === false);
    const run = visible && (timed || !bootstrapWindow.MutationObserver);
    if (!run && syncTimer !== undefined) {
      win.clearInterval(syncTimer);
      syncTimer = undefined;
    } else if (run && syncTimer === undefined) {
      syncTimer = win.setInterval(() => {
        reconcilePlayerUi();
        if (!live.active() && doc.getElementById("ff-panel")?.dataset.hasResult !== "true") updateSyncLoop();
      }, SYNC_INTERVAL_MS);
    }
  }
  function startSyncLoop(): void {
    const refresh = () => {
      if (!doc.hidden) reconcilePlayerUi();
      updateSyncLoop();
    };
    for (const event of [
      "play",
      "pause",
      "seeked",
      "timeupdate",
      "loadedmetadata",
      "ended",
      "visibilitychange",
      "fullscreenchange",
    ])
      doc.addEventListener(event, refresh, true);
    updateSyncLoop();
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
      if (
        doc.hidden ||
        !records.some((record) => {
          const target = record.target;
          if (!(target instanceof Element)) return false;
          if (target.closest("#movie_player,.html5-video-player")) return true;
          return [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)].some(
            (node) =>
              node instanceof Element &&
              (node.matches("video,#movie_player,.html5-video-player") || node.querySelector("video")),
          );
        })
      )
        return;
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
    let previous = page.currentVideoId();
    win.setInterval(() => {
      const id = page.currentVideoId();
      if (id !== previous) {
        previous = id;
        toggleChoices(false);
        fallback.hidden = true;
        updateAction(false);
        live.stop();
        liveStatus.hidden = true;
        session.handleNavigation(id);
        showTask(session.active());
        reconcilePlayerUi();
      }
      applyPending();
      if (!doc.hidden && doc.getElementById("ff-panel")?.dataset.hasResult === "true" && syncTimer === undefined)
        reconcilePlayerUi();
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
