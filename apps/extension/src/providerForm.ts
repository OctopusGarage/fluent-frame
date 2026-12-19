import { readTranslationPreference } from "./translationPreference.js";
import { parseTranslation, type Translation } from "@fluent-frame/shared";
import type { TranslatorWindow } from "./browserTranslator.js";

export async function bindProviders(status: (text: string) => void) {
  const select = (id: string) => document.getElementById(id) as HTMLSelectElement;
  const engine = select("engine"),
    target = select("target"),
    mode = select("mode");
  const profile = document.getElementById("profile") as HTMLInputElement;
  const enhance = document.getElementById("enhance") as HTMLInputElement;
  const prepare = document.getElementById("prepare") as HTMLButtonElement;
  const notice = document.getElementById("notice")!;
  let saved: Translation | undefined;
  let invalid = false;
  try {
    saved = await readTranslationPreference();
  } catch {
    invalid = true;
    status("Invalid settings. Choose a provider and apply again.");
  }
  engine.value = saved?.engine ?? "";
  target.value = saved?.target ?? "zh-Hans";
  mode.value = saved?.mode ?? "quick";
  profile.value = saved?.profile ?? "default";
  enhance.checked = saved?.enhance ?? false;
  function sync() {
    const api = engine.value === "api",
      cli = ["", "codex", "claude"].includes(engine.value);
    mode.disabled = !api;
    if (!api) mode.value = cli ? "learn" : "quick";
    profile.parentElement!.hidden = !api;
    enhance.parentElement!.hidden = mode.value !== "quick";
    if (mode.value !== "quick") enhance.checked = false;
    target.disabled = mode.value === "learn" || enhance.checked;
    if (target.disabled) target.value = "zh-Hans";
    prepare.hidden = engine.value !== "chrome";
    const descriptions: Record<string, string> = {
      chrome: "On-device • Turn on English CC. No native host needed for live translation.",
      apple: "On-device • macOS 15+, Command Line Tools and downloaded languages.",
      google: "Sends captions to Google’s unofficial online endpoint. It may be rate limited.",
      cloud: "Sends captions to Google Cloud Translation. Charges may apply.",
      api: "Sends captions to the named model endpoint in the host config. Charges may apply.",
    };
    notice.textContent =
      (descriptions[engine.value] ?? "Sends captions to the selected learning CLI.") +
      (enhance.checked ? " Also sends the full video captions to your configured learning CLI." : "");
  }
  engine.addEventListener("change", () => {
    enhance.checked = false;
    mode.value = "quick";
  });
  for (const element of [engine, mode, enhance]) element.addEventListener("change", sync);
  sync();
  prepare.onclick = async () => {
    try {
      const api = (window as TranslatorWindow).Translator;
      if (!api) throw Error("Chrome Translator API unavailable.");
      const pair = { sourceLanguage: "en", targetLanguage: target.value };
      if ((await api.availability(pair)) === "unavailable") throw Error("Language pair unavailable.");
      notice.textContent = "Preparing language pack. Keep this popup open…";
      (await api.create(pair)).destroy();
      notice.textContent = "Language pack ready.";
    } catch (error) {
      notice.textContent = String(error);
    }
  };
  document.getElementById("apply-provider")!.onclick = async () => {
    try {
      if (!engine.value) await chrome.storage.local.set({ translation: null });
      else
        await chrome.storage.local.set({
          translation: parseTranslation({
            engine: engine.value,
            target: target.value,
            mode: mode.value,
            profile: engine.value === "api" ? profile.value.trim() : "default",
            enhance: enhance.checked,
          }),
        });
      location.reload();
    } catch (error) {
      notice.textContent = String(error);
    }
  };
  if (invalid) return false;
  if (saved?.engine === "chrome") {
    for (const id of ["refresh-health", "enqueue-current", "enqueue-url-form", "queue-card", "subtitle-library-card"])
      document.getElementById(id)!.hidden = true;
    document.getElementById("native-host")!.parentElement!.hidden = true;
    document.getElementById("generate")!.textContent = "Start / stop live translation";
    status("Enable English CC on YouTube, then start translation.");
    return false;
  }
  if (saved && !saved.enhance && !["codex", "claude"].includes(saved.engine))
    document.getElementById("agent")!.hidden = true;
  return true;
}
