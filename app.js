const $ = id => document.getElementById(id);
const samples = [
  ["We took the ", "scenic route", " home.", "我们绕了条风景优美的路回家。", "风景优美的路线", "scenic /ˈsiːnɪk/"],
  ["We arrived ", "just in time", ".", "我们刚好赶上了。", "刚好来得及", ""],
  ["I could ", "make out", " the mountains.", "我依稀能看见群山。", "勉强辨认出", ""],
];
const modes = [
  [" --browser-only", "Translate visible English CC on device. Prepare a supported Chrome language pack in the popup. No native helper required.", "在本机翻译播放器中的英文 CC。在扩展弹窗准备 Chrome 支持的语言包，无需本地助手。"],
  [" --translation-only", "Install yt-dlp first. Apple requires macOS 15+, Xcode Command Line Tools and downloaded languages. Online providers receive caption text.", "先安装 yt-dlp。Apple 翻译需要 macOS 15+、Xcode 命令行工具和已下载的语言包。在线服务会接收字幕文本。"],
  ["", "Install yt-dlp and sign in to Codex or Claude CLI. For an OpenAI-compatible API instead, use Full video and configure a model profile. Your provider may charge for processing captions.", "安装 yt-dlp 并登录 Codex 或 Claude CLI。使用兼容 OpenAI 的 API 时，选择整片翻译安装方式并配置模型。服务商处理字幕可能收费。"],
];
let index = 0, mode = 0, timer;
let zh = new URLSearchParams(location.search).get("lang") === "zh";
function showSample(delta) {
  index = (index + delta + samples.length) % samples.length;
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
function setup() {
  [...$("modes").children].forEach((button, i) => button.setAttribute("aria-pressed", String(mode === i)));
  $("details").textContent = modes[mode][zh ? 2 : 1];
  $("command").textContent = "git clone -b dev https://github.com/OctopusGarage/fluent-frame.git\ncd fluent-frame\npnpm run setup" + modes[mode][0];
  resetCopy();
}
function render() {
  document.documentElement.lang = zh ? "zh-CN" : "en";
  document.title = zh ? "FluentFrame · 在 YouTube 上学英语" : "FluentFrame · Learn English on YouTube";
  for (const el of document.querySelectorAll("[data-zh]")) {
    el.dataset.en ??= el.textContent;
    el.textContent = zh ? el.dataset.zh : el.dataset.en;
  }
  $("language").textContent = zh ? "English" : "简体中文";
  $("language").setAttribute("aria-label", zh ? "Switch to English" : "切换到简体中文");
  $("prev").setAttribute("aria-label", zh ? "上一句" : "Previous example");
  $("next").setAttribute("aria-label", zh ? "下一句" : "Next example");
  setup();
}
$("language").onclick = () => {
  zh = !zh;
  const url = new URL(location.href);
  if (zh) url.searchParams.set("lang", "zh");
  else url.searchParams.delete("lang");
  history.replaceState(null, "", url);
  render();
};
$("next").onclick = () => showSample(1);
$("prev").onclick = () => showSample(-1);
[...$("modes").children].forEach((button, i) => button.onclick = () => { mode = i; setup(); });
$("copy").onclick = async () => {
  clearTimeout(timer);
  try {
    await navigator.clipboard.writeText($("command").textContent);
    $("copy").textContent = zh ? "已复制" : "Copied";
  } catch {
    const range = document.createRange();
    range.selectNodeContents($("command"));
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    $("copy").textContent = zh ? "已选中，请手动复制" : "Selected — copy manually";
  }
  timer = setTimeout(resetCopy, 2500);
};
showSample(0);
render();
