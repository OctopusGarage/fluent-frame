import { expect, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

// Capture only the synthetic Playwright fixtures. No browser profile or live captions.
export async function evaluateSurface(page: Page, name: string, selector: string) {
  const run = process.env.FF_UI_EVAL;
  if (!run) return;
  if (run === "after") {
    const root = page.locator(page.url().startsWith("chrome-extension:") ? "html" : "#ff-panel");
    const picker = page.locator("#ff-ui-language");
    await expect(root).toHaveAttribute("lang", "en");
    await capture(page, name, selector, run);
    // The panel language field may be inside closed display settings.
    await picker.evaluate((el: HTMLSelectElement) => {
      el.value = "zh-CN";
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await expect(root).toHaveAttribute("lang", "zh-CN");
    await capture(page, name + "-zh", selector, run);
    await picker.evaluate((el: HTMLSelectElement) => {
      el.value = "en";
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await expect(root).toHaveAttribute("lang", "en");
    return;
  }
  await capture(page, name, selector, run);
}

async function capture(page: Page, name: string, selector: string, run: string) {
  const dir = run === "before" ? "dist/evals/before" : "dist/evals/after";
  await mkdir(dir, { recursive: true });
  const surface = page.locator(selector);
  await page.evaluate(() => document.fonts.ready);
  const metrics = await surface.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const controls = [...node.querySelectorAll("button,select,input,summary")].filter(
      (el) => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width,
    );
    return {
      height: Math.round(rect.height),
      scrollHeight: node.scrollHeight,
      overflow: node.scrollWidth - node.clientWidth,
      visibleControls: controls.length,
      unnamed: controls
        .filter(
          (el) =>
            !(el.getAttribute("aria-label") || el.textContent?.trim() || el.closest("label")?.textContent?.trim()),
        )
        .map((el) => el.id),
      smallButtons: controls
        .filter(
          (el) =>
            el.tagName === "BUTTON" &&
            Math.min(el.getBoundingClientRect().width, el.getBoundingClientRect().height) < 24,
        )
        .map((el) => el.id || el.textContent?.trim()),
      clipped: controls
        .filter((el) => el.scrollWidth > el.clientWidth + 1 && el.tagName !== "SELECT")
        .map((el) => el.id || el.textContent?.trim()),
      outside: controls
        .filter((el) => el.getBoundingClientRect().right > innerWidth + 1 || el.getBoundingClientRect().left < -1)
        .map((el) => el.id),
    };
  });
  await writeFile(`${dir}/${name}.json`, JSON.stringify(metrics, null, 2));
  await surface.screenshot({ path: `${dir}/${name}.png`, animations: "disabled" });
  if (run !== "before") {
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    expect(metrics.outside, name).toEqual([]);
    expect(metrics.unnamed, name).toEqual([]);
    expect(metrics.smallButtons, name).toEqual([]);
    expect(metrics.clipped).toEqual([]);
    if (name === "idle" || name === "idle-zh") {
      expect(metrics.visibleControls).toBeLessThanOrEqual(5);
      expect(metrics.height).toBeLessThanOrEqual(240);
    }
    if (name.startsWith("popup")) expect(metrics.height, name).toBeLessThanOrEqual(600);
  }
}
