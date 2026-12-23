import { createCoachRoot } from "../apps/extension/src/uiTemplate.js";
import { evaluateSurface } from "./uiEval.js";
import { expect, test } from "@playwright/test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { extensionIdFromContext, launchExtensionContext, writeNativeHostManifests } from "./helpers.js";

// The visual suite switches locales and writes two captures at each checkpoint.
if (process.env.FF_UI_EVAL) test.setTimeout(120_000);

async function installMockNativeHost(
  extensionId: string,
  dir: string,
  extraManifestDirs: string[] = [],
): Promise<() => Promise<void>> {
  const hostPath = join(dir, "mock-native-host.mjs");
  await writeFile(
    hostPath,
    `#!${process.execPath}
const chunks = [];
let done = false;
process.stdin.on("data", (chunk) => {
  if (done) {
    return;
  }
  chunks.push(chunk);
  const input = Buffer.concat(chunks);
  if (input.length < 4) {
    return;
  }
  const length = input.readUInt32LE(0);
  if (input.length < 4 + length) {
    return;
  }
  done = true;
  const wire = JSON.parse(input.subarray(4, 4 + length).toString("utf8"));
  const request = wire.request ?? wire;
  if (request.type === "processVideo" && request.videoId === "Wa27Y3MAkEo") {
    const provider = wire.translation?.profile === "magpie" ? "Magpie · ChatGPT" : "Apple + Codex CLI";
    const data = Buffer.from(JSON.stringify({ id: request.id, ok: true, type: "progress",
      progress: { stage: "cache", message: "Checking subtitle cache", provider } }));
    const size = Buffer.alloc(4);
    size.writeUInt32LE(data.length);
    process.stdout.write(Buffer.concat([size, data]));
    return;
  }
  const queueJob = {
    id: "dQw4w9WgXcQ:en:e2e",
    videoId: "dQw4w9WgXcQ",
    url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    title: "Fixture learning video",
    captionLanguage: "en",
    workflowVersion: "e2e",
    status: "done",
    createdAt: "2026-07-21T00:00:00.000Z",
    updatedAt: "2026-07-21T00:00:00.000Z"
  };
  const failedQueueJob = {
    id: "COh9hZ9GuVs:en:e2e",
    videoId: "COh9hZ9GuVs",
    url: "https://www.youtube.com/watch?v=COh9hZ9GuVs",
    title: "No caption video",
    captionLanguage: "en",
    workflowVersion: "e2e",
    status: "failed",
    createdAt: "2026-07-21T00:00:00.000Z",
    updatedAt: "2026-07-21T00:00:00.000Z",
    error: "yt-dlp did not produce an SRT caption file"
  };
  const response = request.type === "listPlaylist" ? {
    id:request.id,ok:true,type:"playlist",truncated:false,videos:[{videoId:"studyvideos",title:"English in context · Episode 1"}]
  } : request.type === "healthCheck" ? {
    id: request.id, ok:true, type:"health", health:{
      agent:"codex",version:"test",workflowVersion:"e2e",cacheDir:"cache",notesFile:"notes.json",
      remoteCache:{enabled:false},ytDlpPath:"yt-dlp",codexPath:"codex",checks:{ytDlp:true,codex:true,claude:false}
    }
  } : request.type === "listCachedVideos" ? {
    id:request.id,ok:true,type:"cachedVideos",videos:[{
      videoId:queueJob.videoId,title:"Fixture learning video",captionLanguage:"en",workflowVersion:"e2e",
      generatedAt:queueJob.createdAt,sortAt:queueJob.createdAt,subtitleCount:3,phraseCount:3
    }]
  } : request.type === "getPersonalNotes" ? {
    id: request.id,
    ok: true,
    type: "personalNotes",
    notes: []
  } : request.type === "savePersonalNotes" ? {
    id: request.id,
    ok: true,
    type: "personalNotesSaved"
  } : request.type === "getQueue" ? {
    id: request.id,
    ok: true,
    type: "queue",
    queue: { paused: false, jobs: [queueJob, failedQueueJob] }
  } : request.type === "enqueueVideo" ? {
    id: request.id,
    ok: true,
    type: "queueJob",
    message: "Queued",
    job: queueJob
  } : {
    id: request.id,
    ok: true,
    type: "result",
    result: {
      videoId: request.videoId,
      ...(request.sportsLookup ? {sportsSource: "sportscore"} : {}),
      sourceLanguage: request.captionLanguage,
      workflowVersion: "e2e",
      generatedAt: "2026-07-18T00:00:00.000Z",
      subtitles: [
        {
          id: 1,
          startMs: 0,
          endMs: 3960,
          english: "Tonight we're in for an all-action affair,",
          chinese: "今晚必将是一场激烈大战，",
          phraseIds: ["phrase-1"]
        },
        {
          id: 2,
          startMs: 1960,
          endMs: 8120,
          english: "and may the best team win,",
          chinese: "愿更强的一方获胜，",
          phraseIds: ["phrase-2"]
        },
        {
          id: 3,
          startMs: 3960,
          endMs: 8120,
          english: "be it Spain or France.",
          chinese: "无论是西班牙还是法国。",
          phraseIds: ["phrase-3"]
        }
      ],
      phrases: [
        {
          id: "phrase-1",
          cueId: 1,
          phrase: "all-action affair",
          meaningZh: "激烈比赛",
          explanationEn: "A match with lots of action.",
          noteZh: "这里的 affair 指一场比赛。",
          usageNotes: [
            {
              term: "affair",
              question: "Why use affair here?",
              explanation: "Here affair means an event or occasion, not a romantic relationship."
            }
          ],
          difficulty: "useful"
        },
        {
          id: "phrase-2",
          cueId: 2,
          phrase: "may the best team win",
          meaningZh: "愿强者胜",
          explanationEn: "A polite contest phrase.",
          difficulty: "basic"
        },
        {
          id: "phrase-3",
          cueId: 3,
          phrase: "be it Spain or France",
          pronunciation: { word: "France", ipa: "fræns" },
          meaningZh: "无论西班牙还是法国",
          explanationEn: "Means either option is possible.",
          difficulty: "useful"
        }
      ]
    }
  };
  const body = Buffer.from(JSON.stringify(response));
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  process.stdout.write(Buffer.concat([header, body]));
  process.exit(0);
});
`,
    "utf8",
  );
  await chmod(hostPath, 0o755);

  return writeNativeHostManifests(extensionId, hostPath, "FluentFrame Playwright mock native host", extraManifestDirs);
}

