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
  el("latest").textContent = "";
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
render();

el("update").onclick = async () => {
  el("update").disabled = true;
  try {
    const response = await fetch("https://api.github.com/repos/OctopusGarage/fluent-frame/releases/latest", {
      credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(8000),
    });
    const version = (await response.json()).tag_name;
    if (!response.ok || !/^v\d+\.\d+\.\d+$/.test(version)) throw Error();
    const newer = version.slice(1).localeCompare(chrome.runtime.getManifest().version, "en", {numeric:true}) > 0;
    el("latest").textContent = newer ? (zh ? "发现新版本 " : "Update available ") + version
      : (zh ? "已是最新版本" : "Up to date");
  } catch {
    el("latest").textContent = zh ? "请在 GitHub 查看发行版本。" : "Check releases on GitHub.";
  } finally { el("update").disabled = false; }
};
