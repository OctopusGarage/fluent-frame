import { archive, archived } from "./localLibrary.js";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeJsonFileAtomically } from "./jsonFile.js";

function captionPath(cacheDir: string, videoId: string, captionLanguage: string): string {
  return join(cacheDir, videoId, captionLanguage, "captions.json");
}

export async function readCachedCaptions(
  cacheDir: string,
  videoId: string,
  captionLanguage: string,
): Promise<string | undefined> {
  try {
    const path = captionPath(cacheDir, videoId, captionLanguage);
    const parsed = JSON.parse(await readFile(path, "utf8").catch(error => {
      if (error.code === "ENOENT") return archived(path) ?? "null";
      throw error;
    })) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return undefined;
    }
    const value = parsed as { captionText?: unknown };
    return typeof value.captionText === "string" && value.captionText.trim() ? value.captionText : undefined;
  } catch {
    return undefined;
  }
}

export async function writeCachedCaptions(
  cacheDir: string,
  videoId: string,
  captionLanguage: string,
  captionText: string,
): Promise<void> {
  const data = {
    videoId,
    captionLanguage,
    cachedAt: new Date().toISOString(),
    captionText,
  };
  const path = captionPath(cacheDir, videoId, captionLanguage);
  archive(path, data);
  await writeJsonFileAtomically(path, data);
}
