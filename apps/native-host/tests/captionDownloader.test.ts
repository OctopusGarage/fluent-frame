import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { downloadCaptions } from "../src/captionDownloader.js";

let dir = "";

async function writeExecutable(name: string, content: string): Promise<string> {
  const path = join(dir, name);
  await writeFile(path, content, "utf8");
  await chmod(path, 0o755);
  return path;
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "ff-download-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("downloadCaptions", () => {
  it("accepts regional subtitles even when no video format is available", async () => {
    const ytDlpPath = await writeExecutable(
      "fake-yt-dlp.mjs",
      `#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { join } from "node:path";
const args = process.argv.slice(2);
if (!args.includes("--skip-download") || !args.includes("--ignore-no-formats-error")) {
  console.error("Requested format is not available");
  process.exit(1);
}
if (!args.includes("--sub-format") || !args.includes("srt/vtt") || args.includes("--convert-subs")) {
  process.exit(2);
}
writeFileSync(join(process.cwd(), "dQw4w9WgXcQ.en-US.srt"), "1\\n00:00:00,000 --> 00:00:01,000\\nregional captions");
`,
    );

    await expect(downloadCaptions("dQw4w9WgXcQ", "en", ytDlpPath)).resolves.toContain("regional captions");
  });

  it("rejects clearly when yt-dlp produces no SRT output", async () => {
    const ytDlpPath = await writeExecutable(
      "empty-yt-dlp.mjs",
      `#!/usr/bin/env node
`,
    );

    await expect(downloadCaptions("dQw4w9WgXcQ", "en", ytDlpPath)).rejects.toThrow(
      "No English subtitles were downloaded",
    );
  });

  it("reports when yt-dlp is missing", async () => {
    const ytDlpPath = join(dir, "missing-yt-dlp");

    await expect(downloadCaptions("dQw4w9WgXcQ", "en", ytDlpPath)).rejects.toThrow(
      `yt-dlp not found at ${ytDlpPath}`,
    );
  });

  it("times out when yt-dlp stalls while downloading captions", async () => {
    const ytDlpPath = await writeExecutable(
      "stalled-yt-dlp.mjs",
      `#!/usr/bin/env node
setInterval(() => {}, 1000);
`,
    );

    await expect(downloadCaptions("dQw4w9WgXcQ", "en", ytDlpPath, { timeoutMs: 50 })).rejects.toThrow(
      "Timed out while downloading captions",
    );
  });

  it("reports YouTube subtitle rate limits with a concise message", async () => {
    const ytDlpPath = await writeExecutable(
      "rate-limited-yt-dlp.mjs",
      `#!/usr/bin/env node
console.error("WARNING: The extractor specified to use impersonation for this download, but no impersonate target is available.");
console.error("ERROR: Unable to download video subtitles for 'en': HTTP Error 429: Too Many Requests");
process.exit(1);
`,
    );

    await expect(downloadCaptions("dQw4w9WgXcQ", "en", ytDlpPath)).rejects.toThrow(
      "YouTube is rate-limiting subtitle downloads. Try again later.",
    );
  });
});

it("requests English variants and picks a regional track before generic captions", async () => {
  const path = await writeExecutable("tracks.mjs", `#!/usr/bin/env node
import { writeFileSync } from "node:fs";
const tracks = process.argv[process.argv.indexOf("--sub-lang") + 1].split(",");
for (const tag of ["en", "en-GB", "en-orig"]) {
  if (!tracks.includes(tag)) process.exit(2);
  writeFileSync("video." + tag + ".srt", "1\\n00:00:00,000 --> 00:00:01,000\\n" + tag);
}`);
  await expect(downloadCaptions("dQw4w9WgXcQ", "en", path)).resolves.toContain("en-GB");
});

it("converts regional VTT without ffmpeg and ignores unrelated tracks", async () => {
  const path = await writeExecutable("tracks.mjs", `#!/usr/bin/env node
import { writeFileSync } from "node:fs";
writeFileSync("video.en.srt", "1\\n00:00:00,000 --> 00:00:01,000\\ngeneric");
writeFileSync("video.en-US.srt", "invalid");
writeFileSync("video.en-US.vtt", "WEBVTT\\n\\n00:01.120 --> 00:04.500\\n<c>Welcome</c>");
`);
  await expect(downloadCaptions("dQw4w9WgXcQ", "en", path)).resolves.toBe(
    "1\n00:00:01,120 --> 00:00:04,500\nWelcome",
  );
  await expect(downloadCaptions("dQw4w9WgXcQ", "fr", path)).rejects.toThrow("No matching");
});

it.each([
  ["WARNING: Sign in to confirm you’re not a bot", "requires verification"],
  ["WARNING: HTTP Error 429: Too Many Requests", "rate-limiting"],
  ["WARNING: The page needs to be reloaded", "rejected the request"],
])("keeps the actionable warning even with a zero exit code: %s", async (warning, message) => {
  const path = await writeExecutable("warning.mjs", `#!/usr/bin/env node
console.error(${JSON.stringify(warning)});
console.error("WARNING: No video formats found!");
`);
  await expect(downloadCaptions("dQw4w9WgXcQ", "en", path)).rejects.toThrow(message);
});

it("uses a completed regional file even when a later track fails", async () => {
  const path = await writeExecutable("regional.mjs", `#!/usr/bin/env node
import { writeFileSync } from "node:fs";
const langs = process.argv[process.argv.indexOf("--sub-lang") + 1];
if (!langs.split(",").some(pattern => new RegExp("^" + pattern + "$").test("en-CA"))) process.exit(2);
writeFileSync("video.en-CA.vtt", "WEBVTT\\n\\n00:01.120 --> 00:04.500\\nCanadian captions");
writeFileSync("video.en.srt.part", "incomplete");
console.error("ERROR: HTTP Error 429: Too Many Requests");
process.exitCode = 1;
`);
  await expect(downloadCaptions("dQw4w9WgXcQ", "en", path)).resolves.toContain("Canadian captions");
});

it("distinguishes an unreadable track from no track and never displays raw diagnostics", async () => {
  const path = await writeExecutable("bad.mjs", `#!/usr/bin/env node
import { writeFileSync } from "node:fs";
writeFileSync("video.en.srt", "<html>not captions</html>");
`);
  await expect(downloadCaptions("dQw4w9WgXcQ", "en", path)).rejects.toThrow("unreadable");
  const failure = await writeExecutable("fail.mjs", `#!/usr/bin/env node
console.error("ERROR: https://example.invalid/?private=1");
process.exitCode = 1;
`);
  await expect(downloadCaptions("dQw4w9WgXcQ", "en", failure)).rejects.toThrow(/^Subtitle download failed\. Check your connection and retry\.$/);
});