test("switches a running Apple + CLI task to the saved Magpie profile from the popup", async () => {
  const extensionPath = resolve("apps/extension/dist");
  const discovery = await launchExtensionContext(extensionPath);
  const extensionId = await extensionIdFromContext(discovery.context);
  await discovery.context.close();
  await rm(discovery.userDataDir, { recursive: true, force: true });

  const hostDir = await mkdtemp(join(tmpdir(), "ff-native-host-"));
  const testUserDataDir = await mkdtemp(join(tmpdir(), "ff-playwright-"));
  const restoreNativeHost = await installMockNativeHost(extensionId, hostDir, [
    join(testUserDataDir, "NativeMessagingHosts"),
    join(testUserDataDir, "Default", "NativeMessagingHosts"),
  ]);
  const { context, userDataDir } = await launchExtensionContext(extensionPath, testUserDataDir);

  try {
    const video = context.pages()[0]!;
    const popup = await context.newPage();
    await popup.goto("chrome-extension://" + extensionId + "/popup.html");
    await popup.evaluate(() => chrome.storage.local.set({ translation: {
      engine: "apple", mode: "quick", profile: "default", target: "zh-Hans", enhance: true,
    } }));
    await video.route("https://www.youtube.com/**", route => route.fulfill({
      contentType: "text/html", body: '<div class="html5-video-player"><video></video></div>',
    }));
    await video.goto("https://www.youtube.com/watch?v=Wa27Y3MAkEo");
    await video.bringToFront();
    await video.locator("#ff-generate").click();
    await expect(video.locator("#ff-provider")).toHaveText("Apple + Codex CLI");
    await popup.reload();
    await popup.locator("#engine").selectOption("magpie");
    await popup.locator("#apply-provider").click();
    await expect(video.locator("#ff-switch")).toBeVisible();
    await expect(popup.locator("#task-provider")).toHaveText("Apple + Codex CLI");
    await expect(popup.locator("#generate")).toHaveText("Switch now");
    await popup.locator("#generate").click();
    await expect(video.locator("#ff-provider")).toHaveText("Magpie · ChatGPT");
    await expect(video.locator("#ff-switch")).toBeHidden();
    await expect(popup.locator("#task-provider")).toHaveText("Magpie · ChatGPT");
    await video.locator("#ff-stop").click();
    await expect(popup.locator("#task-state")).toBeHidden();
  } finally {
    await restoreNativeHost();
    await context.close();
    await rm(userDataDir, { recursive: true, force: true });
    await rm(hostDir, { recursive: true, force: true });
  }
});

