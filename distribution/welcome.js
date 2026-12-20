import { check, current, newer } from "./updates.js";
const el = id => document.getElementById(id);
let zh = navigator.language.startsWith("zh");
el("version").textContent = chrome.runtime.getManifest().version;
function render() {
  document.documentElement.lang = zh ? "zh-CN" : "en";
  for (const node of document.querySelectorAll("[data-zh]")) {
    node.dataset.en ??= node.textContent;
    node.textContent = zh ? node.dataset.zh : node.dataset.en;
  }
  el("lang").textContent = zh ? "English" : "简体中文";
  el("result").textContent = "";
  show();
  el("install").href = "https://octopusgarage.github.io/fluent-frame/" + (zh ? "?lang=zh" : "") + "#install";
}
el("lang").onclick = () => { zh = !zh; render(); };
el("check").onclick = async () => {
  el("check").disabled = true;
  try {
    const response = await chrome.runtime.sendMessage({ type: "healthCheck" });
    if (!response?.health?.checks) throw Error();
    el("result").textContent = Object.entries(response.health.checks)
      .map(([k, v]) => k + (v ? " ✓" : " —")).join(" · ");
  } catch {
    el("result").textContent = zh ? "未连接助手，实时字幕仍可用。" : "Helper unavailable. Live captions still work.";
  } finally { el("check").disabled = false; }
};
const managed = document.documentElement.hasAttribute("data-managed");
const windows = (await chrome.runtime.getPlatformInfo()).os === "win";
const prefs = await chrome.storage.local.get(["checkDaily", "releaseNotice"]);
el("daily").checked = Boolean(prefs.checkDaily);
el("daily").onchange = () => chrome.storage.local.set({ checkDaily: el("daily").checked });
let version = prefs.releaseNotice?.version;
let status = new URLSearchParams(location.search).get("updated") === current ? "done" : "";
const messages = {
  done: ["Updated. Refresh your YouTube tabs.", "已更新，请刷新已打开的 YouTube 页面。"],
  checking: ["Checking GitHub…", "正在检查 GitHub…"],
  current: ["Up to date", "已是最新版本"],
  error: ["Cannot check GitHub. Try again later.", "暂时无法检查 GitHub，请稍后重试。"],
  loading: ["Downloading and verifying. Keep this tab open…", "正在下载并校验，请保持此页面打开…"],
  busy: ["Finish active jobs and retry.", "请等待正在运行的字幕任务结束后再试。"],
  failed: ["Update incomplete. Check the helper and retry or use the installer.", "更新未完成，请检查助手后重试，或使用官网安装命令。"],
  reload: ["Reloading… Refresh open YouTube tabs.", "正在重新加载，请刷新已打开的 YouTube 页面。"],
};
function show() {
  const available = newer(version);
  const pending = status === "checking" || status === "loading" || status === "reload";
  el("latest").textContent = messages[status]?.[zh ? 1 : 0] ??
    (available ? (zh ? "发现新版本 " : "Update available ") + version : "");
  el("actions").hidden = !available || pending;
  el("update").disabled = pending;
  el("check").disabled = pending;
  el("apply").hidden = !managed || windows;
  el("zip").hidden = managed;
  el("copy").hidden = el("command").hidden = !managed || !windows;
  el("command").textContent = '& "$HOME\\.fluent-frame\\release\\fluentframe.ps1" update';
  el("help").textContent = !managed
    ? (zh ? "解压并替换原目录内容，在扩展管理页点重新加载。不要移除扩展。" : "Extract over the original folder and click Reload in Extensions. Keep the extension installed.")
    : windows ? (zh ? "在 PowerShell 中运行命令，然后在扩展管理页点重新加载。" : "Run in PowerShell, then click Reload in Extensions.")
    : (zh ? "保持 Chrome 开发者模式开启。将从 GitHub 安装完整版，重新加载会暂停实时翻译。完成后刷新 YouTube。" : "Keep Chrome Developer mode enabled. Installs the GitHub release and pauses live translation. Refresh YouTube afterwards.");
}
el("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(el("command").textContent);
    el("latest").textContent = zh ? "已复制命令" : "Command copied";
  } catch { el("command").focus(); }
};
el("update").onclick = async () => {
  status = "checking";
  show();
  try {
    version = await check(true);
    status = newer(version) ? "" : "current";
  } catch { status = "error"; }
  show();
};
el("apply").onclick = async () => {
  if (!managed || windows || !newer(version)) return;
  status = "loading";
  show();
  try {
    const reply = await chrome.runtime.sendNativeMessage("com.octopusgarage.fluent_frame", { type: "updateRelease", target: version });
    if (reply?.status === "reload" && reply.version === version) {
      status = "reload";
      show();
      const tab = await chrome.tabs.getCurrent();
      await chrome.storage.local.set({ pendingReload: { tabId: tab?.id, version, time: Date.now() } });
      chrome.runtime.reload();
      return;
    }
    status = reply?.status === "busy" ? "busy" : "failed";
  } catch { status = "failed"; }
  show();
};
render();
if (status === "done") el("check").click();
