import type { CachedVideoSummary, HostResponse } from "@fluent-frame/shared";
import { formatPopupRelativeTime } from "./popupRelativeTime.js";

export type PopupLibraryRuntime = {
  sendMessage(message: unknown): Promise<unknown>;
};

export type PopupLibraryDeps = {
  doc: Document;
  runtime: PopupLibraryRuntime;
  openTab(url: string): Promise<void>;
  setStatus(message: string): void;
};

function videoUrl(video: CachedVideoSummary): string {
  return `https://www.youtube.com/watch?v=${video.videoId}`;
}

function sortAtMs(video: CachedVideoSummary): number {
  const parsed = Date.parse(video.sortAt);
  return Number.isFinite(parsed) ? parsed : 0;
}

function latestVideosFirst(videos: CachedVideoSummary[]): CachedVideoSummary[] {
  return [...videos].sort((left, right) => sortAtMs(right) - sortAtMs(left));
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function videoDetail(video: CachedVideoSummary): string {
  const watchedText = video.lastWatchedAt
    ? `watched ${formatPopupRelativeTime(video.lastWatchedAt)}`
    : `generated ${formatPopupRelativeTime(video.generatedAt)}`;
  return `${watchedText} · ${plural(video.subtitleCount, "subtitle")} · ${plural(video.phraseCount, "phrase")}`;
}

function videoTitle(video: CachedVideoSummary): string {
  return video.title?.trim() || video.videoId;
}

export function createPopupLibrary(deps: PopupLibraryDeps) {
  let revision = 0;
  async function refresh(options: { preserveStatusOnFailure?: boolean } = {}): Promise<void> {
    const id = ++revision;
    try {
      const response = (await deps.runtime.sendMessage({ type: "listCachedVideos" })) as HostResponse;
      if (id !== revision) return;
      if (response?.ok && response.type === "cachedVideos") {
        render(response.videos);
        return;
      }
      if (id === revision && !options.preserveStatusOnFailure) {
        deps.setStatus(response && !response.ok ? response.message : "Subtitle library refresh failed.");
      }
    } catch (error) {
      if (id === revision && !options.preserveStatusOnFailure) {
        deps.setStatus(error instanceof Error ? error.message : "Subtitle library refresh failed.");
      }
    }
  }

  const search = deps.doc.querySelector<HTMLInputElement>("#library-search");
  const more = deps.doc.getElementById("library-more");
  const pageSize = 24;
  let limit = pageSize;
  let sorted: CachedVideoSummary[] = [];
  search?.addEventListener("input", () => {
    limit = pageSize;
    const list = deps.doc.getElementById("subtitle-library-list");
    if (list) list.scrollTop = 0;
    showMatches();
  });
  more?.addEventListener("click", () => {
    limit += pageSize;
    showMatches();
  });
  function render(videos: CachedVideoSummary[]): void {
    sorted = latestVideosFirst(videos);
    showMatches();
  }

  function showMatches() {
    const query = search?.value.trim().toLowerCase();
    const videos = query
      ? sorted.filter((video) => [video.title, video.videoId].some((text) => text?.toLowerCase().includes(query)))
      : sorted;
    if (more) more.hidden = videos.length <= limit;
    const summary = deps.doc.getElementById("subtitle-library-summary");
    const list = deps.doc.getElementById("subtitle-library-list");
    if (!summary || !list) {
      return;
    }
    summary.textContent =
      videos.length === 0
        ? query
          ? "No matching videos. Try a shorter search."
          : "No subtitle results yet"
        : `${videos.length} ${videos.length === 1 ? "video" : "videos"} with subtitles`;
    list.replaceChildren(
      ...videos.slice(0, more ? limit : videos.length).map((video) => {
        const item = deps.doc.createElement("article");
        const text = deps.doc.createElement("div");
        const title = deps.doc.createElement("div");
        const detail = deps.doc.createElement("div");
        const open = deps.doc.createElement("button");
        item.className = "subtitle-library-item";
        text.className = "subtitle-library-text";
        title.className = "subtitle-library-title";
        title.textContent = videoTitle(video);
        title.title = title.textContent;
        detail.className = "subtitle-library-detail";
        detail.textContent = videoDetail(video);
        open.type = "button";
        open.textContent = "Open";
        open.addEventListener("click", () => {
          void deps.openTab(videoUrl(video));
        });
        text.append(title, detail);
        item.append(text, open);
        return item;
      }),
    );
  }

  return {
    refresh,
    render,
  };
}