test("loads on YouTube SPA navigation and renders subtitles through native messaging", async () => {
  const extensionPath = resolve("apps/extension/dist");
  const discovery = await launchExtensionContext(extensionPath);
  const extensionId = await extensionIdFromContext(discovery.context);
  await discovery.context.close();
  await rm(discovery.userDataDir, { recursive: true, force: true });

  const hostDir = await mkdtemp(join(tmpdir(), "ff-native-host-"));
  const testUserDataDir = await mkdtemp(join(tmpdir(), "ff-playwright-"));
  const restoreNativeHost = await installMockNativeHost(extensionId, hostDir, [
    join(testUserDataDir, "NativeMessagingHosts"),
    join(testUserDataDir, "Default", "NativeMessagingHosts"),
  ]);
  const { context, userDataDir } = await launchExtensionContext(extensionPath, testUserDataDir);

  try {
    await context.route("https://www.youtube.com/**", async (route) => {
      await route.fulfill({
        contentType: "text/html",
        body: `<!doctype html>
          <html>
            <head><title>YouTube fixture</title></head>
            <body>
              <main id="content">
                <h1>Fixture home</h1>
                <div class="html5-video-player playing-mode" style="position:relative;width:960px;height:540px;">
                  <video controls style="width:960px;height:540px;"></video>
                  <div class="ytp-right-controls">
                    <button class="ytp-subtitles-button" type="button" aria-label="Subtitles"></button>
                    <button class="ytp-settings-button" type="button" aria-label="Settings"></button>
                  </div>
                </div>
                <aside id="related">
                  <ytd-compact-video-renderer>
                    <a id="thumbnail" href="https://www.youtube.com/watch?v=o3RPPjzciqo"></a>
                    <div id="details">
                      <a id="video-title" href="https://www.youtube.com/watch?v=o3RPPjzciqo">Recommended match</a>
                    </div>
                  </ytd-compact-video-renderer>
                </aside>
              </main>
            </body>
          </html>`,
      });
    });

    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto("https://www.youtube.com/");
    await expect(page.locator("#ff-panel")).toBeVisible();
    await expect(page.locator("#ff-status")).toHaveText("Ready");
    await evaluateSurface(page, "idle", "#ff-panel");
    await expect(page.getByRole("button", { name: "Close FluentFrame pane" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reset FluentFrame layout" })).toBeVisible();
    await page.getByRole("button", { name: "Close FluentFrame pane" }).click();
    await expect(page.locator("#ff-panel")).toBeHidden();
    await page.reload();
    await expect(page.locator("#ff-panel")).toBeHidden();
    await page.getByRole("button", { name: "Show FluentFrame pane" }).click();
    await page.getByRole("button", { name: "Reset FluentFrame layout" }).click();
    await expect(page.locator("#ff-panel")).toBeVisible();
    await page.getByRole("button", { name: "Hide FluentFrame pane" }).click();
    await expect(page.locator("#ff-panel")).toBeHidden();
    await page.getByRole("button", { name: "Show FluentFrame pane" }).click();
    await expect(page.locator(".ytp-right-controls > #ff-video-badge + .ytp-subtitles-button")).toHaveCount(1);

    await page.getByRole("button", { name: "Generate learning subtitles" }).click();
    await expect(page.locator("#ff-status")).toHaveText("Open a YouTube video first.");
    await evaluateSurface(page, "page-error", "#ff-panel");

    await page.evaluate(() => {
      window.history.pushState({}, "", "/watch?v=dQw4w9WgXcQ&t=42s");
    });
    await expect(page.locator("#ff-status")).toHaveText("Ready");

    const beforeSave = await page.locator("#ff-generate").boundingBox();
    await evaluateSurface(page, "video-save", "#ff-panel");
    await page.locator("#ff-generation-options").click();
    await evaluateSurface(page, "generation-choices", "#ff-panel");
    await page.locator("#ff-generation-options").click();
    await page.getByRole("button", { name: "Save to Library" }).click();
    await expect(page.getByRole("button", { name: "Open Library" })).toBeVisible();
    await evaluateSurface(page, "video-saved", "#ff-panel");
    expect(await page.locator("#ff-generate").boundingBox()).toEqual(beforeSave);
    await page.getByRole("button", { name: "Add current video to FluentFrame queue" }).click();
    await expect(page.locator("#ff-status")).toHaveText("Queued");
    await evaluateSurface(page, "queued", "#ff-panel");
    await expect(page.locator("#related .ff-recommendation-queue-button")).toHaveCount(0);

    const sportPopup = await context.newPage();
    await sportPopup.goto("chrome-extension://" + extensionId + "/popup.html");
    await sportPopup.locator("#setup summary").click();
    const sports = sportPopup.locator("#sports-lookup");
    await expect(sports).not.toBeChecked();
    await sports.check();
    await expect(sports).toBeEnabled();
    await sportPopup.reload();
    await expect(sports).toBeChecked();
    await sportPopup.close();
    await expect(page.locator("#ff-sports-source")).toBeHidden();
    await page.getByRole("button", { name: "Generate learning subtitles" }).click();
    await expect(page.locator("#ff-sports-source a")).toBeVisible();
    await expect(page.locator("#ff-sports-source a")).toHaveAttribute("href", "https://sportscore.com/");
    await expect(page.locator("#ff-status")).toContainText("Learning subtitles ready in");
    const level = page.locator("#ff-level");
    await expect(level).toHaveValue("useful");
    await expect(page.locator("#ff-phrase-list article")).toHaveCount(2);
    await evaluateSurface(page, "level-standard", "#ff-panel");
    const exportNotes = page.locator("#ff-export-notes");
    const [notes] = await Promise.all([page.waitForEvent("download"), exportNotes.click()]);
    expect(notes.suggestedFilename()).toMatch(/^FluentFrame-[\w-]{11}\.md$/);
    const markdown = await readFile(await notes.path(), "utf8");
    expect(markdown).toContain("all-action affair · 激烈比赛");
    expect(markdown).toContain("Why use affair here?");
    expect(markdown).toContain("这里的 affair 指一场比赛。");
    await expect(page.locator("#ff-phrase-list")).toContainText("这里的 affair 指一场比赛。");
    expect(markdown).toContain("France /fræns/");
    expect(markdown).toContain("&t=3s)");
    expect(markdown).not.toContain("愿强者胜");
    await level.selectOption("advanced");
    await expect(page.locator("#ff-phrase-list article")).toHaveCount(0);
    await expect(page.locator("#ff-video-now")).toBeHidden();
    await expect(page.locator("#ff-english")).toHaveText("Tonight we're in for an all-action affair,");
    await expect(exportNotes).toBeDisabled();
    await evaluateSurface(page, "level-empty", "#ff-panel");
    await level.selectOption("basic");
    await expect(page.locator("#ff-phrase-list")).toContainText("all-action affair");
    await expect(page.locator("#ff-phrase-list")).toContainText("激烈比赛");
    await expect(page.locator("#ff-phrase-list")).toContainText("Why use affair here?");
    await expect(page.locator("#ff-english")).toHaveText("Tonight we're in for an all-action affair,");
    await expect(page.locator("#ff-current-phrase")).toContainText("all-action affair");
    await expect(page.locator("#ff-current-phrase .ff-pronunciation").first()).toHaveText("US · affair /əˈfɛr/");
    await expect(page.locator("#ff-video-now .ff-pronunciation")).toHaveCount(0);
    await expect(page.locator("#ff-root > #ff-panel")).toBeVisible();
    await expect(page.locator(".html5-video-player > #ff-panel")).toHaveCount(0);
    await expect(page.locator(".html5-video-player > #ff-video-now")).toBeVisible();
    await expect(page.locator(".html5-video-player > #ff-video-now")).toContainText("all-action affair");
    await expect(page.locator(".html5-video-player > #ff-video-now")).toContainText("激烈比赛");
    await expect(page.locator(".html5-video-player > #ff-video-now")).toContainText("may the best team win");
    await expect(page.locator(".html5-video-player > #ff-video-now")).toContainText("愿强者胜");
    await expect(page.locator(".html5-video-player > #ff-video-now .ff-video-now-item")).toHaveCount(3);
    await expect(page.locator(".html5-video-player > #ff-video-now .ff-video-now-line")).toHaveCount(6);
    await expect(page.locator(".html5-video-player > #ff-video-now")).not.toContainText(
      "Tonight we're in for an all-action affair,",
    );
    await expect(page.locator(".html5-video-player > #ff-video-now")).not.toContainText("今晚必将是一场激烈大战，");
    await expect(page.locator(".html5-video-player > #ff-video-now")).not.toContainText("A match with lots of action.");
    await expect(page.locator(".html5-video-player > #ff-video-now")).not.toContainText("Why use affair here?");
    await evaluateSurface(page, "study", "#ff-panel");
    await expect(page.locator("#ff-english")).toHaveCSS("color", "rgb(255, 255, 255)");
    await evaluateSurface(page, "captions", ".ff-caption-card");
    await evaluateSurface(page, "video-now", "#ff-video-now");
    const pane = page.locator("#ff-video-now");
    const shrink = pane.locator('[data-zoom="small"]');
    const enlarge = pane.locator('[data-zoom="large"]');
    const normalWidth = (await pane.boundingBox())!.width;
    await page.locator("#ff-hide-panel").click();
    await expect(page.locator("#ff-panel")).toBeHidden();
    await expect(pane).toBeVisible();
    await enlarge.click();
    await expect(enlarge).toBeDisabled();
    await expect(pane.locator(".ff-video-now-english").first()).toHaveCSS("font-size", "16px");
    expect((await pane.boundingBox())!.width).toBeGreaterThan(normalWidth);
    await shrink.click();
    await shrink.click();
    await expect(shrink).toBeDisabled();
    expect((await pane.boundingBox())!.width).toBeLessThan(normalWidth);
    await enlarge.click();
    await expect(pane).toHaveAttribute("data-now-size", "medium");
    await page.locator("#ff-video-badge").click();
    await expect(page.locator("#ff-panel")).toBeVisible();
    const panel = await page.locator("#ff-panel").boundingBox();
    const now = await page.locator("#ff-video-now").boundingBox();
    expect(now!.x + now!.width).toBeLessThanOrEqual(panel!.x);
    await page.locator('[aria-controls="ff-phrase-list"]').click();
    await expect(page.locator("#ff-phrase-list")).toBeVisible();
    await evaluateSurface(page, "history", "#ff-panel");
    const known = page.locator('#ff-phrase-list [data-action="known"]').first();
    await known.click();
    await expect(known).toHaveAttribute("aria-pressed","true");
    await page.locator("#ff-hide-known").check();
    await expect(page.locator("#ff-phrase-list")).not.toContainText("all-action affair");
    await expect(page.locator("#ff-video-now")).not.toContainText("all-action affair");
    await page.locator("#ff-hide-known").uncheck();
    await expect(page.locator("#ff-phrase-list")).toContainText("all-action affair");
    await page.locator('[aria-controls="ff-notes-list"]').click();
    await expect(page.locator("#ff-notes-list")).toBeVisible();
    await evaluateSurface(page, "notes-empty", "#ff-panel");
    await page.locator('[aria-controls="ff-current-phrase"]').click();
    await page.locator("#ff-current-phrase [data-action=note]").first().click();
    await page.locator('[aria-controls="ff-notes-list"]').click();
    await expect(page.locator("#ff-notes-list")).toContainText("all-action affair");
    await evaluateSurface(page, "notes", "#ff-panel");
    await page.locator('[aria-controls="ff-current-phrase"]').click();
    await page.locator("#ff-display summary").press("Enter");
    await expect(page.locator("#ff-toggle-now")).toBeVisible();
    const ipa = page.locator("#ff-current-phrase .ff-pronunciation").last();
    await expect(ipa).toHaveText("US · France /fræns/");
    await page.locator("#ff-ipa").uncheck();
    await expect(ipa).toBeHidden();
    await expect(page.locator("#ff-fill-ipa")).toBeDisabled();
    await page.locator("#ff-ipa").check();
    await page.locator("#ff-fill-ipa").check();
    await expect(page.locator("#ff-fill-ipa")).toBeChecked();
    await expect(ipa).toBeVisible();
    await evaluateSurface(page, "display", "#ff-panel");
    await page.locator("#ff-toggle-now").click();
    await expect(page.locator(".html5-video-player > #ff-video-now")).toBeHidden();
    await page.locator("#ff-toggle-now").click();
    await expect(page.locator(".html5-video-player > #ff-video-now")).toBeVisible();
    await page.locator('#ff-root [data-now-size="large"]').click();
    await expect(page.locator(".html5-video-player > #ff-video-now")).toHaveAttribute("data-now-size", "large");
    await page.locator('[data-layout-option="drawer"]').press("Enter");
    await page.locator("#ff-display summary").press("Enter");
    await expect(page.locator(".html5-video-player > #ff-video-now")).toBeVisible();
    await evaluateSurface(page, "drawer", "#ff-panel");
    await page.locator("#ff-display summary").press("Enter");
    await page.locator('#ff-root [data-layout-option="toolbar"]').click();
    await page.locator("#ff-display summary").press("Enter");
    await evaluateSurface(page, "toolbar", "#ff-panel");
    await expect(page.locator("#ff-status")).toBeVisible();
    await expect(page.locator("#ff-status")).toHaveText("Added to personal notes");

    await page.evaluate(() => {
      const video = document.querySelector("video");
      if (!(video instanceof HTMLVideoElement)) {
        throw new Error("Missing fixture video");
      }
      video.currentTime = 2.5;
    });
    await expect(page.locator("#ff-english")).toHaveText("and may the best team win,");
    await expect(page.locator("#ff-chinese")).toHaveText("愿更强的一方获胜，");
    await expect(page.locator("#ff-current-phrase")).toContainText("may the best team win");
    await expect(page.locator("#ff-current-phrase .ff-current-phrase-item")).toHaveCount(3);

    await page.evaluate(() => {
      const video = document.querySelector("video");
      if (!(video instanceof HTMLVideoElement)) {
        throw new Error("Missing fixture video");
      }
      video.currentTime = 4.2;
    });
    await expect(page.locator("#ff-english")).toHaveText("be it Spain or France.");
    await expect(page.locator("#ff-chinese")).toHaveText("无论是西班牙还是法国。");
    await expect(page.locator("#ff-current-phrase")).toContainText("be it Spain or France");

    if (process.env.FF_UI_EVAL) {
      await page.setViewportSize({ width: 320, height: 560 });
      await page.locator("#ff-display summary").press("Enter");
      await page.locator('[data-layout-option="panel"]').click();
      await page.locator("#ff-display summary").press("Enter");
      await evaluateSurface(page, "narrow", "#ff-panel");
    }
    await page.goto(`chrome-extension://${extensionId}/popup.html#library`);
    const readings = await page.evaluate(() => chrome.runtime.sendMessage({
      type: "lookupPronunciations", words: ["yacht", "lead", "island"],
    }));
    expect(readings).toEqual(["jɑt", "", "ˈaɪlənd"]);
    await page.locator("#study-view").click();
    await expect(page.locator(".study-entry strong").first()).toHaveText("all-action affair");
    await page.locator(".study-entry textarea").first().fill("Remember this one");
    await page.locator(".study-entry button").first().click();
    await expect(page.locator("#study-message")).toHaveText("Reflection saved.");
    await page.reload();
    await page.locator("#study-view").click();
    await expect(page.locator(".study-entry textarea").first()).toHaveValue("Remember this one");
    await evaluateSurface(page,"study-library","body");
    await page.locator("#study-filter").selectOption("known");
    await expect(page.locator(".study-entry")).toHaveCount(1);
    await page.locator("#study-export").click();
    await expect(page.locator("#study-stats strong").first()).toHaveText("1");
    await page.locator("#saved-view").click();
    await page.locator("#playlist summary").click();
    await page.locator("#playlist-url").fill("https://www.youtube.com/playlist?list=PL123456789");
    await page.locator("#preview-playlist").click();
    await expect(page.locator("#playlist-items li")).toHaveCount(1);
    await evaluateSurface(page,"library-playlist","body");
    await page.locator("#save-playlist").click();
    await expect(page.locator("#saved-list")).toContainText("English in context");
    await page.locator("#playlist summary").click();
    await page.locator("#library-transfer summary").click();
    await page.locator("#sync-write").click();
    await expect(page.locator("#confirm-transfer")).toBeVisible();
    await evaluateSurface(page,"library-transfer","body");
    await page.locator("#cancel-transfer").click();
    await expect(page.locator("#confirm-transfer")).toBeHidden();
    await page.locator("#saved-list article").filter({hasText:"English in context"}).getByRole("button",{name:"Remove"}).click();
    await expect(page.locator("#saved-list article")).toHaveCount(1);
    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    await page.reload();
    await expect(page.getByRole("button", { name: "Generate learning subtitles" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Hide/show page pane" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reset page pane layout" })).toBeVisible();
    if (process.env.FF_UI_EVAL) await page.setViewportSize({ width: 380, height: 600 });
    await expect(page.locator("#status")).toContainText("ready");
    const libraryBound = () => page.locator("#save-form").evaluate(form => form.onsubmit !== null);
    expect(await libraryBound()).toBe(false);
    await evaluateSurface(page, "popup-native", "body");
    await page.locator("#setup summary").press("Enter");
    await evaluateSurface(page, "popup-diagnostics", "body");
    await page.locator("#setup summary").press("Enter");
    // Changing one's mind during the dynamic import must leave Translate selected.
    await page.evaluate(() => {
      document.querySelector<HTMLButtonElement>('[aria-controls="library"]')!.click();
      document.querySelector<HTMLButtonElement>('[aria-controls="translate"]')!.click();
    });
    await expect.poll(libraryBound).toBe(true);
    await expect(page.locator("#translate")).toBeVisible();
    await page.locator('[aria-controls="library"]').click();
    await expect(page.locator("#saved-list a")).toHaveAttribute("href", "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    await page.locator("#save-url").fill("https://youtu.be/dQw4w9WgXcQ");
    await page.locator("#save-url").press("Enter");
    await expect(page.locator("#save-status")).toContainText("Already");
    await expect(page.locator("#saved-list article")).toHaveCount(1);
    await evaluateSurface(page, "popup-saved", "body");
    await page.locator("#history-view").click();
    await expect(page.locator("#subtitle-library-list")).toContainText("Fixture learning video");
    await evaluateSurface(page, "popup-library", "body");
    await page.locator("#library-search").fill("other topic");
    await expect(page.locator("#subtitle-library-summary")).toContainText("No matching videos");
    await evaluateSurface(page, "popup-history-empty", "body");
    await page.locator("#library-search").fill("LEARNING");
    await expect(page.locator("#subtitle-library-list .subtitle-library-item")).toHaveCount(1);
    await page.locator('[aria-controls="queue"]').click();
    await expect(page.locator("#queue-summary")).toContainText("Ready 1");
    await expect(page.locator("#queue-summary")).toContainText("Failed 1");
    await expect(page.locator("#queue-list")).toContainText("Fixture learning video");
    await expect(page.locator(".queue-job[data-status=done] .queue-job-detail")).toHaveAttribute(
      "title",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    );
    await expect(page.locator("#queue-list")).toContainText("yt-dlp did not produce an SRT caption file");
    await evaluateSurface(page, "popup-queue", "body");
    await page.locator("#queue-filter").selectOption("failed");
    await expect(page.locator(".queue-job")).toHaveCount(1);
    await expect(page.locator(".queue-job")).toHaveAttribute("data-status", "failed");
    await evaluateSurface(page, "popup-queue-failed", "body");
    await page.locator("#queue-filter").selectOption("active");
    await expect(page.locator("#queue-running")).toContainText("No jobs match");
    await evaluateSurface(page, "popup-queue-empty", "body");
    await page.locator("#queue-filter").selectOption("ready");
    await evaluateSurface(page, "popup-queue-ready", "body");
    // Attach Playwright's YouTube fixture before Chrome starts navigating.
    // A tabs.create({url}) first request can escape context.route on Linux.
    await page.evaluate(() => {
      const create = chrome.tabs.create.bind(chrome.tabs);
      chrome.tabs.create = (async (options: chrome.tabs.CreateProperties) => {
        const tab = await create({ ...options, url: "about:blank" });
        if (!options.url || tab.id === undefined) throw Error("Missing queue destination");
        Object.assign(window, { navigateQueueTab: () => chrome.tabs.update(tab.id!, { url: options.url }) });
        return tab;
      }) as typeof chrome.tabs.create;
    });
    const newTabPromise = context.waitForEvent("page");
    await page.getByRole("button", { name: "Open" }).click();
    const newTab = await newTabPromise;
    await page.waitForFunction(() => "navigateQueueTab" in window);
    await page.evaluate(() => Reflect.get(window, "navigateQueueTab")());
    await expect(newTab).toHaveTitle("YouTube fixture");
    await expect(newTab).toHaveURL("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  } finally {
    await restoreNativeHost();
    await context.close();
    await rm(userDataDir, { recursive: true, force: true });
    await rm(hostDir, { recursive: true, force: true });
  }
});

test("Chrome-only captions work without a host and release the translator on navigation", async () => {
  const { context, userDataDir } = await launchExtensionContext(resolve("apps/extension/dist"));
  try {
    const id = await extensionIdFromContext(context);
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${id}/popup.html`);
    await expect(popup.locator("#engine")).toBeEnabled();
    if (process.env.FF_UI_EVAL) await popup.setViewportSize({ width: 380, height: 600 });
    await popup.locator("#engine").selectOption("api");
    await expect(popup.locator("#generate")).toBeHidden();
    await evaluateSurface(popup, "popup-model", "body");
    await popup.locator("#discard").click();
    await expect(popup.locator("#engine")).toHaveValue("");
    await expect(popup.locator("#generate")).toBeEnabled();
    if (process.env.FF_UI_EVAL) {
      await popup.setViewportSize({ width: 372, height: 600 });
      for (const engine of ["apple", "cloud", "google", "magpie", "codex", "claude", "api", "chrome"]) {
        await popup.locator("#engine").selectOption(engine);
        await expect(popup.locator("#notice")).not.toBeEmpty();
        await evaluateSurface(popup, "popup-provider-" + engine, "body");
        if (engine === "api") {
          for (const mode of ["learn", "refine"]) {
            await popup.locator("#mode").selectOption(mode);
            await evaluateSurface(popup, "popup-api-" + mode, "body");
          }
        }
        if (engine === "api" || engine === "chrome") {
          await popup.locator("#enhance").check();
          await popup.locator("#learning-profile").fill("magpie");
          if (engine === "chrome") await popup.locator("#refinement-profile").fill("magpie");
          await evaluateSurface(popup, "popup-layered-" + engine, "body");
        }
      }
      await popup.locator("#discard").click();
      await expect(popup.locator("#engine")).toHaveValue("");
    }
    await popup.locator("#engine").selectOption("chrome");
    await popup.locator("#apply-provider").click();
    await expect(popup.locator("#generate")).toHaveText("Start live translation");
    await expect(popup.locator("#queue-card")).toBeHidden();
    if (process.env.FF_UI_EVAL) await popup.setViewportSize({ width: 380, height: 600 });
    await evaluateSurface(popup, "popup-live", "body");
    await popup.locator('[aria-controls="library"]').press("Enter");
    await expect(popup.locator("#saved-summary")).toContainText("No subtitles required");
    await evaluateSurface(popup, "popup-empty-library", "body");
    await popup.locator('[aria-controls="translate"]').press("Enter");
    const page = await context.newPage();
    const client = await context.newCDPSession(page);
    let isolated: number | undefined;
    client.on("Runtime.executionContextCreated", ({ context: world }) => {
      if (world.origin.startsWith("chrome-extension://" + id)) isolated = world.id;
    });
    await client.send("Runtime.enable");
    await page.route("https://www.youtube.com/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<div id="movie_player" class="html5-video-player" style="position:relative;width:960px;height:540px"><video></video><span class="ytp-caption-segment">Hello</span></div>',
      }),
    );
    await page.goto("https://www.youtube.com/watch?v=o3RPPjzciqo");
    await expect(page.locator("#ff-generate")).toBeAttached();
    await expect.poll(() => isolated).toBeTruthy();
    await client.send("Runtime.evaluate", {
      contextId: isolated,
      expression: `
 globalThis.Translator={availability:async()=>"available",create:async({targetLanguage})=>({
 translate:async text=>targetLanguage+" "+text,destroy(){document.body.dataset.released="yes"}
 })}`,
    });
    await page.getByRole("button", { name: "Save to Library" }).click();
    const opened = context.waitForEvent("page");
    await page.getByRole("button", { name: "Open Library" }).click();
    const savedPage = await opened;
    await expect(savedPage.locator("#saved-list article")).toHaveCount(1);
    await evaluateSurface(savedPage, "library-tab", "body");
    await savedPage.locator("#import-links summary").click();
    await savedPage.locator("#import-links textarea").fill("https://youtu.be/o3RPPjzciqo");
    await savedPage.locator("#import-links button").click();
    await expect(savedPage.locator("#saved-list article")).toHaveCount(1);
    await savedPage.getByRole("button",{name:"Rename"}).click();
    await savedPage.locator("#saved-list input").fill("Football practice");
    await savedPage.locator("#saved-list input").press("Enter");
    await expect(savedPage.locator("#saved-list strong")).toHaveText("Football practice");
    await savedPage.evaluate(async () => {
      const key = "savedVideo:o3RPPjzciqo";
      const video = (await chrome.storage.local.get(key))[key] as object;
      await chrome.storage.local.set({[key]:{...video,position:67}});
    });
    await expect(savedPage.locator("#saved-list a")).toHaveAttribute("href",/t=67s/);
    await evaluateSurface(savedPage,"library-resume","body");
    await savedPage.locator("#ff-ui-language").selectOption("zh-CN");
    await expect(savedPage.locator("#saved-list small")).toContainText("从 1:07 继续观看");
    await savedPage.locator("#ff-ui-language").selectOption("en");
    await expect(popup.locator("#ff-ui-language")).toHaveValue("en");
    await savedPage.close();
    await popup.locator('[aria-controls="library"]').click();
    await expect(popup.locator("#saved-list article")).toHaveCount(1);
    await popup.locator("#saved-list button").click();
    await expect(page.getByRole("button", { name: "Save to Library" })).toBeVisible();
    await evaluateSurface(popup, "popup-undo", "body");
    await popup.getByText("Undo", { exact: true }).press("Enter");
    await expect(page.getByRole("button", { name: "Open Library" })).toBeVisible();
    await popup.locator("#saved-list button").click();
    await expect(popup.locator("#save-current")).toBeEnabled();
    await popup.locator("#save-current").press("Enter");
    await expect(popup.locator("#save-current")).toHaveText("✓ Current video saved");
    await popup.locator("#save-url").fill("https://example.org/watch?v=12345678901");
    await popup.locator("#save-url").press("Enter");
    await expect(popup.locator("#save-status")).toContainText("Paste a YouTube");
    await evaluateSurface(popup, "popup-invalid-link", "body");
    await popup.locator("#save-url").fill("https://youtube.com/shorts/abcdef12345");
    await popup.locator("#save-title").fill("English for match day");
    await popup.locator("#save-url").press("Enter");
    await expect(popup.locator("#saved-list article")).toHaveCount(2);
    await popup.locator("#saved-search").fill("match day");
    await expect(popup.locator("#saved-list article")).toHaveCount(1);
    await evaluateSurface(popup, "popup-live-library", "body");
    const settings = await popup.evaluate(()=>chrome.storage.local.get("translation"));
    await popup.locator("#ff-ui-language").selectOption("zh-CN");
    await expect(popup.locator("#saved-list strong")).toHaveText("English for match day");
    await expect(popup.locator("#saved-list button")).toHaveText("移除");
    await expect(page.locator("#ff-save-video")).toHaveAccessibleName("打开视频库");
    await popup.reload();
    await expect(popup.locator("#ff-ui-language")).toHaveValue("zh-CN");
    await expect(popup.locator("#generate")).toHaveText("开始实时翻译");
    await page.locator("#ff-display summary").press("Enter");
    await page.locator("#ff-ui-language").selectOption("en");
    await expect(popup.locator("#generate")).toHaveText("Start live translation");
    await expect(popup.evaluate(()=>chrome.storage.local.get("translation"))).resolves.toEqual(settings);
    await page.locator("#ff-display summary").press("Enter");
    await popup.locator('[aria-controls="library"]').click();
    if (process.env.FF_UI_EVAL) {
      await popup.locator("#saved-search").fill("");
      await popup.evaluate(async () => {
        await chrome.storage.local.set(
          Object.fromEntries(
            Array.from({ length: 25 }, (_, i) => {
              const videoId = "record" + String(i).padStart(5, "0");
              return [
                "savedVideo:" + videoId,
                {
                  videoId,
                  title: "An unusually long video title for checking keyboard navigation and search " + i,
                  savedAt: Date.now() + i,
                },
              ];
            }),
          ),
        );
      });
      await expect(popup.locator("#saved-list article")).toHaveCount(20);
      await evaluateSurface(popup, "popup-library-page", "body");
      await popup.locator("#saved-more").press("Enter");
      await expect(popup.locator("#saved-list article")).toHaveCount(27);
      await popup.locator("#saved-search").fill("missing-123");
      await expect(popup.locator("#saved-summary")).toContainText("No matching");
      await evaluateSurface(popup, "popup-saved-empty", "body");
    }
    await page.locator("#ff-generate").evaluate((button: HTMLElement) => button.click());
    await expect(page.locator("#ff-live")).toHaveText("zh-Hans Hello");
    await expect(page.locator("#ff-generate")).toHaveAccessibleName("Stop live translation");
    await evaluateSurface(page, "live-panel", "#ff-panel");
    await page.locator(".ytp-caption-segment").evaluate((node) => (node.textContent = "World"));
    await expect(page.locator("#ff-live")).toHaveText("zh-Hans World");
    await page.evaluate(() => history.pushState({}, "", "/watch?v=12345678901"));
    await expect(page.locator("#ff-live")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save to Library" })).toBeVisible();
    await expect(page.locator("body")).toHaveAttribute("data-released", "yes");
    await expect(page.locator("#ff-generate")).toHaveAccessibleName("Start live translation");
  } finally {
    await context.close();
    await rm(userDataDir, { recursive: true, force: true });
  }
});

test.describe("Applied translation settings", () => {
  test.skip(!process.env.FF_UI_EVAL, "Synthetic UI review only");
  let instance: Awaited<ReturnType<typeof launchExtensionContext>> | undefined;
  test.beforeAll(async () => {
    instance = await launchExtensionContext(resolve("apps/extension/dist"));
  });
  test.afterAll(async () => {
    if (!instance) return;
    await instance.context.close();
    await rm(instance.userDataDir, { recursive: true, force: true });
  });
  for (const engine of ["chrome", "api", "magpie", "apple", "cloud", "google", "codex", "claude"]) {
    test(engine + " keeps the main action accessible", async () => {
      const context = instance!.context;
      const id = await extensionIdFromContext(context);
      await context.serviceWorkers()[0]!.evaluate(() => chrome.storage.local.set({ translation: null }));
      const popup = await context.newPage();
      try {
        await popup.setViewportSize({ width: 372, height: 600 });
        await popup.goto(`chrome-extension://${id}/popup.html`);
        await expect(popup.locator("#engine")).toBeEnabled();
        await popup.locator("#engine").selectOption(engine);
        if (engine === "chrome" || engine === "api") {
          await popup.locator("#enhance").check();
          await popup.locator("#learning-profile").fill("magpie");
          if (engine === "chrome") await popup.locator("#refinement-profile").fill("magpie");
        }
        await Promise.all([popup.waitForEvent("load"), popup.locator("#apply-provider").click()]);
        await expect(popup.locator("#engine")).toHaveValue(engine);
        await expect(popup.locator("#generate")).toBeEnabled();
        if (engine !== "chrome") await expect(popup.locator("#status")).not.toBeEmpty();
        await evaluateSurface(popup, "popup-active-" + engine, "body");
        if (engine === "magpie") {
          await expect(popup.locator("#generate")).toHaveText("Check setup");
          await popup.locator("#generate").click();
          await expect(popup.locator("#refresh-health")).toBeFocused();
          await evaluateSurface(popup, "popup-setup-missing", "body");
        }
      } finally {
        await popup.close();
      }
    });
  }
});

for (const [layout, listId, height] of [
  ["panel", "ff-phrase-list", 760],
  ["drawer", "ff-phrase-list", 760],
  ["panel", "ff-notes-list", 410],
  ["drawer", "ff-current-phrase", 410],
] as const) {
  test(`study cards scroll without moving YouTube (${layout}, ${listId})`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height });
    await page.setContent('<!doctype html><body style="height:3000px"></body>');
    await page.addStyleTag({ path: "apps/extension/dist/styles.css" });
    await page.addScriptTag({ content: `document.body.append((${createCoachRoot})(document))` });
    await page.evaluate(({mode, id}) => {
      document.getElementById("ff-root")!.dataset.layout = mode;
      document.getElementById("ff-current-phrase")!.hidden = true;
      const list = document.getElementById(id)!;
      list.hidden = false;
      list.innerHTML = '<article class="ff-phrase-item" style="height:140px">cleared off the line</article>'.repeat(40);
      window.scrollTo(0, 300);
    }, { mode: layout, id: listId });
    const panel = page.locator("#ff-panel");
    const list = page.locator("#" + listId);
    for (const open of [true, false]) {
      await page.locator("#ff-display").evaluate((el, value) => { (el as HTMLDetailsElement).open = value; }, open);
      if (!open) await panel.evaluate(el => { el.scrollTop = el.scrollHeight; });
      const owner = open ? panel : list;
      const offset = () => owner.evaluate(el => el.scrollTop);
      await owner.evaluate(el => { el.scrollTop = 850; });
      await expect.poll(offset).toBe(850);
      const box = (await panel.boundingBox())!;
      const x = box.x + box.width / 2, y = box.y + box.height - 92;
      await page.mouse.move(x, y);
      const overList = await list.evaluate((el, point) =>
        el.contains(document.elementFromPoint(point.x, point.y)), { x, y });
      expect(overList).toBe(true);
      await page.mouse.wheel(0, 300);
      await expect.poll(offset).toBeGreaterThan(850);
      await page.mouse.wheel(0, -500);
      await expect.poll(offset).toBeLessThan(850);
      await page.mouse.wheel(0, -2000);
      await expect.poll(offset).toBe(0);
      expect(await page.evaluate(() => window.scrollY)).toBe(300);
    }
  });
}
