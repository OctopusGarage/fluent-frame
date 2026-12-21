import { parsePersonalNotes, parseUsageNotes } from "./personalNotes.js";
import { isProtocolObject, parseCaptionLanguage, parseYoutubeVideoId } from "./protocolScalars.js";
import { parseQueueJobId, type QueueJob, type QueueState } from "./queue.js";
export { parseHostResponse } from "./hostResponse.js";
export { parsePersonalNotes, parseUsageNotes } from "./personalNotes.js";
export { parseCaptionLanguage, parseYoutubeVideoId } from "./protocolScalars.js";
export { parseQueueJob, parseQueueJobId, parseQueueState } from "./queue.js";
export type { QueueJob, QueueJobStatus, QueueState } from "./queue.js";

export const NATIVE_HOST_NAME = "com.octopusgarage.fluent_frame";
export const WORKFLOW_VERSION = "2026-07-20-learning-cues-1";

export type Difficulty = "basic" | "useful" | "advanced";

export type UsageNote = {
  term: string;
  question: string;
  explanation: string;
};

export type SubtitleCue = {
  id: number;
  startMs: number;
  endMs: number;
  english: string;
  chinese: string;
  phraseIds: string[];
};

export type PhraseExplanation = {
  id: string;
  cueId: number;
  phrase: string;
  meaningZh: string;
  explanationEn: string;
  pronunciation?: import("./pronunciation.js").Pronunciation;
  noteZh?: string;
  usageNotes?: UsageNote[];
  difficulty: Difficulty;
};

export type LearningSubtitleResult = {
  sportsSource?: "sportscore";
  sourceDigest?: string;
  videoId: string;
  sourceLanguage: string;
  workflowVersion: string;
  generatedAt: string;
  subtitles: SubtitleCue[];
  phrases: PhraseExplanation[];
};

export type AgentOutput = {
  translationOnly?: true;
  subtitles: SubtitleCue[];
  phrases: PhraseExplanation[];
};

export type PersonalNote = {
  id: string;
  videoId: string;
  cueId: number;
  startMs: number;
  sentenceEnglish: string;
  sentenceChinese: string;
  phrase: string;
  meaningZh: string;
  explanationEn: string;
  pronunciation?: import("./pronunciation.js").Pronunciation;
  usageNotes?: UsageNote[];
  savedAt: string;
};

export type CachedVideoSummary = {
  videoId: string;
  title?: string;
  captionLanguage: string;
  workflowVersion: string;
  generatedAt: string;
  lastWatchedAt?: string;
  sortAt: string;
  subtitleCount: number;
  phraseCount: number;
};

export type AgentName = "codex" | "claude";

export type HostHealth = {
  modelProfiles?: string[];
  version: string;
  workflowVersion: string;
  agent: AgentName;
  cacheDir: string;
  notesFile: string;
  remoteCache: {
    enabled: boolean;
    provider?: "github";
    owner?: string;
    repo?: string;
    branch?: string;
    basePath?: string;
    writeEnabled?: boolean;
    tokenConfigured?: boolean;
  };
  ytDlpPath: string;
  codexPath?: string;
  claudePath?: string;
  checks: {
    ytDlp: boolean;
    codex: boolean;
    claude: boolean;
  };
};

export type HostProgress = {
  provider?: string;
  study?: boolean;
  stage: "cache" | "download" | "agent" | "codex" | "done";
  message: string;
  completedBatches?: number;
  totalBatches?: number;
  activeBatch?: number;
  cache?: {
    localResult: boolean;
    remoteResult: boolean;
    partialResult: boolean;
    cachedBatches: number;
    totalBatches?: number;
  };
};

export type HostRequest =
  | { id: string; type: "getStatus" }
  | { id: string; type: "healthCheck" }
  | { id: string; type: "listPlaylist"; playlistId: string }
  | { id: string; type: "listCachedVideos" }
  | { id: string; type: "getCachedVideo"; videoId: string; captionLanguage: string }
  | { id: string; type: "markCachedVideoWatched"; videoId: string; captionLanguage: string; title?: string }
  | { id: string; type: "processVideo"; videoId: string; captionLanguage: string; stream?: boolean; sportsLookup?: boolean; regenerate?: boolean; refreshSource?: boolean; title?: string; pageNames?: string[] }
  | { id: string; type: "clearVideoCache"; videoId: string; captionLanguage: string }
  | { id: string; type: "enqueueVideo"; videoId: string; captionLanguage: string; url?: string; title?: string }
  | { id: string; type: "getQueue" }
  | { id: string; type: "cancelQueueJob"; jobId: string; claimId: string }
  | { id: string; type: "removeQueueJob"; jobId: string }
  | { id: string; type: "retryQueueJob"; jobId: string }
  | { id: string; type: "getPersonalNotes" }
  | { id: string; type: "savePersonalNotes"; notes: PersonalNote[] };

