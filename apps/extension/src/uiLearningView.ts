import { videoNotes } from "./videoNotes.js";
import { requestedWords, enrich } from "./studyPronunciation.js";
import { consistentLevels, groupCards, senseKey } from "./learningGroups.js";
import { learningExample } from "@fluent-frame/shared/dist/learningSpan.js";
import { withoutSoundCards } from "@fluent-frame/shared/dist/soundLabels.js";
import type { LearningSubtitleResult, PhraseExplanation, SubtitleCue } from "@fluent-frame/shared";
import type { PersonalNotesController } from "./personalNotesController.js";
import { renderLearningEventCard, renderVideoNowCard } from "./uiRenderers.js";
import {
  indexLearningEvents,
  selectCaptionWindow,
  selectLearningEventWindow,
  unique,
  VISIBLE_SENTENCE_COUNT,
} from "./uiState.js";

export type UiLearningView = {
  hasResult(): boolean;
  activeWindowKey(): string;
  setActiveWindowKey(value: string): void;
  clear(message?: string): void;
  setResult(result: LearningSubtitleResult, message?: string): void;
  sync(currentMs: number): void;
  renderCueWindowEmpty(): void;
};

export type UiLearningViewDeps = {
  doc: Document;
  root: HTMLElement;
  byId<T extends HTMLElement>(id: string): T;
  notesController: PersonalNotesController;
  onJumpToMs?: (startMs: number) => void;
  writeClipboard(text: string): Promise<void>;
  setStatus(message: string): void;
  setProgress(message?: string): void;
  applySubtitleLanguageMode(): void;
};

