import { chinese } from "./chinese.js";

// Both the popup and the classic YouTube content script load this standalone bundle.
// Limit changes to owned interface nodes. Leave titles, captions, notes and input values intact.
const textFields = [
  "button",
  "summary",
  "label",
  "option",
  "header span",
  "small",
  ".queue-title span",
  ".queue-job-detail",
  ".subtitle-library-detail",
  ".health-line",
  "#setup-guide",
  "#notice",
  "#status",
  "#saved-summary",
  "#save-status",
  "#subtitle-library-summary",
  "#queue-summary",
  "#queue-running",
  ".ff-command-title",
  ".ff-command-meta",
  ".ff-setting-label",
  ".ff-subtitle",
  "#ff-save-video span",
  "#ff-generation-choices strong",
  "#ff-generation-choices span",
  "#ff-generation-choices p",
  "#setup > label > span",
  "#setup > p > span",
  "#ff-status",
  "#ff-live-status",
  "#pack-status",
  "#open-collection",
  "#study-message",
  "#playlist-state",
  "#playlist p",
  "#transfer-state",
  "#library-transfer p",
  "#device-description",
  "#saved-hint",
  ".study-entry a",
  "#ff-progress",
].join(",");
const attributes = ["aria-label", "placeholder", "label", "title"];
const selector = textFields + ",[aria-label],[placeholder],optgroup,button[title]";

function installLanguage(picker: HTMLSelectElement) {
  const popup = location.protocol === "chrome-extension:";
  const roots = popup
    ? [document.body]
    : ["ff-panel", "ff-video-badge", "ff-overlay", "ff-video-now"]
        .map((id) => document.getElementById(id))
        .filter((v): v is HTMLElement => !!v);
  const original = new WeakMap<Node, { english: string; translated: string }>();
  let language = "en";
  function update(node: Text | Attr) {
    const value = node.textContent ?? "";
    const old = original.get(node);
    if (language === "en") {
      if (old && value === old.translated) node.textContent = old.english;
      original.delete(node);
      return;
    }
    if (old && value === old.translated) return;
    const key = value.trim();
    if (!key) return;
    const translated = value.replace(key, () => chinese(key));
    if (translated === value) return;
    original.set(node, { english: value, translated });
    node.textContent = translated;
  }
  function render(el: Element) {
    if (el.matches(textFields)) {
      for (const child of Array.from(el.childNodes)) if (child instanceof Text) update(child);
    }
    for (const key of attributes) {
      if (key === "title" && (!el.matches("button") || el.id === "save-current")) continue;
      const attr = el.getAttributeNode(key);
      if (attr) update(attr);
    }
  }
  function scan(root: Element) {
    render(root);
    root.querySelectorAll(selector).forEach(render);
  }
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.target instanceof Element) render(record.target);
      for (const added of Array.from(record.addedNodes)) if (added instanceof Element) scan(added);
    }
  });
  function apply(value: unknown) {
    const previous = language;
    language = value === "zh-CN" ? "zh-CN" : "en";
    picker.value = language;
    observer.disconnect();
    if (popup) {
      document.documentElement.lang = language;
      if (location.hash === "#library")
        document.title = language === "en" ? "Library · FluentFrame" : "视频库 · FluentFrame";
    }
    for (const root of roots) {
      if (!popup) root.lang = language;
      if (previous !== "en" || language !== "en") scan(root);
      if (language !== "en") observer.observe(root, { childList: true, subtree: true, attributeFilter: attributes });
    }
  }
  let revision = 0;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.uiLanguage) {
      revision++;
      apply(changes.uiLanguage.newValue);
    }
  });
  picker.onchange = async () => {
    const version = ++revision;
    try {
      await chrome.storage.local.set({ uiLanguage: picker.value });
      if (version === revision) apply(picker.value);
    } catch {
      picker.value = language;
      const status = document.getElementById(popup ? "status" : "ff-status");
      if (status) status.textContent = language === "en" ? "Could not save interface language." : "无法保存界面语言。";
    }
  };
  void chrome.storage.local.get("uiLanguage").then(
    (data) => {
      if (!revision) apply(data.uiLanguage);
    },
    () => {
      if (!revision) apply("en");
    },
  );
}
const picker = document.querySelector<HTMLSelectElement>("#ff-ui-language");
if (picker) installLanguage(picker);
