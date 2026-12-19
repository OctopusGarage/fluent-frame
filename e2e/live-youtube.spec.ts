import { expect, test } from "@playwright/test";
import { execFile } from "node:child_process";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { extensionIdFromContext, launchExtensionContext, writeNativeHostManifests } from "./helpers.js";

const execFileAsync = promisify(execFile);
const LIVE_VIDEO_URL = process.env.FF_LIVE_YOUTUBE_URL ?? "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const LIVE_VIDEO_ID = new URL(LIVE_VIDEO_URL).searchParams.get("v") ?? "dQw4w9WgXcQ";

const isolatedApple = process.env.FF_APPLE_FIXTURE === "1" && process.env.FF_LIVE_YOUTUBE !== "1";
test.skip(!isolatedApple && process.env.FF_LIVE_YOUTUBE !== "1", "Set FF_LIVE_YOUTUBE=1 to run the live YouTube/native-host e2e.");
test.setTimeout(360_000);

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

async function seekMainYouTubeVideo(page: import("@playwright/test").Page, seconds: number): Promise<void> {
  await page.evaluate((nextSeconds) => {
    const video =
      document.querySelector("#movie_player video") ??
      document.querySelector(".html5-video-player video") ??
      document.querySelector("video");
    if (!(video instanceof HTMLVideoElement)) {
      throw new Error("Missing YouTube video element");
    }
    video.currentTime = nextSeconds;
    video.dispatchEvent(new Event("timeupdate", { bubbles: true }));
  }, seconds);
  await expect
    .poll(
      async () => {
        return page.evaluate(() => {
          const video =
            document.querySelector("#movie_player video") ??
            document.querySelector(".html5-video-player video") ??
            document.querySelector("video");
          return video instanceof HTMLVideoElement ? video.currentTime : -1;
        });
      },
      { timeout: 10_000 },
    )
    .toBeGreaterThanOrEqual(seconds - 0.25);
}

async function resolveCommandPath(command: string, envValue: string | undefined): Promise<string> {
  const trimmedEnvValue = envValue?.trim();
  if (trimmedEnvValue) {
    return trimmedEnvValue;
  }
  const { stdout } = await execFileAsync("/usr/bin/env", ["sh", "-lc", `command -v ${command}`]);
  const resolvedPath = stdout.trim().split("\n")[0];
  if (!resolvedPath) {
    throw new Error(`${command} not found on PATH`);
  }
  return resolvedPath;
}

async function installRealNativeHost(
  extensionId: string,
  dir: string,
  userDataDir: string,
): Promise<() => Promise<void>> {
  const ytDlpPath = isolatedApple ? join(dir, "fixture-yt-dlp") : await resolveCommandPath("yt-dlp", process.env.FF_YTDLP_PATH);
  if (isolatedApple) {
    await writeFile(ytDlpPath, `#!/bin/sh
cat > fixture.en.vtt <<'VTT'
WEBVTT

20:00.000 --> 20:03.000 align:start
Welcome<00:20:01.000><c> to the lesson.</c>

30:00.000 --> 30:03.000
The train leaves at noon.
VTT
`, { mode: 0o755 });
  }
  const codexPath = await resolveCommandPath("codex", process.env.FF_CODEX_PATH);
  const hostPath = resolve("apps/native-host/dist/index.js");
  const cacheDir = join(dir, "cache");
  const wrapperPath = join(dir, "native-host");
  const pathEntries = [
    dirname(process.execPath),
    dirname(ytDlpPath),
    dirname(codexPath),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
  ].filter((entry, index, entries) => entries.indexOf(entry) === index);
  await writeFile(
    wrapperPath,
    `#!/bin/sh
export PATH=${shellQuote(`${pathEntries.join(delimiter)}:$PATH`)}
export FF_YTDLP_PATH=${shellQuote(ytDlpPath)}
export FF_CODEX_PATH=${shellQuote(codexPath)}
export FF_CACHE_DIR=${shellQuote(cacheDir)}
exec "${process.execPath}" "${hostPath}"
`,
    "utf8",
  );
  await chmod(wrapperPath, 0o755);
  return writeNativeHostManifests(extensionId, wrapperPath, "FluentFrame live Playwright native host", [
    join(userDataDir, "NativeMessagingHosts"),
    join(userDataDir, "Default", "NativeMessagingHosts"),
  ]);
}

