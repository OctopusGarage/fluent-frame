import { expect, test } from "@playwright/test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { homedir, tmpdir } from "node:os";
import { extensionIdFromContext, launchExtensionContext, writeNativeHostManifests } from "./helpers.js";
import { writeCachedCaptions } from "../apps/native-host/dist/captionCache.js";

test.skip(process.env.FF_LIVE_MAGPIE !== "1", "Opt in to use the local ChatGPT subscription for six synthetic cues");
test("Magpie preset delivers streamed learning notes through the installed host, then reopens from cache", async () => {
  test.setTimeout(120000);
  const profile = JSON.parse(await readFile(join(homedir(), ".fluent-frame/config.json"), "utf8")).models.magpie;
  expect(new URL(profile.baseUrl).hostname).toBe("127.0.0.1");
  expect(profile.model).toMatch(/^codex\//);
  const extension = resolve("apps/extension/dist");
  const dir = await mkdtemp(join(tmpdir(), "ff-magpie-"));
  const chromeDir = join(dir, "chrome");
  try {
    const discovery = await launchExtensionContext(extension);
    let id: string;
    try {
      discovery.context.setDefaultTimeout(15000);
      id = await extensionIdFromContext(discovery.context);
    } finally {
      await discovery.context.close();
      await rm(discovery.userDataDir, { recursive: true, force: true });
    }
    const wrapper = join(dir, "host");
    await writeFile(
      wrapper,
      [
        "#!/bin/sh",
        "unset OPENAI_API_KEY FF_TRANSLATION FF_QUEUE_WORKER",
        'export FF_CACHE_DIR="$(dirname "$0")/cache"',
        'export FF_LOG_FILE="$(dirname "$0")/eval.log"',
        'exec "$HOME/.fluent-frame/bin/native-host"',
      ].join("\n"),
      { mode: 0o700 },
    );
    const videoId = "o3RPPjzciqo";
    const srt = await readFile("e2e/fixtures/learning.srt", "utf8");
    await writeCachedCaptions(join(dir, "cache"), videoId, "en", srt);
    await writeNativeHostManifests(id, wrapper, "Magpie evaluation", [
      join(chromeDir, "NativeMessagingHosts"),
      join(chromeDir, "Default", "NativeMessagingHosts"),
    ]);
    const { context } = await launchExtensionContext(extension, chromeDir);
    try {
      const page = context.pages()[0]!;
      await page.goto("chrome-extension://" + id + "/popup.html");
      await page.locator("#engine").selectOption("magpie");
      await page.locator("#apply-provider").click();
      await expect(page.locator("#generate")).toBeVisible();
      await expect(page.locator("#engine")).toHaveValue("magpie");
      await page.route("https://www.youtube.com/**", (route) =>
        route.fulfill({
          contentType: "text/html",
          body: '<div id="movie_player" class="html5-video-player"><video style="width:960px;height:540px;"></video><div class="ytp-right-controls"></div></div>',
        }),
      );
      await page.goto("https://www.youtube.com/watch?v=" + videoId);
      const start = Date.now();
      await page.locator("#ff-generate").click();
      await expect(page.locator("#ff-provider")).toHaveText("Magpie · ChatGPT");
      await expect(page.locator("#ff-chinese")).toHaveText(/\p{Script=Han}/u, { timeout: 60000 });
      await expect(page.locator("#ff-current-phrase .ff-current-phrase-item").first()).toBeVisible();
      const firstMs = Date.now() - start;
      await expect(page.locator("#ff-status")).toContainText("Learning subtitles ready", { timeout: 60000 });
      const totalMs = Date.now() - start;
      await page.reload();
      const warm = Date.now();
      await page.locator("#ff-generate").click();
      await expect(page.locator("#ff-status")).toContainText("Learning subtitles ready", { timeout: 5000 });
      const warmMs = Date.now() - warm;
      await page.locator("#ff-generation-options").click();
      const fresh = Date.now();
      await page.locator("#ff-regenerate").click();
      await expect(page.locator("#ff-provider")).toHaveText("Magpie · ChatGPT");
      await expect(page.locator("#ff-chinese")).toHaveText(/\p{Script=Han}/u, { timeout: 60000 });
      await expect(page.locator("#ff-status")).toContainText("Learning subtitles ready", { timeout: 60000 });
      console.log({ firstMs, totalMs, warmMs, regenerateMs: Date.now() - fresh });
    } finally {
      await context.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
