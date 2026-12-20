const $ = id => document.getElementById(id);
const samples = [
  ["We took the ", "scenic route", " home.", "我们绕了条风景优美的路回家。", "风景优美的路线", "scenic /ˈsiːnɪk/"],
  ["We arrived ", "just in time", ".", "我们刚好赶上了。", "刚好来得及", ""],
  ["I could ", "make out", " the mountains.", "我依稀能看见群山。", "勉强辨认出", ""],
];
const base = "https://github.com/OctopusGarage/fluent-frame/releases/latest/download/";
const modes = [
  ["", "Chrome translates English CC on device. Use a supported desktop browser and language pair. Unpacked extensions need manual updates.", "Chrome 在设备上实时翻译英文 CC。请使用支持相应语言的桌面版 Chrome。解压加载的插件需要手动升级。"],
  ['file=$(mktemp) && curl -fsSL ' + base + 'install.sh -o "$file" && bash "$file" && rm "$file"', "Full setup · macOS or Linux, x64 and ARM64. Review install.sh before running in Terminal. On Mac first run brew install yt-dlp with Homebrew. Includes the extension, helper and Node.js. Linux also downloads yt-dlp. Apple needs macOS 15+ and language packs.", "完整版 · macOS 或 Linux，支持 x64 与 ARM64。请先查看 install.sh，再在终端执行。Mac 请先在终端执行 brew install yt-dlp。包含插件、助手及 Node.js，Linux 另下载 yt-dlp。Apple 翻译需要 macOS 15+ 和语言包。"],
  ['$file = Join-Path $env:TEMP ("ff-" + [guid]::NewGuid() + ".ps1"); Invoke-WebRequest -UseBasicParsing ' + base + 'install.ps1 -OutFile $file -ErrorAction Stop; & $file', "Full setup · Windows x64. Review install.ps1 before running in PowerShell. Downloads Node.js and yt-dlp. If scripts are blocked, use the ZIP version.", "完整版 · Windows x64。请先查看 install.ps1，再在 PowerShell 执行。会下载 Node.js 与 yt-dlp。若系统禁止运行脚本，请使用轻量版。"],
];
let index = 0, mode = 0;
const zh = document.documentElement.lang === "zh-CN";
const params = new URLSearchParams(location.search);
if (!zh && params.get("lang") === "zh") location.replace("zh.html" + location.hash);
const instructions = $("folder").textContent;
function linkLanguage() {
  const url = new URL(zh ? "index.html" : "zh.html", location.href);
  if (zh && url.protocol !== "file:") url.pathname = url.pathname.slice(0, -"index.html".length);
  if (mode) url.searchParams.set("mode", mode);
  if (index) url.searchParams.set("sample", index);
  url.hash = location.hash;
  $("language").href = url.href;
}
window.addEventListener("hashchange", linkLanguage);
mode = [1, 2].includes(Number(params.get("mode"))) ? Number(params.get("mode")) : 0;
index = [1, 2].includes(Number(params.get("sample"))) ? Number(params.get("sample")) : 0;
function showSample(delta) {
  index = (index + delta + samples.length) % samples.length;
  linkLanguage();
  const [before, phrase, after, translation, gloss, ipa] = samples[index];
  const mark = document.createElement("mark");
  mark.textContent = phrase;
  $("line").replaceChildren(before, mark, after);
  $("translation").textContent = translation;
  $("phrase").textContent = phrase;
  $("gloss").textContent = gloss;
  $("ipa").textContent = ipa;
  $("count").textContent = (index + 1) + " / " + samples.length;
}
function resetCopy() {
  $("copy").textContent = zh ? "复制命令" : "Copy commands";
}
const platform = navigator.userAgentData?.platform || navigator.platform;
const system = /Win/i.test(platform) ? "Windows" : /Mac/i.test(platform) ? "macOS" : /Linux/i.test(platform) ? "Linux" : "";
$("recommend").onclick = () => { mode = system === "Windows" ? 2 : 1; setup(); };
function setup() {
  linkLanguage();
  [...$("modes").children].forEach((button, i) => button.setAttribute("aria-pressed", String(mode === i)));
  $("details").textContent = modes[mode][zh ? 2 : 1];
  $("recommend").hidden = Boolean(mode || !system || /Android|iPhone|iPad/.test(navigator.userAgent));
  $("recommend").textContent = zh ? "安装 " + system + " 完整版 →" : "Get the " + system + " helper →";
  $("terminal").hidden = !mode;
  $("review").href = "https://github.com/OctopusGarage/fluent-frame/blob/main/distribution/install." + (mode === 2 ? "ps1" : "sh");
  $("command").textContent = modes[mode][0];
  const folder = $("folder");
  folder.textContent = mode ? (zh ? "点击「加载已解压的扩展程序」，选择安装器输出的文件夹 " : "Click Load unpacked and select the installer’s folder ") + (mode === 2 ? "%USERPROFILE%\\.fluent-frame\\release\\extension" : "~/.fluent-frame/release/extension") : instructions;
  resetCopy();
}
$("next").onclick = () => showSample(1);
$("prev").onclick = () => showSample(-1);
[...$("modes").children].forEach((button, i) => button.onclick = () => { mode = i; setup(); });
for (const button of document.querySelectorAll("[data-copy]")) {
  const source = $(button.dataset.copy);
  const label = button.textContent;
  let timer;
  button.onclick = async () => {
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(source.textContent);
      button.textContent = zh ? "已复制" : "Copied";
    } catch {
      const details = source.closest("details");
      if (details) details.open = true;
      const range = document.createRange();
      range.selectNodeContents(source);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      button.textContent = zh ? "已选中，请手动复制" : "Selected — copy manually";
    }
    timer = setTimeout(() => { button.textContent = label; }, 2500);
  };
}
showSample(0);
setup();
