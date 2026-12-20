import { expect, test } from "@playwright/test";
import { mkdtemp, rm, writeFile, rename } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { extensionIdFromContext, launchExtensionContext, writeNativeHostManifests } from "./helpers.js";
test("offline writes survive restart, device backup restores removed links without playback position", async () => {
  test.setTimeout(60000);
  const home = await mkdtemp(join(tmpdir(), "ff-library-"));
  const profile = join(home, "profile");
  const { context } = await launchExtensionContext(resolve("apps/extension/dist"), profile);
  try {
    const id = await extensionIdFromContext(context);
    const host = join(home, "host");
    await writeFile(
      host,
      '#!/bin/sh\nexec /usr/bin/env -i HOME="' +
        home +
        '" "' +
        process.execPath +
        '" "' +
        resolve("apps/native-host/dist/index.js") +
        '"\n',
      { mode: 0o700 },
    );
    await writeNativeHostManifests(id, host, "Library test", [
      join(profile, "NativeMessagingHosts"),
      join(profile, "Default", "NativeMessagingHosts"),
    ]);
    const page = await context.newPage();
    await page.goto("chrome-extension://" + id + "/popup.html#library");
    const sync = (backup = false, restore?: string) =>
      page.evaluate((args) => chrome.runtime.sendMessage({ type: "syncLibrary", ...args }), { backup, restore });
    const key = "savedVideo:dQw4w9WgXcQ";
    await page.locator("#device-library summary").click();
    await expect.poll(async () => (await sync()).records).toBe(0);
    await page.setViewportSize({width:380,height:800});
    await page.evaluate(()=>chrome.storage.local.set({uiLanguage:"zh-CN"}));
    await expect(page.locator("#device-description")).toContainText("本机备份");
    await expect(page.locator("#device-search button")).toHaveText("搜索");
    await page.locator("#device-backup").click();
    await expect(page.locator("#device-snapshots")).toHaveValue(/^manual-/);
    await expect(page.locator("#device-snapshots option:checked")).toHaveText(/^手动备份/);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(380);
    await page.evaluate(()=>chrome.storage.local.set({uiLanguage:"en"}));
    await expect(page.locator("#device-status")).toContainText("Synced");
    await expect(page.locator("#device-snapshots option:checked")).toHaveText(/^Manual/);
    await rename(host, host + ".away");
    await page.evaluate(
      (k) => chrome.storage.local.set({ [k]: { videoId: "dQw4w9WgXcQ", title: "demo", savedAt: 5, position: 42 } }),
      key,
    );
    expect((await sync()).offline).toBe(true);
    await rename(host + ".away", host);
    const result = await sync(true);
    expect(result.records).toBe(1);
    expect(result.backup).toMatch(/^manual-/);
    await page.evaluate(() => chrome.storage.local.clear());
    expect((await sync()).records).toBe(1);
    const read = () => page.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);
    expect(await read()).toEqual({ videoId: "dQw4w9WgXcQ", title: "demo", savedAt: 5 });
    await page.evaluate((k) => chrome.storage.local.remove(k), key);
    expect((await sync()).records).toBe(0);
    expect((await sync(false, result.backup)).records).toBe(1);
    expect((await read()).title).toBe("demo");
    await page.evaluate(async () => {
      const values: Record<string, unknown> = {};
      for (let i=0;i<135;i++) {
        const videoId=String(i).padStart(11,"0");
        values["savedVideo:"+videoId]={videoId,title:"title "+i,savedAt:i};
      }
      await chrome.storage.local.set(values);
    });
    expect((await sync()).records).toBe(136);
    await page.evaluate(()=>chrome.storage.local.clear());
    expect((await sync()).records).toBe(136);
    expect(await page.evaluate(async()=>Object.keys(await chrome.storage.local.get(null)).filter(k=>k.startsWith("savedVideo:")).length)).toBe(136);
    const phrase="pick up", meaningZh="学会", videoId="dQw4w9WgXcQ";
    const suffix=videoId+":"+JSON.stringify([phrase,meaningZh]);
    const item={phrase,meaningZh,videoId,savedAt:new Date().toISOString(),sentenceEnglish:"Pick up a skill",startMs:1};
    const entry={
      ["study:"+suffix]:item,["mastered:"+suffix]:item,["due:"+suffix]:0,["reviewed:"+suffix]:5,
      ["reflection:"+suffix]:"Useful",["note:"+videoId+":1:p"]:{...item,id:videoId+":1:p",cueId:1,sentenceChinese:"学会技能",explanationEn:"Learn a skill"}
    };
    await page.evaluate(data=>chrome.storage.local.set(data),entry);
    expect((await sync()).records).toBe(142);
    await page.evaluate(()=>chrome.storage.local.clear());
    expect((await sync()).records).toBe(142);
    expect(await page.evaluate(keys=>chrome.storage.local.get(keys),Object.keys(entry))).toEqual(entry);
  } finally {
    await context.close();
    await rm(home, { recursive: true, force: true });
  }
});
