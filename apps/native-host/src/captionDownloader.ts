import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parseSrt, parseVtt } from "@fluent-frame/shared";
import { formatCue } from "./agentBatcher.js";

const englishTracks = ["en-US", "en-GB", "en", "en-orig"];
const CAPTION_DOWNLOAD_TIMEOUT_MS = 120_000;

type CaptionDownloadOptions = {
  timeoutMs?: number;
};

function captionDownloadErrorMessage(stderr: string, command: string, code: number | null): string {
  if (/HTTP Error 429|Too Many Requests/i.test(stderr)) {
    return "YouTube is rate-limiting subtitle downloads. Try again later.";
  }
  if (/LOGIN_REQUIRED|sign in to confirm/i.test(stderr)) {
    return "YouTube requires sign-in. Try the captions in the YouTube player.";
  }
  if (/page needs to be reloaded/i.test(stderr)) {
    return "YouTube rejected the request. Check for a yt-dlp update and retry.";
  }
  return stderr.trim() || `${command} exited with ${code}`;
}

function run(command: string, args: string[], cwd: string, options: CaptionDownloadOptions = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timeoutMs = options.timeoutMs ?? CAPTION_DOWNLOAD_TIMEOUT_MS;
    const child = spawn(command, args, { cwd, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    const timeout = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      child.kill("SIGTERM");
      reject(new Error("Timed out while downloading captions"));
    }, timeoutMs);
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      reject(error.code === "ENOENT" ? new Error(`yt-dlp not found at ${command}`) : error);
    });
    child.on("close", (code) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(captionDownloadErrorMessage(stderr, command, code)));
      }
    });
  });
}

async function readCaptionTrack(dir: string, language: string): Promise<string> {
  const files = await readdir(dir);
  const tracks = language === "en" ? englishTracks : [language];
  for (const tag of tracks) {
    for (const format of ["srt", "vtt"]) {
      const matches = files.filter(file => file.endsWith(`.${tag}.${format}`));
      if (matches.length > 1) throw new Error(`Multiple caption files for ${tag}`);
      const file = matches[0];
      if (!file) continue;
      const content = await readFile(join(dir, file), "utf8");
      if (format === "srt" && parseSrt(content).length) return content;
      if (format === "vtt") {
        const cues = parseVtt(content);
        if (cues.length) return cues.map(formatCue).join("\n\n");
      }
    }
  }
  throw new Error("No matching SRT or VTT captions found");
}

export async function downloadCaptions(
  videoId: string,
  captionLanguage: string,
  ytDlpPath: string,
  options: CaptionDownloadOptions = {},
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "ff-captions-"));
  try {
    await run(
      ytDlpPath,
      [
        "--write-auto-sub",
        "--write-sub",
        "--sub-lang",
        captionLanguage === "en" ? englishTracks.join(",") : captionLanguage,
        "--sub-format",
        "srt/vtt",
        "--skip-download",
        // Subtitle tracks can be available even when no video format is playable.
        "--ignore-no-formats-error",
        "--no-playlist",
        "--output",
        "%(id)s.%(ext)s",
        `https://www.youtube.com/watch?v=${videoId}`,
      ],
      dir,
      options,
    );
    return await readCaptionTrack(dir, captionLanguage);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
