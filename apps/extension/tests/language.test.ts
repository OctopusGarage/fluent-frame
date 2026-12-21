import { expect, it, vi } from "vitest";
import { chinese } from "../src/chinese.js";

it("localizes generated status copy and preserves variable fields", () => {
  expect(chinese("Study notes · 148/150 ready. Generate again to retry 2.")).toBe(
    "学习笔记 · 已完成 148/150，再次生成可重试剩余 2 条。",
  );
  expect(chinese("Saved just now · Open on YouTube ↗ · 1:07")).toBe("刚刚收藏 · 从 1:07 继续观看 ↗");
  expect(chinese("Ready · 2m ago")).toBe("就绪 · 2 分钟前");
  expect(chinese("generated Jul 21 · 3 subtitles · 1 phrase")).toBe("7月21日生成 · 3 条字幕 · 1 个短语");
  expect(chinese("Generating: History - 3/5 - just now")).toBe("正在生成：History · 3/5 · 刚刚");
  expect(chinese("Checking cache and captions · elapsed 3s · ETA about 5m")).toBe(
    "正在检查缓存和字幕 · 已用时 3 秒 · 预计用时 5 分钟",
  );
  expect(chinese("Remove Save from Library")).toBe("从视频库移除「Save」");
  expect(
    chinese(
      "Turn on English CC in YouTube. Translation runs on this device. Also sends the full video captions to your configured learning CLI.",
    ),
  ).toBe("请打开 YouTube 英文字幕。翻译在本机完成。完整视频字幕还将发送至已配置的学习命令行工具。");
  expect(chinese("Service returned HTTP 400")).toBe("Service returned HTTP 400");
});

it("switches only interface copy, with dynamic buttons and no changes to video text", async () => {
  document.body.innerHTML =
    '<section id="ff-panel"><select id="ff-ui-language"><option value="en">English</option><option value="zh-CN">简体中文</option></select><button aria-label="Play">Play</button><article>Save</article><div id="ff-generation-choices"><button><strong>Force regeneration</strong><span>Fetch captions again and refresh any enabled match lookup.</span></button><p>Both options may use model quota.</p></div></section><button>Play</button>';
  const set = vi.fn(async () => {});
  vi.stubGlobal("chrome", {
    storage: { local: { get: async () => ({ uiLanguage: "zh-CN" }), set }, onChanged: { addListener: vi.fn() } },
  });
  try {
    await import("../src/language.js");
    const button = document.querySelector("button")!;
    await vi.waitFor(() => expect(button.textContent).toBe("播放"));
    expect(button.getAttribute("aria-label")).toBe("播放");
    expect(document.querySelector("#ff-generation-choices strong")?.textContent).toBe("强制重新生成");
    expect(document.querySelector("#ff-generation-choices span")?.textContent).toContain("重新获取原文字幕");
    expect(document.querySelector("#ff-generation-choices p")?.textContent).toContain("模型额度");
    expect(document.querySelector("article")?.textContent).toBe("Save");
    expect(document.querySelector("body > button")?.textContent).toBe("Play");
    button.textContent = "Add note";
    await vi.waitFor(() => expect(button.textContent).toBe("添加笔记"));
    const picker = document.querySelector("select")!;
    picker.value = "en";
    picker.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(button.textContent).toBe("Add note"));
    expect(button.getAttribute("aria-label")).toBe("Play");
    expect(document.querySelector("#ff-generation-choices strong")?.textContent).toBe("Force regeneration");
    expect(set).toHaveBeenCalledWith({ uiLanguage: "en" });
  } finally {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  }
});

it("translates every caption failure and the player recovery action", async () => {
  const { captionErrors } = await import("@fluent-frame/shared/dist/captionErrors.js");
  for (const message of Object.values(captionErrors)) expect(chinese(message)).toMatch(/\p{Script=Han}/u);
  expect(chinese(captionErrors.verification)).toContain("验证");
  expect(chinese("Translate English CC with Chrome")).toContain("实时翻译");
});
