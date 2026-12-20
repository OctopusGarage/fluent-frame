import type { HostResponse, QueueJob, QueueState } from "@fluent-frame/shared";
import { formatPopupRelativeTime } from "./popupRelativeTime.js";
import { extractYoutubeVideoIdFromUrl } from "./youtubeUrl.js";

export type PopupQueueRuntime = {
  sendMessage(message: unknown): Promise<unknown>;
};

export type PopupQueueDeps = {
  doc: Document;
  runtime: PopupQueueRuntime;
  openTab(url: string): Promise<void>;
  setStatus(message: string): void;
};

function queueCounts(queue: QueueState): { queued: number; running: number; done: number; failed: number } {
  return {
    queued: queue.jobs.filter((job) => job.status === "queued").length,
    running: queue.jobs.filter((job) => job.status === "running").length,
    done: queue.jobs.filter((job) => job.status === "done" || job.status === "skipped").length,
    failed: queue.jobs.filter((job) => job.status === "failed").length,
  };
}

function jobLabel(job: QueueJob): string {
  return job.title || job.videoId;
}

function jobDetail(job: QueueJob): string {
  if (job.status === "failed" && job.error) {
    return job.error;
  }
  if (job.status === "running") {
    const completed = job.completedBatches ?? 0;
    if (job.totalBatches && job.totalBatches > 0) {
      return `Generating ${completed}/${job.totalBatches} - updated ${formatPopupRelativeTime(job.updatedAt, { maxUnit: "minutes" })}`;
    }
    return `Preparing captions - updated ${formatPopupRelativeTime(job.updatedAt, { maxUnit: "minutes" })}`;
  }
  return job.url || `https://www.youtube.com/watch?v=${job.videoId}`;
}

function canOpenJob(job: QueueJob): boolean {
  return job.status === "done" || job.status === "skipped";
}

function runningJobText(job: QueueJob): string {
  const label = jobLabel(job);
  const completed = job.completedBatches ?? 0;
  if (job.totalBatches && job.totalBatches > 0) {
    return `Generating: ${label} - ${completed}/${job.totalBatches} - ${formatPopupRelativeTime(job.updatedAt, { maxUnit: "minutes" })}`;
  }
  return `Generating: ${label} - preparing captions - ${formatPopupRelativeTime(job.updatedAt, { maxUnit: "minutes" })}`;
}

function timestampMs(job: QueueJob): number {
  const createdMs = Date.parse(job.createdAt);
  if (Number.isFinite(createdMs)) {
    return createdMs;
  }
  const updatedMs = Date.parse(job.updatedAt);
  return Number.isFinite(updatedMs) ? updatedMs : 0;
}

function latestJobsFirst(jobs: QueueJob[]): QueueJob[] {
  return [...jobs].sort((left, right) => timestampMs(right) - timestampMs(left));
}

