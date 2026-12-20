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
      const popup = await context.newPage();
      await popup.goto(url+"popup.html");
      await expect(popup.locator("#engine")).toHaveValue("chrome");
      await expect(popup.locator("#enhance")).not.toBeChecked();
      console.log(path===archive ? "Chrome ZIP ready" : "Helper connected");
    } finally { await context.close(); }
  }
} finally { await rm(temp,{recursive:true,force:true}); }
