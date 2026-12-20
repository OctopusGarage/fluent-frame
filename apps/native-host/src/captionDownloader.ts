import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parseSrt, parseVtt } from "@fluent-frame/shared";
import { captionErrors } from "@fluent-frame/shared/dist/captionErrors.js";
import { formatCue } from "./agentBatcher.js";

const englishTracks = ["en-US", "en-GB", "en", "en-orig"];
const CAPTION_DOWNLOAD_TIMEOUT_MS = 120_000;

type CaptionDownloadOptions = {
  timeoutMs?: number;
};

function downloadWarning(stderr: string): string | undefined {
  if (/HTTP Error 429|Too Many Requests/i.test(stderr)) return captionErrors.limited;
  if (/LOGIN_REQUIRED|sign in to confirm|sign in to verify/i.test(stderr)) return captionErrors.verification;
  if (/page needs to be reloaded/i.test(stderr)) return captionErrors.rejected;
}

// With --ignore-no-formats-error, login challenges can arrive as warnings
// with a successful exit code. A complete track takes precedence over them.
function run(command: string, args: string[], cwd: string, options: CaptionDownloadOptions): Promise<string | undefined> {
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
      reject(new Error(captionErrors.timedOut));
    }, timeoutMs);
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + String(chunk)).slice(-32768);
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
      resolve(downloadWarning(stderr) ?? (code === 0 ? undefined : captionErrors.failed));
    });
  });
}

async function readCaptionTrack(dir: string, language: string, warning?: string): Promise<string> {
  const files = await readdir(dir);
  const regional = files.flatMap((file) => {
    const tag = /\.(en-[A-Z]{2})\.(?:srt|vtt)$/.exec(file)?.[1];
    return tag ? [tag] : [];
  });
  const tracks = language === "en" ? new Set([...englishTracks, ...regional]) : [language];
  let found = false;
  for (const tag of tracks) {
    for (const format of ["srt", "vtt"]) {
      const matches = files.filter(file => file.endsWith(`.${tag}.${format}`));
      if (matches.length > 1) throw new Error(`Multiple caption files for ${tag}`);
      const file = matches[0];
      if (!file) continue;
      found = true;
      const content = await readFile(join(dir, file), "utf8");
      if (format === "srt" && parseSrt(content).length) return content;
      if (format === "vtt") {
        const cues = parseVtt(content);
        if (cues.length) return cues.map(formatCue).join("\n\n");
      }
    }
  }
  if (warning) throw new Error(warning);
  if (found) throw new Error(captionErrors.unreadable);
  throw new Error(language === "en" ? captionErrors.missing : "No matching subtitles were downloaded.");
}

export async function downloadCaptions(
  videoId: string,
  captionLanguage: string,
  ytDlpPath: string,
  options: CaptionDownloadOptions = {},
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "ff-captions-"));
  try {
    const warning = await run(
      ytDlpPath,
      [
        "--write-auto-sub",
        "--write-sub",
        "--sub-lang",
        captionLanguage === "en" ? [...englishTracks, "en-[A-Z]{2}"].join(",") : captionLanguage,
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
    return await readCaptionTrack(dir, captionLanguage, warning);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