export function createUiLearningView(deps: UiLearningViewDeps): UiLearningView {
  let result: LearningSubtitleResult | undefined;
  let sourceCues: SubtitleCue[] = [];
  let activeWindowKey = "";
  let events = indexLearningEvents(undefined);
  const cueIndex = new Map<number, number>();
  const examples = new Map<string, SubtitleCue>();
  function example(phrase: PhraseExplanation) {
    const cached = examples.get(phrase.id);
    if (cached) return cached;
    const index = cueIndex.get(phrase.cueId);
    if (index === undefined) return;
    let cue = learningExample(sourceCues, index, phrase.phrase) ?? sourceCues[index];
    // An ASR cut after "wasn't" can invert the apparent meaning of the example.
    const prev = sourceCues[index - 1];
    if (cue && prev && cue.startMs === sourceCues[index]?.startMs &&
        prev.id + 1 === cue.id && prev.startMs < cue.startMs && cue.startMs - prev.endMs <= 1000 &&
        /(?:\bnot|\bnever|n['’]t)\s*$/i.test(prev.english) && /^[a-z]/.test(cue.english.trim())) {
      cue = { ...cue, startMs: prev.startMs, english: prev.english.trimEnd() + " " + cue.english.trimStart(),
        chinese: prev.chinese + cue.chinese };
    }
    if (cue) examples.set(phrase.id, cue);
    return cue;
  }
  const pageSize = 40;
  let historyLimit = pageSize;
  let historySignature = "";
  const storage = typeof chrome !== "undefined" ? chrome.storage : undefined;
  const mastered = new Set<string>();
  const keyFor = (video: string, phrase: PhraseExplanation) =>
    "mastered:" + video + ":" + senseKey(phrase);
  const level = deps.byId<HTMLSelectElement>("ff-level");
  const fill = deps.byId<HTMLInputElement>("ff-fill-ipa");
  let dictionary = new Map<string,string>();
  let busy = false;
  async function updateDictionary() {
    fill.disabled = !showIpa.checked;
    if (!allCards || !showIpa.checked || busy || !globalThis.chrome?.runtime?.sendMessage) return;
    const current = dictionary;
    const words = [...requestedWords(allCards.phrases, fill.checked)].filter(w => !current.has(w)).slice(0,1024);
    if (!words.length) return;
    busy = true;
    try {
      const values = await chrome.runtime.sendMessage({ type: "lookupPronunciations", words });
      if (dictionary !== current) return;
      if (!Array.isArray(values) || values.length !== words.length) throw Error();
      words.forEach((word, i) => current.set(word, values[i]));
      busy = false;
      if (showIpa.checked && result) {
        // A dictionary response may verify everything without changing a single
        // card. Keep focus, expanded timestamps and scroll position in that case.
        const previous = result.phrases;
        filterCards();
        const changed = result.phrases.some((p, i) =>
          p.pronunciation?.ipa !== previous[i]?.pronunciation?.ipa ||
          p.pronunciation?.word !== previous[i]?.pronunciation?.word);
        if (changed) {
          renderPhraseList(result);
          renderCurrentLearningEvents(currentTime);
        }
      }
    } catch {
      if (dictionary !== current) return;
      busy = false;
      if (fill.checked) deps.setStatus("Offline dictionary unavailable.");
    }
  }
  const showIpa = deps.byId<HTMLInputElement>("ff-ipa");
  const hideKnown = deps.byId<HTMLInputElement>("ff-hide-known");
  const filters = deps.byId("ff-filters");
  const download = deps.byId<HTMLButtonElement>("ff-export-notes");
  download.onclick = () => {
    if (!result?.phrases.length) return;
    try {
      const text = videoNotes(result, example, {
        title: deps.doc.querySelector("ytd-watch-metadata h1")?.textContent ?? "",
        zh: deps.byId("ff-panel").lang === "zh-CN",
        ipa: showIpa.checked,
      });
      const link = deps.doc.createElement("a");
      link.download = "FluentFrame-" + result.videoId + ".md";
      const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
      try {
        link.href = url;
        link.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      deps.setStatus("Could not export notes.");
    }
  };
  let currentTime = 0;
  let allCards: LearningSubtitleResult | undefined;
  let preferenceVersion = 0;
  function applyPreferences(value: unknown) {
    const prefs = value as { level?: string; hideKnown?: boolean; showIpa?: boolean; fillIpa?: boolean } | undefined;
    level.value = prefs?.level === "advanced" || prefs?.level === "basic" ? prefs.level : "useful";
    fill.checked = prefs?.fillIpa === true;
    showIpa.checked = prefs?.showIpa !== false;
    hideKnown.checked = prefs?.hideKnown === true;
    historyLimit = pageSize;
  }
  function filterCards() {
    if (!allCards) return;
    const { videoId, phrases } = allCards;
    const visible = phrases.filter(p =>
      (level.value === "basic" || p.difficulty === "advanced" ||
        (level.value === "useful" && p.difficulty !== "basic")) &&
      !(hideKnown.checked && mastered.has(keyFor(videoId,p))));
    result = { ...allCards, phrases: dictionary.size && showIpa.checked
      ? visible.map(p => enrich(p, dictionary, fill.checked)) : visible };
    void updateDictionary();
    events = indexLearningEvents(result);
    filters.hidden = !phrases.length;
    download.disabled = !visible.length;
    deps.byId("ff-study").dataset.filtered = String(phrases.length > 0 && !visible.length);
  }
  function savePreferences() {
    preferenceVersion++;
    historyLimit = pageSize;
    refreshHistory();
    if (storage?.local) void storage.local.set({ learningFilters: {level:level.value, hideKnown:hideKnown.checked, showIpa:showIpa.checked, fillIpa:fill.checked} })
      .catch(() => deps.setStatus("Could not save learning preferences."));
  }
  level.onchange = hideKnown.onchange = showIpa.onchange = fill.onchange = savePreferences;
  let readVersion = 0;
  function loadMastery(video: string) {
    dictionary = new Map();
    busy = false;
    const version = ++readVersion;
    const prefsVersion = preferenceVersion;
    mastered.clear();
    if (!storage?.local) return;
    const selected = storage.local.getKeys
      ? storage.local.getKeys().then(keys=>storage.local.get(["learningFilters",...keys.filter(k=>k.startsWith("mastered:"+video+":"))]))
      : storage.local.get(null);
    void selected.then(
      (data) => {
        if (version !== readVersion || result?.videoId !== video) return;
        for (const key in data) if (key.startsWith("mastered:" + video + ":")) mastered.add(key);
        if (prefsVersion === preferenceVersion && data.learningFilters) applyPreferences(data.learningFilters);
        if (mastered.size || data.learningFilters) refreshHistory();
      },
      () => {
        if (version === readVersion) deps.setStatus("Could not load study records.");
      },
    );
  }
  function refreshHistory() {
    historySignature = "";
    filterCards();
    if (result) {
      renderPhraseList(result);
      renderCurrentLearningEvents(currentTime);
      activeWindowKey = "";
    }
  }
  storage?.onChanged?.addListener((changes, area) => {
    if (area !== "local" || !result) return;
    let changed = false;
    if (changes.learningFilters) {
      preferenceVersion++;
      applyPreferences(changes.learningFilters.newValue);
      changed = true;
    }
    for (const [key, change] of Object.entries(changes)) {
      if (!key.startsWith("mastered:" + result.videoId + ":")) continue;
      if (change.newValue) mastered.add(key);
      else mastered.delete(key);
      changed = true;
    }
    if (changed) refreshHistory();
  });

  const representatives = new Map<string, string>();
  function markActivePhrases(activeIds: string[]): void {
    const active = new Set(activeIds.map(id => representatives.get(id) ?? id));
    deps.root.querySelectorAll<HTMLElement>(".ff-phrase-item").forEach((item) => {
      const isActive = Boolean(item.dataset.phraseId && active.has(item.dataset.phraseId));
      item.dataset.active = String(isActive);
    });
  }

  function renderCueWindow(cues: SubtitleCue[], overlayCue: SubtitleCue | undefined = cues[0]): void {
    deps.byId("ff-english").textContent = overlayCue?.english ?? "";
    deps.byId("ff-chinese").textContent = overlayCue?.chinese ?? "";
    deps.root.dataset.subtitleActive = String(Boolean(overlayCue?.english || overlayCue?.chinese));
    if (!result) {
      return;
    }
    const activePhraseIds = unique(cues.flatMap((cue) => cue.phraseIds));
    markActivePhrases(activePhraseIds);
  }

  function learningEventWindow(currentMs: number): PhraseExplanation[] {
    return selectLearningEventWindow(result, currentMs, events, level.value === "advanced");
  }

  function renderLearningEvent(phrase: PhraseExplanation, variant: "current" | "history", known = false): HTMLElement {
    const cue = example(phrase);
    const videoId = result!.videoId;
    const key = keyFor(videoId, phrase);
    return renderLearningEventCard(deps.doc, {
      phrase,
      variant,
      known,
      cue,
      onJump: (startMs) => {
        deps.onJumpToMs?.(startMs);
      },
      onSave: (cueToSave, phraseToSave) => {
        if (result) {
          void deps.notesController.add({ videoId: result.videoId, cue: cueToSave, phrase: phraseToSave });
        }
      },
      onCopy: (text) => {
        void deps.writeClipboard(text).then(
          () => {
            deps.setStatus("Phrase copied");
          },
          () => deps.setStatus("Could not copy phrase."),
        );
      },
      onKnownChange: (message) => {
        const done = message === "Known";
        if (done) mastered.add(key);
        else mastered.delete(key);
        if (hideKnown.checked) refreshHistory();
        if (!storage?.local) return;
        const entry = {
          videoId, phrase:phrase.phrase,meaningZh:phrase.meaningZh,startMs:cue?.startMs ?? 0,
          sentenceEnglish:cue?.english ?? "",savedAt:new Date().toISOString()
        };
        const suffix = key.slice("mastered:".length);
        const save = (async () => {
          await storage.local.set({
            ["study:"+suffix]:entry,
            ["reviewed:"+suffix]:Date.now(),
            ["due:"+suffix]:0,
            ...(done ? {[key]:entry}:{}),
          });
          if (!done) await storage.local.remove(key);
        })();
        void save.catch(() => {
          if (result?.videoId !== videoId) return;
          if (done) mastered.delete(key);
          else mastered.add(key);
          refreshHistory();
          deps.setStatus("Could not save study record.");
        });
      },
    });
  }

  function renderVideoNowEvents(phrases: PhraseExplanation[]): void {
    const videoNow = deps.byId("ff-video-now");
    if (phrases.length === 0) {
      videoNow.querySelector(".ff-now-cards")!.replaceChildren();
      videoNow.hidden = true;
      return;
    }
    videoNow.hidden = deps.root.dataset.nowPaneHidden === "true";
    videoNow.querySelector(".ff-now-cards")!.replaceChildren(...phrases.map((phrase) => renderVideoNowCard(deps.doc, phrase)));
    deps.applySubtitleLanguageMode();
  }

  function renderCurrentLearningEvents(currentMs: number): void {
    const phrases = learningEventWindow(currentMs);
    deps.byId("ff-current-phrase").replaceChildren(...phrases.map((phrase) => renderLearningEvent(phrase, "current")));
    renderVideoNowEvents(phrases);
    markActivePhrases(phrases.map((phrase) => phrase.id));
  }

  function renderPhraseList(nextResult: LearningSubtitleResult): void {
    const groups = groupCards(nextResult.phrases);
    const visible = groups.slice(0, historyLimit);
    representatives.clear();
    for (const group of visible) {
      for (const p of group) representatives.set(p.id, group[0]!.id);
    }
    const more = visible.length < groups.length;
    const signature = JSON.stringify([nextResult.videoId, more, visible.map(group => group.map(p => [p, example(p)]))]);
    if (signature === historySignature) return;
    historySignature = signature;
    const list = deps.byId("ff-phrase-list");
    list.replaceChildren(
      ...visible.map(group => {
        const phrase = group[0]!;
        const item = renderLearningEvent(phrase, "history", mastered.has(keyFor(nextResult.videoId, phrase)));
        if (group.length < 2) return item;
        const times = new Set(group.map(p => example(p)?.startMs));
        if (times.size < 2) return item;
        const details = deps.doc.createElement("details");
        details.className = "ff-occurrences";
        const summary = deps.doc.createElement("summary");
        summary.textContent = "Jump to occurrences";
        details.append(summary);
        for (const ms of times) {
          if (ms === undefined) continue;
          const button = deps.doc.createElement("button");
          button.type = "button";
          button.textContent = Math.floor(ms / 60000) + ":" + String(Math.floor(ms / 1000) % 60).padStart(2, "0");
          button.onclick = () => deps.onJumpToMs?.(ms);
          details.append(button);
        }
        item.append(details);
        return item;
      }),
    );
    if (more) {
      const button = deps.doc.createElement("button");
      button.type = "button";
      button.textContent = "Show more phrases";
      button.onclick = () => {
        if (!result) return;
        const start = historyLimit;
        historyLimit += pageSize;
        renderPhraseList(result);
        list.children[start]?.querySelector("button")?.focus();
      };
      list.append(button);
    }
  }

  return {
    hasResult() {
      return Boolean(result);
    },
    activeWindowKey() {
      return activeWindowKey;
    },
    setActiveWindowKey(value) {
      activeWindowKey = value;
    },
    clear(message = "Ready") {
      events = [];
      representatives.clear();
      examples.clear();
      cueIndex.clear();
      historySignature = "";
      historyLimit = pageSize;
      readVersion++;
      dictionary = new Map();
      busy = false;
      allCards = result = undefined;
      deps.byId("ff-sports-source").hidden = true;
      filters.hidden = true;
      download.disabled = true;
      deps.byId("ff-study").dataset.filtered = "false";
      sourceCues = [];
      activeWindowKey = "";
      deps.root.dataset.hasResult = "false";
      deps.byId("ff-panel").dataset.hasResult = "false";
      renderCueWindow([]);
      deps.byId("ff-current-phrase").replaceChildren();
      deps.byId("ff-video-now").querySelector(".ff-now-cards")!.replaceChildren();
      deps.byId("ff-video-now").hidden = true;
      deps.byId("ff-phrase-list").replaceChildren();
      deps.setStatus(message);
      deps.setProgress(message);
    },
    setResult(nextResult, message = "Learning subtitles ready") {
      deps.byId("ff-sports-source").hidden = nextResult.sportsSource !== "sportscore";
      nextResult = withoutSoundCards(nextResult);
      if (result && result.videoId !== nextResult.videoId) {
        historyLimit = pageSize;
        deps.byId("ff-phrase-list").replaceChildren();
      }
      if (result?.videoId !== nextResult.videoId) loadMastery(nextResult.videoId);
      allCards = { ...nextResult, phrases: consistentLevels(nextResult.phrases) };
      filterCards();
      examples.clear();
      cueIndex.clear();
      nextResult.subtitles.forEach((cue, i) => cueIndex.set(cue.id, i));
      sourceCues = nextResult.subtitles;
      activeWindowKey = "";
      deps.root.dataset.hasResult = "true";
      deps.byId("ff-panel").dataset.hasResult = "true";
      const initialWindow = sourceCues.slice(0, VISIBLE_SENTENCE_COUNT);
      currentTime = initialWindow[0]?.startMs ?? 0;
      renderPhraseList(result!);
      renderCueWindow(initialWindow);
      renderCurrentLearningEvents(initialWindow[0]?.startMs ?? 0);
      activeWindowKey = `${initialWindow[0]?.id ?? "none"}|${learningEventWindow(initialWindow[0]?.startMs ?? 0)
        .map((phrase) => phrase.id)
        .join("|")}`;
      deps.setStatus(message);
      deps.setProgress(message);
    },
    sync(currentMs) {
      currentTime = currentMs;
      if (!result) {
        return;
      }
      const { activeCue: overlayCue, cues: window } = selectCaptionWindow(sourceCues, currentMs);
      const learningWindow = learningEventWindow(currentMs);
      const windowKey = `${overlayCue?.id ?? "none"}|${learningWindow.map((phrase) => phrase.id).join("|")}`;
      if (windowKey !== activeWindowKey) {
        activeWindowKey = windowKey;
        renderCueWindow(window, overlayCue);
        renderCurrentLearningEvents(currentMs);
      }
    },
    renderCueWindowEmpty() {
      renderCueWindow([]);
    },
  };
}
