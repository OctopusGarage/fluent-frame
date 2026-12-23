import { translationPreference } from "./translationPreference.js";
import { parseTranslation, type Translation } from "@fluent-frame/shared";
import type { TranslatorWindow } from "./browserTranslator.js";

export async function bindProviders(status: (text: string) => void) {
  const select = (id: string) => document.getElementById(id) as HTMLSelectElement;
  const engine = select("engine"),
    target = select("target"),
    mode = select("mode");
  const profile = document.getElementById("profile") as HTMLInputElement;
  const refinement = document.getElementById("refinement-profile") as HTMLInputElement;
  const learning = document.getElementById("learning-profile") as HTMLInputElement;
  const enhance = document.getElementById("enhance") as HTMLInputElement;
  const prepare = document.getElementById("prepare") as HTMLButtonElement;
  const notice = document.getElementById("notice")!;
  let saved: Translation | undefined;
  let invalid = false;
  try {
    const { translation, sportsLookup } = await chrome.storage.local.get(["translation", "sportsLookup"]);
    const sports = document.querySelector<HTMLInputElement>("#sports-lookup")!;
    sports.checked = sportsLookup === true;
    sports.disabled = false;
    sports.onchange = async () => {
      sports.disabled = true;
      try {
        await chrome.storage.local.set({ sportsLookup: sports.checked });
      } catch {
        sports.checked = !sports.checked;
        status("Cannot save sports settings");
      } finally {
        sports.disabled = false;
      }
    };
    saved = translationPreference(translation);
  } catch {
    invalid = true;
    status("Invalid settings. Choose a provider and apply again.");
  }
  engine.value =
    saved?.engine === "api" && saved.profile === "magpie" && saved.mode === "learn" ? "magpie" : (saved?.engine ?? "");
  target.value = saved?.target ?? "zh-Hans";
  mode.value = saved?.mode ?? "quick";
  profile.value = saved?.profile ?? "default";
  refinement.value = saved?.refinementProfile ?? "";
  learning.value = saved?.learningProfile ?? "";
  enhance.checked = saved?.enhance ?? false;
  let freeTarget = target.value;
  const goals = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-goal]"));
  const pack = document.getElementById("pack-status")!;
  target.addEventListener("change", () => {
    freeTarget = target.value;
    pack.textContent = "";
  });
  for (const button of goals)
    button.onclick = () => {
      const goal = button.dataset.goal;
      const next = goal === "live" ? "chrome" : goal === "learn" ? "magpie" : "apple";
      if (button.getAttribute("aria-pressed") !== "true") {
        engine.value = next;
        engine.dispatchEvent(new Event("change", { bubbles: true }));
      }
      engine.focus();
    };
  function sync() {
    pack.textContent = "";
    const api = engine.value === "api",
      cli = ["", "codex", "claude", "magpie"].includes(engine.value);
    mode.disabled = !api;
    mode.parentElement!.hidden = !api;
    target.parentElement!.classList.toggle("wide", !api);
    if (!api) mode.value = cli ? "learn" : "quick";
    profile.parentElement!.hidden = !api;
    enhance.parentElement!.hidden = mode.value === "learn";
    if (mode.value === "learn") enhance.checked = false;
    refinement.parentElement!.hidden = engine.value !== "chrome" || !enhance.checked;
    learning.parentElement!.hidden = !enhance.checked;
    target.disabled = mode.value === "learn" || enhance.checked;
    target.value = target.disabled ? "zh-Hans" : freeTarget;
    const goal = engine.value === "chrome" ? "live" : mode.value === "learn" ? "learn" : "full";
    for (const button of goals) button.setAttribute("aria-pressed", String(button.dataset.goal === goal));
    prepare.hidden = engine.value !== "chrome";
    const descriptions: Record<string, string> = {
      chrome: "Turn on English CC in YouTube. Translation runs on this device.",
      apple: "On-device • macOS 15+, Command Line Tools and downloaded languages.",
      google: "Sends captions to Google’s unofficial online endpoint. It may be rate limited.",
      cloud: "Sends captions to Google Cloud Translation. Charges may apply.",
      magpie: "Sends English captions to ChatGPT through the host’s magpie profile. Uses your ChatGPT allowance.",
      api: "Sends captions to the named model endpoint in the host config. Charges may apply.",
    };
    if (api && enhance.checked && learning.value.trim()) {
      notice.textContent = "Full video captions go to the translation and learning APIs. Charges may apply.";
      return;
    }
    if (enhance.checked && learning.value.trim() && !refinement.parentElement!.hidden && refinement.value.trim()) {
      notice.textContent =
        "Enable English CC for live translation. Full video captions go to both the correction API and the learning API. Charges may apply.";
      return;
    }
    notice.textContent =
      (descriptions[engine.value] ?? "Sends captions to the selected learning CLI.") +
      (!refinement.parentElement!.hidden && refinement.value.trim()
        ? " Full captions also go to the correction API. Charges may apply."
        : "") +
      (enhance.checked
        ? learning.value.trim()
          ? " Sends full video captions to the learning API. Charges may apply."
          : " Also sends the full video captions to your configured learning CLI."
        : "");
  }
  refinement.addEventListener("input", sync);
  learning.addEventListener("input", sync);
  engine.addEventListener("change", () => {
    enhance.checked = false;
    mode.value = "quick";
  });
  for (const element of [engine, mode, enhance]) element.addEventListener("change", sync);
  sync();
  const form = document.getElementById("providers") as HTMLFieldSetElement;
  const generate = document.getElementById("generate") as HTMLButtonElement;
  const apply = document.getElementById("apply-provider") as HTMLButtonElement;
  const signature = () =>
    JSON.stringify([
      engine.value,
      target.value,
      mode.value,
      engine.value === "api" ? profile.value.trim() : "",
      refinement.parentElement!.hidden ? "" : refinement.value.trim(),
      enhance.checked,
      enhance.checked ? learning.value.trim() : "",
    ]);
  const initial = signature();
  function reflectChanges() {
    const dirty = invalid || signature() !== initial;
    apply.hidden = !dirty;
    document.getElementById("discard")!.hidden = !dirty || invalid;
    generate.hidden = dirty;
    document.getElementById("views")!.hidden = false;
    document.body.toggleAttribute("data-editing", dirty);
    document.getElementById("setup")!.hidden = dirty || (saved?.engine === "chrome" && !saved.enhance);
    document.getElementById("status")!.hidden = dirty && !invalid;
  }
  form.disabled = false;
  generate.disabled = false;
  form.addEventListener("input", reflectChanges);
  form.addEventListener("change", reflectChanges);
  reflectChanges();
  prepare.onclick = async () => {
    prepare.disabled = true;
    const language = target.value;
    try {
      const api = (window as TranslatorWindow).Translator;
      if (!api) throw Error("Chrome Translator API unavailable.");
      const pair = { sourceLanguage: "en", targetLanguage: target.value };
      if ((await api.availability(pair)) === "unavailable") throw Error("Language pair unavailable.");
      pack.textContent = "Preparing language pack. Keep this popup open…";
      (await api.create(pair)).destroy();
      if (engine.value === "chrome" && language === target.value) pack.textContent = "Language pack ready.";
    } catch (error) {
      if (engine.value === "chrome" && language === target.value)
        pack.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      prepare.disabled = false;
    }
  };
  document.getElementById("discard")!.onclick = () => location.reload();
  apply.onclick = async () => {
    apply.disabled = true;
    try {
      if (!engine.value) await chrome.storage.local.set({ translation: null });
      else
        await chrome.storage.local.set({
          translation: parseTranslation({
            engine: engine.value === "magpie" ? "api" : engine.value,
            target: target.value,
            mode: mode.value,
            profile: engine.value === "magpie" ? "magpie" : engine.value === "api" ? profile.value.trim() : "default",
            enhance: enhance.checked,
            ...(!refinement.parentElement!.hidden && refinement.value.trim()
              ? { refinementProfile: refinement.value.trim() }
              : {}),
            ...(enhance.checked && learning.value.trim() ? { learningProfile: learning.value.trim() } : {}),
          }),
        });
      location.reload();
    } catch (error) {
      pack.textContent = error instanceof Error ? error.message : String(error);
      apply.disabled = false;
    }
  };
  if (invalid) return false;
  if (saved?.engine === "chrome") {
    for (const id of ["refresh-health", "enqueue-current", "enqueue-url-form", "queue-card"])
      document.getElementById(id)!.hidden = true;
    if (!saved.enhance) document.getElementById("native-host")!.parentElement!.hidden = true;
    if (saved.learningProfile) document.getElementById("agent")!.hidden = true;
    document.body.toggleAttribute("data-layered", saved.enhance);
    document.getElementById("generate")!.textContent = "Start live translation";
    status("");
    return false;
  }
  if (saved && (!saved.enhance || saved.learningProfile) && !["codex", "claude"].includes(saved.engine)) {
    document.getElementById("agent")!.hidden = true;
    if (saved.mode !== "learn") generate.textContent = "Translate this video";
  }
  return true;
}
