import { expect, test } from "@playwright/test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { extensionIdFromContext, launchExtensionContext, writeNativeHostManifests } from "./helpers.js";
import { readCachedCaptions } from "../apps/native-host/dist/captionCache.js";

test("signed-in page supplies English CC on cache miss, then reopens offline", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ff-player-source-"));
  const profile = join(dir, "profile");
  const { context } = await launchExtensionContext(resolve("apps/extension/dist"), profile);
  try {
    const id = await extensionIdFromContext(context);
    const wrapper = join(dir, "host");
    // Run the actual host with a local translation stub. No provider, daily
    // profile, configured downloader or user cache participates in this test.
    await writeFile(join(dir, "offline.mjs"), `
      globalThis.fetch = async () => Response.json([[["本地译文"]]]);
    `);
    const downloader = join(dir, "downloader");
    await writeFile(downloader, [
      "#!/bin/sh",
      "printf '1\\n00:00:00,000 --> 00:00:05,000\\nDownloaded fallback.\\n' > video.en.srt",
    ].join("\n"), { mode: 0o700 });
    await writeFile(wrapper, [
      "#!/bin/sh",
      `exec /usr/bin/env -i HOME="${dir}" FF_YTDLP_PATH="${downloader}" "${process.execPath}" --import "${dir}/offline.mjs" "${resolve("apps/native-host/dist/index.js")}"`,
    ].join("\n"), { mode: 0o700 });
    await writeNativeHostManifests(id, wrapper, "Browser captions test", [
      join(profile, "NativeMessagingHosts"), join(profile, "Default", "NativeMessagingHosts"),
    ]);
    await context.serviceWorkers()[0]!.evaluate(() => chrome.storage.local.set({
      translation: { engine: "google", mode: "quick", enhance: false, target: "zh-Hans", profile: "default" },
    }));
    const origin = "https://www.youtube.com";
    let videoId = "dQw4w9WgXcQ";
    await context.addCookies([{ url: origin, name: "fixture", value: "test-only", httpOnly: true, secure: true }]);
    const page = context.pages()[0]!;
    let downloads = 0;
    let greeting = "Hello world.";
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/api/timedtext") {
        downloads++;
        if (videoId === "lateTrack01") {
          if (url.searchParams.get("fmt") === "json3") {
            return route.fulfill({ json: { events: [
              { tStartMs: 0, dDurationMs: 6000, segs: [{ utf8: "Late English track." }] },
            ] } });
          }
          await route.fulfill({ status: 200, body: "" });
          return;
        }
        if (await route.request().headerValue("cookie") !== "fixture=test-only" ||
            url.searchParams.get("fmt") !== "vtt" || url.searchParams.get("lang") !== "en") return route.abort();
        return route.fulfill({ contentType: "text/vtt", body: `WEBVTT\n\n00:00.000 --> 00:03.000\n${greeting}\n\n00:03.000 --> 00:06.000\nGoodbye.` });
      }
      return route.fulfill({ contentType: "text/html", body: `
        <div id="movie_player" class="html5-video-player"><video style="width:960px;height:540px"></video></div>
        <script>
          document.getElementById('movie_player').getPlayerResponse = () => ({
            videoDetails: {videoId:'${videoId}',lengthSeconds:'6'},
            captions:{playerCaptionsTracklistRenderer:{captionTracks:[
              { languageCode:'fr', baseUrl:'/api/timedtext?v=${videoId}&lang=fr' },
              { languageCode:'en', baseUrl:'/api/timedtext?v=${videoId}&lang=en&sig=test-marker' }
            ]}}
          });
        </script>` });
    });
    for (const cold of [true, false]) {
      if (!cold) await context.clearCookies();
      await page.goto(origin + "/watch?v=" + videoId);
      await page.locator("#ff-generate").click();
      await expect(page.locator("#ff-status")).toContainText(/ready/i, { timeout: 12000 });
      await expect(page.locator("#ff-chinese")).toHaveText("本地译文");
      expect(downloads).toBe(1);
    }
    const cache = join(dir, ".fluent-frame", "cache");
    expect(await readCachedCaptions(cache, videoId, "en")).toBe(
      "1\n00:00:00,000 --> 00:00:03,000\nHello world.\n\n2\n00:00:03,000 --> 00:00:06,000\nGoodbye.",
    );
    const options = page.locator("#ff-generation-options");
    await options.click();
    await expect(page.locator("#ff-regenerate")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(options).toBeFocused();
    await options.click();
    await page.locator("#ff-regenerate").click();
    await expect(page.locator("#ff-status")).toContainText(/ready/i);
    expect(downloads).toBe(1);
    await context.addCookies([{ url: origin, name: "fixture", value: "test-only", httpOnly: true, secure: true }]);
    greeting = "Updated track.";
    await options.click();
    await page.locator("#ff-force").click();
    await expect(page.locator("#ff-english")).toHaveText(greeting);
    await expect(page.locator("#ff-status")).toContainText(/ready/i);
    expect(downloads).toBe(2);
    expect(await readCachedCaptions(cache, videoId, "en")).toContain(greeting);
    await context.clearCookies();
    await page.reload();
    await page.locator("#ff-generate").click();
    await expect(page.locator("#ff-english")).toHaveText(greeting);
    expect(downloads).toBe(2);
    // A different video with no session must fall through to the configured
    // downloader, without caching the previous track under the new ID.
    videoId = "abcdefghijk";
    await page.goto(origin + "/watch?v=" + videoId);
    await page.locator("#ff-generate").click();
    await expect(page.locator("#ff-english")).toHaveText("Downloaded fallback.");
    expect(downloads).toBe(3);
    expect(await readCachedCaptions(cache, videoId, "en")).toContain("Downloaded fallback.");
    videoId = "lateTrack01";
    await page.goto(origin + "/watch?v=" + videoId);
    await page.locator("#movie_player").evaluate(player => {
      const button = document.createElement("button");
      button.className = "ytp-subtitles-button";
      button.setAttribute("aria-pressed", "false");
      player.append(button);
      Object.defineProperty(player.querySelector("video")!, "readyState", { value: 4 });
      let current = {};
      Object.assign(player, {
        getOption: (_: string, key: string) => key === "tracklist" ? [] : current,
        setOption: (_: string, key: string, track: { languageCode?: string }) => {
          current = track;
          button.setAttribute("aria-pressed", String(Boolean(track.languageCode)));
          if (key === "track" && track.languageCode === "en") {
            setTimeout(() => void fetch("/api/timedtext?v=lateTrack01&lang=en&fmt=json3"), 350);
          }
        },
      });
    });
    await page.locator("#ff-generate").click();
    await expect(page.locator("#ff-english")).toHaveText("Late English track.");
    expect(await readCachedCaptions(cache, videoId, "en")).toContain("Late English track.");
    await expect(page.locator(".ytp-subtitles-button")).toHaveAttribute("aria-pressed", "false");
    expect(await readFile(join(dir, ".fluent-frame/logs/native-host.log"), "utf8")).not.toMatch(/test-marker|test-only/);
  } finally {
    await context.close();
    await rm(dir, { recursive: true, force: true });
  }
});
