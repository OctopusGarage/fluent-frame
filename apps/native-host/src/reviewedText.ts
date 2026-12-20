import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { HostResponse } from "@fluent-frame/shared";
import type { HostConfig } from "./config.js";

type Edit = {
  startMs: number;
  endMs: number;
  english: string;
  field: "english" | "chinese" | "meaningZh" | "explanationEn";
  phrase?: string;
  before: string;
  after: string;
};

function validText(value: unknown): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= 2000 && !/[\r\n\0]/.test(value);
}

function validEdit(edit: Edit) {
  return edit && Number.isSafeInteger(edit.startMs) && edit.startMs >= 0 &&
    Number.isSafeInteger(edit.endMs) && edit.endMs > edit.startMs &&
    validText(edit.english) && validText(edit.before) && validText(edit.after) &&
    ((["english", "chinese"].includes(edit.field) && edit.phrase === undefined) ||
      (["meaningZh", "explanationEn"].includes(edit.field) && validText(edit.phrase)));
}

const unchanged = (response: HostResponse) => response;

// Read once per request. Only decorate outgoing data, never checkpoints,
// model inputs, shared caches or the user's source captions.
export async function loadReviewedText(config: HostConfig, videoId: string) {
  const settings = config.translation?.settings;
  if (!/^[\w-]{11}$/.test(videoId) || (settings && settings.mode !== "learn" && !settings.enhance))
    return unchanged;
  const path = join(config.dataDir, "reviews", videoId + ".json");
  const edits = new Map<number, Edit[]>();
  try {
    const info = await stat(path);
    if (!info.isFile() || info.size > 256 * 1024) return unchanged;
    const data = JSON.parse(await readFile(path, "utf8"));
    if (data.version !== 1 || data.videoId !== videoId || !Array.isArray(data.edits) ||
        data.edits.length > 500 || !data.edits.every(validEdit)) return unchanged;
    for (const edit of data.edits as Edit[]) {
      const group = edits.get(edit.startMs) ?? [];
      if (group.some(e => e.field === edit.field && e.phrase === edit.phrase &&
          e.english === edit.english && e.endMs === edit.endMs && e.before === edit.before)) return unchanged;
      group.push(edit);
      edits.set(edit.startMs, group);
    }
  } catch {
    return unchanged;
  }
  if (!edits.size) return unchanged;
  return (response: HostResponse): HostResponse => {
    if (!response.ok || (response.type !== "result" && response.type !== "partialResult")) return response;
    const { result } = response;
    if (result.videoId !== videoId || result.sourceLanguage !== "en") return response;
    const cards = new Map<number, Edit[]>();
    const subtitles = result.subtitles.map(cue => {
      let updated = cue;
      for (const edit of edits.get(cue.startMs) ?? []) {
        if (cue.endMs !== edit.endMs || cue.english !== edit.english) continue;
        if (edit.field === "english" || edit.field === "chinese") {
          if (cue[edit.field] === edit.before) updated = { ...updated, [edit.field]: edit.after };
        } else {
          const group = cards.get(cue.id) ?? [];
          group.push(edit);
          cards.set(cue.id, group);
        }
      }
      return updated;
    });
    const phrases = result.phrases.map(card => {
      let updated = card;
      for (const { field, phrase, before, after } of cards.get(card.cueId) ?? []) {
        if ((field === "meaningZh" || field === "explanationEn") && phrase === card.phrase && card[field] === before)
          updated = { ...updated, [field]: after };
      }
      return updated;
    });
    return { ...response, result: { ...result, subtitles, phrases } };
  };
}