test(isolatedApple
  ? "Apple translates and seeks between downloaded VTT captions on an isolated player"
  : "generates subtitles on a real YouTube watch page through the real native host", async () => {
  const extensionPath = resolve("apps/extension/dist");
  const discovery = await launchExtensionContext(extensionPath);
  const extensionId = await extensionIdFromContext(discovery.context);
  await discovery.context.close();
  await rm(discovery.userDataDir, { recursive: true, force: true });

  const testUserDataDir = await mkdtemp(join(tmpdir(), "ff-live-playwright-"));
  const nativeHostDir = await mkdtemp(join(tmpdir(), "ff-live-native-host-"));
  const restoreNativeHost = await installRealNativeHost(extensionId, nativeHostDir, testUserDataDir);
  const { context, userDataDir } = await launchExtensionContext(extensionPath, testUserDataDir);

  try {
    await expect.poll(async () => extensionIdFromContext(context)).toBe(extensionId);

    const local = isolatedApple || process.env.FF_LIVE_APPLE === "1";
    await context.serviceWorkers()[0]!.evaluate(async (apple) => {
      await chrome.storage.local.set({
        translation: apple
          ? {
              engine: "apple",
              target: "zh-Hans",
              mode: "quick",
              enhance: false,
              profile: "default",
            }
          : null,
      });
    }, local);
    const page = context.pages()[0] ?? (await context.newPage());
    if (isolatedApple) {
      await page.route("**/*", route => route.fulfill({
        contentType: "text/html",
        body: `<div id="movie_player" class="html5-video-player">
          <video width="960" height="540"></video><div class="ytp-right-controls"></div></div>
          <script>Object.defineProperty(document.querySelector("video"), "duration", {value: 1810})</script>`,
      }));
    }
    await page.goto(LIVE_VIDEO_URL, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await expect(page.locator("#ff-panel")).toBeVisible({ timeout: 30_000 });
    if (local) {
      const player = page.locator("#movie_player video").first();
      const ready = await page.waitForFunction(() => {
        const status = Reflect.get(window, "ytInitialPlayerResponse")?.playabilityStatus?.status;
        if (status === "LOGIN_REQUIRED") return status;
        const video = document.querySelector<HTMLVideoElement>("#movie_player video");
        return video && video.duration > 1800 ? "ready" : false;
      }, undefined, { timeout: 30000 });
      expect(await ready.jsonValue(), "A playable video longer than 30 minutes is required").toBe("ready");
      await player.evaluate((video: HTMLVideoElement) => video.pause());
      await seekMainYouTubeVideo(page, 1200);
      const started = Date.now();
      await page.locator("#ff-generate").click();
      await expect(page.locator("#ff-chinese")).toHaveText(/\p{Script=Han}/u, { timeout: 90000 });
      const firstMs = Date.now() - started;
      const original = await page.locator("#ff-chinese").textContent();
      await seekMainYouTubeVideo(page, 1800);
      const seek = Date.now();
      await expect(page.locator("#ff-chinese")).not.toHaveText(original ?? "");
      await expect(page.locator("#ff-chinese")).toHaveText(/\p{Script=Han}/u, { timeout: 30000 });
      console.log({ firstMs, seekMs: Date.now() - seek });
      return;
    }
    await expect(page.locator("#ff-status")).toHaveText("Ready");

    await page.getByRole("button", { name: "Generate learning subtitles" }).click();
    await expect(page.locator("#ff-status")).toContainText(/Learning subtitles (streaming|ready)/, {
      timeout: 300_000,
    });
    await expect(page.locator("#ff-current-phrase")).not.toHaveText("");
    await page.locator("#ff-current-phrase [data-action='current-jump']").first().click();
    await expect(page.locator("#ff-english")).not.toHaveText("", { timeout: 10_000 });

    const initialSubtitle = await page.locator("#ff-english").textContent();
    const initialCurrentPhrase = await page.locator("#ff-current-phrase").textContent();
    await seekMainYouTubeVideo(page, 26);
    await expect(page.locator("#ff-english")).not.toHaveText(initialSubtitle ?? "", { timeout: 10_000 });
    await expect(page.locator("#ff-english")).not.toHaveText("");
    await expect(page.locator("#ff-current-phrase")).not.toHaveText(initialCurrentPhrase ?? "", { timeout: 10_000 });
    await expect(page.locator("#ff-current-phrase")).not.toHaveText("");
    await expect(page.locator("#ff-current-phrase")).not.toContainText("Translation pending");

    if (process.env.FF_E2E_SCREENSHOT_PATH) {
      await page.screenshot({ path: process.env.FF_E2E_SCREENSHOT_PATH, fullPage: false });
    }

    await expect(page.locator("#ff-root")).toHaveAttribute("data-overlay-hidden", "false");

    const generatedVideoId = await page.evaluate(() => new URL(window.location.href).searchParams.get("v"));
    expect(generatedVideoId).toBe(LIVE_VIDEO_ID);
  } finally {
    await restoreNativeHost();
    await context.close();
    await rm(userDataDir, { recursive: true, force: true });
    await rm(nativeHostDir, { recursive: true, force: true });
  }
});
