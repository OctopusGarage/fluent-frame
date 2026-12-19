import { chromium, expect, test } from "@playwright/test";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";

test.skip(!process.env.FF_TRANSLATE_KIT, "Set FF_TRANSLATE_KIT to an installed TranslateKit directory");
test("real Chrome translates player captions with the installed English/Chinese model", async () => {
  test.setTimeout(90000);
  const dir = await mkdtemp(join(tmpdir(), "ff-real-translate-"));
  try {
    await cp(process.env.FF_TRANSLATE_KIT!, join(dir, "TranslateKit"), { recursive: true });
    const context = await chromium.launchPersistentContext(dir, { channel: "chrome", headless: true });
    try {
      const page = context.pages()[0]!;
      await page.route("**/*", (route) =>
        route.fulfill({
          contentType: "text/html",
          body: '<div id="movie_player"><video></video><span class="ytp-caption-segment"></span></div><button>Start</button>',
        }),
      );
      await page.goto("https://fixture.test/");
      const source = await readFile("apps/extension/src/browserTranslator.ts", "utf8");
      const js = ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
      }).outputText;
      await page.addScriptTag({ type: "module", content: js + "\nwindow.createLive = liveTranslator;" });
      await page.waitForFunction(() => "createLive" in window);
      const availability = await page.evaluate(async () =>
        (window as any).Translator?.availability({ sourceLanguage: "en", targetLanguage: "zh-Hans" }),
      );
      console.log({ availability });
      expect(["available", "downloadable"]).toContain(availability);
      await page.evaluate(() => {
        const w = window as any;
        const live = w.createLive(
          document,
          window,
          () => "test",
          (value: string) => (document.body.dataset.status = value),
        );
        document.querySelector("button")!.onclick = () => {
          w.start = performance.now();
          void live.start("test", "zh-Hans");
          w.timer = setInterval(() => live.update(document.querySelector("video")), 50);
        };
        w.live = live;
      });
      const samples = [
        "What a way to sign off!",
        "Let's get the ball rolling with a quick demo.",
        "If the server goes down, fall back to the local cache.",
        "Good morning.",
        "You don't need to catch every single word.",
        "Let's pick up where we left off.",
      ];
      const times: number[] = [];
      for (const text of samples) {
        await page.evaluate((value) => {
          (window as any).start = performance.now();
          document.querySelector(".ytp-caption-segment")!.textContent = value;
        }, text);
        if (!times.length) await page.locator("button").click();
        await page.waitForFunction(
          () =>
            !document.querySelector("#ff-live") ||
            document.querySelector("#ff-live")!.textContent !== (window as any).previous,
        );
        await expect(page.locator("#ff-live")).toHaveText(/\p{Script=Han}/u, { timeout: 30000 });
        times.push(
          await page.evaluate(() => {
            (window as any).previous = document.querySelector("#ff-live")!.textContent;
            return Math.round(performance.now() - (window as any).start);
          }),
        );
      }
      await page.evaluate(() => {
        clearInterval((window as any).timer);
        (window as any).live.stop();
      });
      await expect(page.locator("#ff-live")).toHaveCount(0);
      console.log({ firstMs: times[0], subsequentMs: times.slice(1) });
    } finally {
      await context.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