export type HostResponse =
  | { id: string; ok: true; type: "status"; installed: true; workflowVersion: string }
  | { id: string; ok: true; type: "health"; health: HostHealth }
  | { id: string; ok: true; type: "progress"; progress: HostProgress }
  | { id: string; ok: true; type: "partialResult"; delta?: true; result: LearningSubtitleResult; completedBatches: number; totalBatches: number }
  | {
      id: string;
      ok: true;
      type: "result";
      result: LearningSubtitleResult;
      mode?: "cache" | "remoteCache" | "generated" | "partialFallback" | "sourceFallback";
      cacheHit?: boolean;
      fallbackReason?: string;
    }
  | { id: string; ok: true; type: "personalNotes"; notes: PersonalNote[] }
  | { id: string; ok: true; type: "personalNotesSaved" }
  | { id: string; ok: true; type: "playlist"; videos: {videoId:string; title:string}[]; truncated:boolean }
  | { id: string; ok: true; type: "cachedVideos"; videos: CachedVideoSummary[] }
  | { id: string; ok: true; type: "cachedVideoWatched" }
  | { id: string; ok: true; type: "queue"; queue: QueueState }
  | { id: string; ok: true; type: "queueJob"; job: QueueJob; message: string }
  | { id: string; ok: true; type: "cacheMiss" }
  | { id: string; ok: true; type: "cacheCleared" }
  | { id: string; ok: false; type: "error"; code: string; message: string };

function parseOptionalText(value: unknown, fieldName: string): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string") {
    throw new Error(`Invalid ${fieldName}`);
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 500) {
    throw new Error(`Invalid ${fieldName}`);
  }
  return trimmed;
}

export function parseRequestId(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(value)) {
    throw new Error("Invalid request ID");
  }
  return value;
}

export function parseHostRequest(value: unknown): HostRequest {
  if (!isProtocolObject(value)) {
    throw new Error("Host request must be an object");
  }
  const raw = value;
  const id = parseRequestId(raw.id);
  if (raw.type === "getStatus") {
    return { id, type: "getStatus" };
  }
  if (raw.type === "healthCheck") {
    return { id, type: "healthCheck" };
  }
  if (raw.type === "getPersonalNotes") {
    return { id, type: "getPersonalNotes" };
  }
  if (raw.type === "getQueue") {
    return { id, type: "getQueue" };
  }
  if (raw.type === "listPlaylist") {
    if (typeof raw.playlistId !== "string" || !/^[a-zA-Z0-9_-]{10,100}$/.test(raw.playlistId))
      throw Error("Invalid YouTube playlist");
    return { id, type:"listPlaylist", playlistId:raw.playlistId };
  }
  if (raw.type === "listCachedVideos") {
    return { id, type: "listCachedVideos" };
  }
  if (raw.type === "savePersonalNotes") {
    return { id, type: "savePersonalNotes", notes: parsePersonalNotes(raw.notes) };
  }
  if (raw.type === "enqueueVideo") {
    const url = parseOptionalText(raw.url, "queue URL");
    const title = parseOptionalText(raw.title, "queue title");
    return {
      id,
      type: "enqueueVideo",
      videoId: parseYoutubeVideoId(raw.videoId),
      captionLanguage: parseCaptionLanguage(raw.captionLanguage),
      ...(url ? { url } : {}),
      ...(title ? { title } : {}),
    };
  }
  if (raw.type === "cancelQueueJob") {
    if (typeof raw.claimId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(raw.claimId)) throw Error("Invalid queue claim");
    return {id, type:"cancelQueueJob",jobId:parseQueueJobId(raw.jobId),claimId:raw.claimId};
  }
  if (raw.type === "removeQueueJob") {
    return { id, type: "removeQueueJob", jobId: parseQueueJobId(raw.jobId) };
  }
  if (raw.type === "retryQueueJob") {
    return { id, type: "retryQueueJob", jobId: parseQueueJobId(raw.jobId) };
  }
  if (raw.type === "getCachedVideo") {
    return {
      id,
      type: "getCachedVideo",
      videoId: parseYoutubeVideoId(raw.videoId),
      captionLanguage: parseCaptionLanguage(raw.captionLanguage),
    };
  }
  if (raw.type === "markCachedVideoWatched") {
    const title = parseOptionalText(raw.title, "video title");
    return {
      id,
      type: "markCachedVideoWatched",
      videoId: parseYoutubeVideoId(raw.videoId),
      captionLanguage: parseCaptionLanguage(raw.captionLanguage),
      ...(title ? { title } : {}),
    };
  }
  if (raw.type === "processVideo") {
    return {
      id,
      type: "processVideo",
      videoId: parseYoutubeVideoId(raw.videoId),
      captionLanguage: parseCaptionLanguage(raw.captionLanguage),
      ...(typeof raw.title === "string" && raw.title.length <= 300 && raw.title.trim() ? { title: raw.title.trim() } : {}),
      ...(Array.isArray(raw.pageNames) ? { pageNames: raw.pageNames.slice(0, 48).filter((n): n is string =>
        typeof n === "string" && n.length <= 60 && /^[\p{L}][\p{L}\p{M} .’'-]+$/u.test(n)) } : {}),
      ...(raw.sportsLookup === true ? { sportsLookup: true } : {}),
      ...(raw.regenerate === true ? { regenerate: true, ...(raw.refreshSource === true ? { refreshSource: true } : {}) } : {}),
      ...(raw.stream === true ? { stream: true } : {}),
    };
  }
  if (raw.type === "clearVideoCache") {
    return {
      id,
      type: "clearVideoCache",
      videoId: parseYoutubeVideoId(raw.videoId),
      captionLanguage: parseCaptionLanguage(raw.captionLanguage),
    };
  }
  throw new Error("Unsupported host request type");
}