export function createPopupQueue(deps: PopupQueueDeps) {
  let refreshId = 0;
  async function refresh(options: { preserveStatusOnFailure?: boolean } = {}): Promise<void> {
    const id = ++refreshId;
    try {
      const response = (await deps.runtime.sendMessage({ type: "getQueue" })) as HostResponse;
      if (id !== refreshId) return;
      if (response?.ok && response.type === "queue") {
        if (current && JSON.stringify(current) === JSON.stringify(response.queue)) return;
        render(response.queue);
        return;
      }
      if (id === refreshId && !options.preserveStatusOnFailure) {
        deps.setStatus(response && !response.ok ? response.message : "Queue refresh failed.");
      }
    } catch (error) {
      if (id === refreshId && !options.preserveStatusOnFailure) {
        deps.setStatus(error instanceof Error ? error.message : "Queue refresh failed.");
      }
    }
  }

  async function sendAction(message: unknown): Promise<void> {
    refreshId++;
    let response: HostResponse;
    try {
      response = (await deps.runtime.sendMessage(message)) as HostResponse;
    } catch (error) {
      deps.setStatus(error instanceof Error ? error.message : "Queue request failed.");
      return;
    }
    if (!response?.ok) {
      deps.setStatus(response?.message ?? "Queue request failed.");
      return;
    }
    let preserveStatusOnRefreshFailure = false;
    if (response.type === "queueJob") {
      deps.setStatus(response.message);
      preserveStatusOnRefreshFailure = true;
    }
    await refresh({ preserveStatusOnFailure: preserveStatusOnRefreshFailure });
  }

  const filter = deps.doc.querySelector<HTMLSelectElement>("#queue-filter");
  const more = deps.doc.getElementById("queue-more");
  let current: QueueState | undefined;
  let limit = 8;
  filter?.addEventListener("change", () => {
    limit = 8;
    const list = deps.doc.getElementById("queue-list");
    if (list) list.scrollTop = 0;
    if (current) render(current);
  });
  more?.addEventListener("click", () => {
    limit += 8;
    if (current) render(current);
  });
  function render(queue: QueueState): void {
    current = queue;
    const jobs = latestJobsFirst(queue.jobs).filter((job) => {
      switch (filter?.value) {
        case "active":
          return job.status === "running" || job.status === "queued";
        case "failed":
          return job.status === "failed";
        case "ready":
          return canOpenJob(job);
        default:
          return true;
      }
    });
    if (more) more.hidden = jobs.length <= limit;
    const summary = deps.doc.getElementById("queue-summary");
    const running = deps.doc.getElementById("queue-running");
    const list = deps.doc.getElementById("queue-list");
    if (!summary || !running || !list) {
      return;
    }
    const counts = queueCounts(queue);
    summary.textContent = `Queued ${counts.queued} · Running ${counts.running} · Ready ${counts.done} · Failed ${counts.failed}`;
    const runningJob = queue.jobs.find((job) => job.status === "running");
    running.textContent = runningJob ? runningJobText(runningJob) : "No active generation";
    if (filter) {
      if (!jobs.length)
        running.textContent = queue.jobs.length ? "No jobs match this filter." : "Add a video to get started.";
      else if (!runningJob || !jobs.includes(runningJob)) running.textContent = "";
    }
    const focused = deps.doc.activeElement;
    const previous = focused?.closest<HTMLElement>("[data-job]");
    const actionIndex = previous
      ? Array.from(previous.querySelectorAll("button")).indexOf(focused as HTMLButtonElement)
      : -1;
    const offset = list.scrollTop;
    list.replaceChildren(
      ...jobs.slice(0, limit).map((job) => {
        const item = deps.doc.createElement("article");
        const text = deps.doc.createElement("div");
        const title = deps.doc.createElement("div");
        const detail = deps.doc.createElement("div");
        const actions = deps.doc.createElement("div");
        item.className = "queue-job";
        item.dataset.job = job.id;
        item.dataset.status = job.status;
        text.className = "queue-job-text";
        title.className = "queue-job-title";
        title.textContent = jobLabel(job);
        title.title = title.textContent;
        detail.className = "queue-job-detail";
        if (canOpenJob(job)) {
          detail.textContent = `Ready · ${formatPopupRelativeTime(job.updatedAt)}`;
          detail.title = jobDetail(job);
        } else if (job.status === "queued") {
          detail.textContent = `Queued · ${formatPopupRelativeTime(job.createdAt)}`;
        } else {
          detail.textContent =
            job.error === "Stopped by you"
              ? job.error
              : job.status === "failed"
                ? "Failed · " + (job.error || "Try again")
                : jobDetail(job);
        }
        text.append(title, detail);
        actions.className = "queue-job-actions";
        if (job.status === "failed") {
          const retry = deps.doc.createElement("button");
          retry.type = "button";
          retry.textContent = "Retry";
          retry.addEventListener("click", () => {
            void sendAction({ type: "retryQueueJob", jobId: job.id });
          });
          actions.append(retry);
        }
        if (canOpenJob(job)) {
          const open = deps.doc.createElement("button");
          open.type = "button";
          open.textContent = "Open";
          open.title = jobDetail(job);
          open.addEventListener("click", () => {
            void deps.openTab(jobDetail(job));
          });
          actions.append(open);
        }
        if (job.status === "running" && job.claimId) {
          const stop = deps.doc.createElement("button");
          stop.textContent = job.cancelRequested ? "Stopping…" : "Stop";
          stop.disabled = Boolean(job.cancelRequested);
          stop.title = "Stop after this batch";
          stop.onclick = () => void sendAction({ type: "cancelQueueJob", jobId: job.id, claimId: job.claimId });
          actions.append(stop);
        }
        if (job.status !== "running") {
          const remove = deps.doc.createElement("button");
          remove.type = "button";
          remove.textContent = "Remove";
          remove.addEventListener("click", () => {
            void sendAction({ type: "removeQueueJob", jobId: job.id });
          });
          actions.append(remove);
        }
        item.append(text, actions);
        return item;
      }),
    );
    if (previous && focused) {
      const row = Array.from(list.children).find((el) => (el as HTMLElement).dataset.job === previous.dataset.job);
      const actions = Array.from(row?.querySelectorAll("button") ?? []);
      const next = actions[actionIndex] ?? actions[0] ?? filter;
      next?.focus({ preventScroll: true });
      list.scrollTop = offset;
    }
  }

  function bindUrlForm(): void {
    const form = deps.doc.getElementById("enqueue-url-form");
    const input = deps.doc.getElementById("enqueue-url");
    if (!(form instanceof HTMLFormElement) || !(input instanceof HTMLInputElement)) {
      return;
    }
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const value = input.value;
      const videoId = extractYoutubeVideoIdFromUrl(value);
      if (!videoId) {
        deps.setStatus("Paste a valid YouTube video URL.");
        return;
      }
      void sendAction({ type: "enqueueVideo", videoId, url: "https://www.youtube.com/watch?v=" + videoId });
      input.value = "";
    });
  }

  return {
    bindUrlForm,
    refresh,
    sendAction,
    render,
  };
}
