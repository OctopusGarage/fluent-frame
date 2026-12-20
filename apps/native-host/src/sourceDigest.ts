import { createHash } from "node:crypto";
import type { LearningSubtitleResult } from "@fluent-frame/shared";
import type { HostConfig } from "./config.js";
import { readCachedCaptions } from "./captionCache.js";

export function sourceDigest(source: string) {
  return createHash("sha256").update(source).digest("hex");
}

export async function matchesSource(config: HostConfig, result: LearningSubtitleResult) {
  if (!config.translation) return true;
  const source = await readCachedCaptions(config.translation.captions, result.videoId, result.sourceLanguage);
  return !source || result.sourceDigest === sourceDigest(source);
}
