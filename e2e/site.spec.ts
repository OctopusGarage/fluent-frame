import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { execFileSync } from "node:child_process";

test("published pages match the bilingual template", () => {
  execFileSync(process.execPath, ["scripts/site/build.mjs", "--check"]);
});

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`bilingual website at ${width}px`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(pathToFileURL(resolve("site/index.html")).href);
    for (const lang of ["en", "zh-CN"]) {
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.locator("h1")).toContainText(lang === "en" ? "Learn English" : "学英语");
      for (const index of [1, 2, 0]) {
        await page.locator("#next").click();
        await expect(page.locator("#count")).toHaveText(`${index + 1} / 3`);
        await expect(page.locator("#phrase")).toHaveText(await page.locator("mark").innerText());
        const option = page.locator("#modes button").nth(index);
        await option.click();
        await expect(option).toHaveAttribute("aria-pressed", "true");
        if (index === 0) {
          await expect(page.locator("#terminal")).toBeHidden();
          await expect(page.locator(".download")).toHaveAttribute("href", /latest\/download\/fluent-frame-chrome\.zip$/);
        } else {
          await expect(page.locator("#command")).toContainText(index === 1 ? "install.sh" : "install.ps1");
          await expect(page.locator("#folder")).toContainText(index === 1 ? "release/extension" : "release\\extension");
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
      await page.locator("#language").click();
    }
    await expect(page.locator("#language")).toHaveText("简体中文");
    expect(errors).toEqual([]);
  });
}

test("both locales expose crawlable content without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  const base = "https://octopusgarage.github.io/fluent-frame/";
  try {
    for (const [file, lang, url, copy] of [
      ["index.html", "en", base, "bilingual YouTube subtitles"],
      ["zh.html", "zh-CN", base + "zh.html", "双语字幕"],
    ]) {
      await page.goto(pathToFileURL(resolve("site", file)).href);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.locator(".intro")).toContainText(copy);
      await expect(page.locator("#faq summary")).toHaveCount(5);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", url);
      await expect(page.locator('link[hreflang="zh-CN"]')).toHaveAttribute("href", base + "zh.html");
      await expect(page.locator('link[hreflang="en"]')).toHaveAttribute("href", base);
      const data = JSON.parse(await page.locator('script[type="application/ld+json"]').innerText());
      expect(data.url).toBe(url);
      expect(data.downloadUrl).toBe(await page.locator(".download").getAttribute("href"));
    }
  } finally { await context.close(); }
});

test("legacy Chinese install links keep the section and locale", async ({ page }) => {
  await page.goto(pathToFileURL(resolve("site/index.html")).href + "?lang=zh#install");
  await expect(page).toHaveURL(/zh\.html#install$/);
  await page.locator("#modes button").nth(2).click();
  await page.locator("#language").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("#command")).toContainText("install.ps1");
  expect(new URL(page.url()).hash).toBe("#install");
});

for (const file of ["index.html", "zh.html"]) {
  test(`AI setup prompts copy and fall back to manual selection in ${file}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 850 });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: {
        writeText(text: string) {
          if (document.body.dataset.copied) throw new Error("Clipboard blocked");
          document.body.dataset.copied = text;
        },
      } });
    });
    await page.goto(pathToFileURL(resolve("site", file)).href + "#ai-setup");
    const install = await page.locator("#install-prompt").textContent();
    const update = await page.locator("#update-prompt").textContent();
    expect(install).toContain("fluent-frame-chrome.zip");
    expect(update).toContain(file === "zh.html" ? "保留原目录" : "Preserve the folder");
    await page.locator('[data-copy="install-prompt"]').click();
    await expect(page.locator("body")).toHaveAttribute("data-copied", install!);
    await page.locator('[data-copy="update-prompt"]').click();
    await expect(page.locator("#update-prompt")).toBeVisible();
    expect(await page.evaluate(() => getSelection()?.toString())).toBe(update);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
