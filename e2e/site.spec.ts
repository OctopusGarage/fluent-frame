import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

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
        const flag = [" --browser-only", " --translation-only", ""][index];
        expect((await page.locator("#command").innerText()).split("\n").at(-1)).toBe("pnpm run setup" + flag);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
      await page.locator("#language").click();
    }
    await expect(page.locator("#language")).toHaveText("简体中文");
    expect(errors).toEqual([]);
  });
}
