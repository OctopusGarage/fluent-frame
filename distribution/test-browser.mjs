import { chromium, expect } from "@playwright/test";
import { mkdtemp, rm, copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
const temp = await mkdtemp(join(tmpdir(), "ff-release-test-"));
const expected = "fbcgdojldongiioanlbmjdofkjcmhhmb";
try {
  const archive = join(temp,"unpacked");
  execFileSync("unzip", ["-q","dist/public/fluent-frame-chrome.zip","-d",archive]);
  for (const path of [archive, process.argv[2]].filter(Boolean)) {
    const profile = await mkdtemp(join(temp,"profile-"));
    if (path !== archive) {
      const dir = join(profile,"NativeMessagingHosts");
      await mkdir(dir);
      await copyFile(process.argv[3], join(dir,"com.octopusgarage.fluent_frame.json"));
    }
    const context = await chromium.launchPersistentContext(profile,{
      channel:"chromium", headless:true, ignoreDefaultArgs:["--disable-extensions"],
      args:["--disable-extensions-except="+path,"--load-extension="+path],
    });
    try {
      const url = "chrome-extension://" + expected + "/";
      await expect.poll(() => context.pages().some(p=>p.url() === url+"welcome.html"), {timeout:15000}).toBe(true);
      const welcome = context.pages().find(p=>p.url() === url+"welcome.html");
      await welcome.locator("#check").click();
      await expect(welcome.locator("#result")).toHaveText(path===archive ? /unavailable|未连接/ : /ytDlp ✓/, {timeout:20000});
      let checks = 0;
      const target = process.env.FF_TEST_UPGRADE && path !== archive ? process.env.FF_TEST_UPGRADE : "99.0.0";
      await context.route("https://api.github.com/**", route => {
        checks++;
        return route.fulfill({json:{tag_name:"v"+target}, headers:{"access-control-allow-origin":"*"}});
      });
      await welcome.locator("#daily").check();
      await welcome.locator("#update").click();
      await expect(welcome.locator("#latest")).toContainText(target);
      await expect(welcome.locator(path === archive ? "#zip" : "#apply")).toBeVisible();
      const popup = await context.newPage();
      await popup.goto(url+"popup.html");
      await expect(popup.locator("#engine")).toHaveValue("chrome");
      await expect(popup.locator("#enhance")).not.toBeChecked();
      await expect(popup.locator("a[href$='#updates']")).toContainText(target);
      expect(checks).toBe(1);
      if (path !== archive && process.env.FF_TEST_UPGRADE) {
        // Match the user installation flow. Chrome refuses to reload an
        // unpacked extension when the disposable profile is not in Developer mode.
        await popup.goto("chrome://extensions/");
        const dev = popup.locator("#devMode");
        await dev.waitFor();
        if (await dev.getAttribute("aria-pressed") !== "true" && await dev.getAttribute("aria-checked") !== "true") await dev.click();
        await expect(popup.locator("#loadUnpacked")).toBeVisible();
        await popup.close();
        await welcome.evaluate(() => chrome.storage.local.set({savedTest:"preserved"}));
        await welcome.locator("#apply").click();
        const updated = () => context.pages().find(page => page.url().startsWith(url+"welcome.html?updated="+target));
        await expect.poll(() => !!updated(), {timeout:45000}).toBe(true);
        await expect(updated().locator("#version")).toHaveText(target);
        expect(await updated().evaluate(() => chrome.storage.local.get("savedTest"))).toEqual({savedTest:"preserved"});
        await expect(updated().locator("#result")).toContainText("ytDlp ✓", {timeout:20000});
        console.log("Upgrade, reload, storage and reconnection passed");
      }
      console.log(path===archive ? "Chrome ZIP ready" : "Helper connected");
    } finally { await context.close(); }
  }
} finally { await rm(temp,{recursive:true,force:true}); }
