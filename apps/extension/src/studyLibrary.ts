import type { PersonalNote } from "@fluent-frame/shared";

type Entry = Pick<PersonalNote, "videoId" | "phrase" | "meaningZh" | "sentenceEnglish" | "startMs" | "savedAt">;
const identity = (entry: Entry) =>
  entry.videoId + ":" + JSON.stringify([entry.phrase.trim().toLowerCase(), entry.meaningZh.trim()]);
const link = (entry: Entry) =>
  "https://www.youtube.com/watch?v=" + entry.videoId + "&t=" + Math.floor(entry.startMs / 1000) + "s";

export function exportRows(rows: string[][], format: string) {
  const clean = (value: string) => value.replace(/[\t\n\r]+/g, " ").replace(/^\s*[=+@-]/, (match) => "'" + match);
  if (format === "md") return rows.map((row) => row.map(clean).join("  \n")).join("\n\n---\n\n");
  return rows
    .map((row) =>
      format === "tsv"
        ? [clean(row[0]!), row.slice(1).map(clean).join(" · ")].join("\t")
        : row.map((value) => '"' + clean(value).replaceAll('"', '""') + '"').join(","),
    )
    .join("\r\n");
}

export function bindStudyLibrary() {
  const input = document.querySelector<HTMLInputElement>("#study-search")!;
  const filter = document.querySelector<HTMLSelectElement>("#study-filter")!;
  const message = document.getElementById("study-message")!;
  const list = document.getElementById("study-list")!;
  const more = document.getElementById("study-more")!;
  const download = document.querySelector<HTMLButtonElement>("#study-export")!;
  const drafts = new Map<string, string>();
  let records: Entry[] = [];
  let local: Record<string, unknown> = {};
  let missing = false;
  let limit = 30;
  let revision = 0;
  const stats = document.getElementById("study-stats")!;
  const repeated = (entry: Entry) => entry.phrase.trim().toLowerCase();
  function render() {
    const now = Date.now();
    const day = new Date(now).setHours(0, 0, 0, 0);
    const byPhrase = new Map<string, Set<string>>();
    let knownCount = 0,
      dueCount = 0,
      today = 0;
    for (const entry of records) {
      const key = identity(entry);
      if (local["mastered:" + key]) knownCount++;
      else if (Number(local["due:" + key] ?? 0) <= now) dueCount++;
      if (Number(local["reviewed:" + key]) >= day) today++;
      const group = byPhrase.get(repeated(entry)) ?? new Set<string>();
      group.add(entry.videoId);
      byPhrase.set(repeated(entry), group);
    }
    const totals = [byPhrase.size, knownCount, dueCount, today];
    stats.querySelectorAll("strong").forEach((node, index) => (node.textContent = String(totals[index])));
    const query = input.value.toLowerCase().trim();
    const selected = records.filter((entry) => {
      const key = identity(entry);
      const known = Boolean(local["mastered:" + key]);
      if (filter.value === "repeated" && (byPhrase.get(repeated(entry))?.size ?? 0) < 2) return false;
      if (filter.value === "today" && !(Number(local["reviewed:" + key]) >= day)) return false;
      if (filter.value === "known" && !known) return false;
      if (filter.value === "review" && (known || Number(local["due:" + key] ?? 0) > Date.now())) return false;
      return [entry.phrase, entry.meaningZh, entry.sentenceEnglish, entry.videoId, local["reflection:" + key]].some(
        (value) => typeof value === "string" && value.toLowerCase().includes(query),
      );
    });
    if (filter.value === "repeated") selected.sort((a, b) => repeated(a).localeCompare(repeated(b)));
    message.textContent = missing
      ? "Notes unavailable. Check the local helper."
      : !records.length
        ? "Mark phrases as known or save notes while watching."
        : !selected.length
          ? "No matching phrases."
          : "";
    more.hidden = selected.length <= limit;
    download.disabled = !selected.length;
    download.onclick = () => {
      const format = document.querySelector<HTMLSelectElement>("#study-format")!.value;
      const rows = selected.map((e) => [
        e.phrase,
        e.meaningZh,
        e.sentenceEnglish,
        String(local["reflection:" + identity(e)] ?? ""),
        link(e),
      ]);
      const anchor = document.createElement("a");
      anchor.href = URL.createObjectURL(new Blob([exportRows(rows, format)], { type: "text/plain;charset=utf-8" }));
      anchor.download = "FluentFrame." + format;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
    };
    list.replaceChildren(
      ...selected.slice(0, limit).map((entry) => {
        const key = identity(entry);
        const card = document.createElement("article");
        card.className = "study-entry";
        const title = document.createElement("strong");
        title.textContent = entry.phrase;
        const answer = document.createElement("div");
        answer.textContent = entry.meaningZh;
        const sentence = document.createElement("p");
        sentence.textContent = entry.sentenceEnglish;
        const jump = document.createElement("a");
        jump.href = link(entry);
        jump.target = "_blank";
        jump.rel = "noopener";
        jump.textContent = "Back to sentence";
        const origin = document.createElement("p");
        const video = local["savedVideo:" + entry.videoId] as { title?: string } | undefined;
        const position = Math.floor(entry.startMs / 1000);
        origin.textContent =
          (video?.title || entry.videoId) +
          " · " +
          Math.floor(position / 60) +
          ":" +
          String(position % 60).padStart(2, "0");
        const reviewed = Number(local["reviewed:" + key]);
        if (Number.isFinite(reviewed) && reviewed > 0) {
          const last = document.createElement("small");
          last.textContent = "Last reviewed";
          origin.append(" · ", last, " " + new Date(reviewed).toLocaleDateString());
        }
        const reflection = document.createElement("textarea");
        reflection.maxLength = 4000;
        reflection.value = drafts.get(key) ?? String(local["reflection:" + key] ?? "");
        reflection.oninput = () => {
          drafts.set(key, reflection.value);
        };
        reflection.placeholder = "Personal reflection";
        reflection.setAttribute("aria-label", reflection.placeholder);
        const actions = document.createElement("div");
        actions.className = "row";
        const save = document.createElement("button");
        save.textContent = "Save reflection";
        const known = document.createElement("button");
        const done = Boolean(local["mastered:" + key]);
        known.textContent = done ? "Remove mastery" : "Mark known";
        const later = document.createElement("button");
        later.textContent = "Revisit tomorrow";
        later.hidden = done;
        const update = async (field: string, value: unknown, text: string) => {
          const id = field + ":" + key;
          try {
            const extra: Record<string, unknown> = { ["study:" + key]: entry };
            if (field !== "reflection") extra["reviewed:" + key] = Date.now();
            if (field === "mastered") extra["due:" + key] = 0;
            await chrome.storage.local.set({ ...extra, ...(value ? { [id]: value } : {}) });
            if (!value) await chrome.storage.local.remove(id);
            Object.assign(local, extra, { [id]: value });
            if (field !== "reflection") render();
            else if (drafts.get(key)?.trim() === value) drafts.delete(key);
            message.textContent = text;
          } catch {
            message.textContent = "Could not save changes.";
          }
        };
        save.onclick = () => void update("reflection", reflection.value.trim(), "Reflection saved.");
        known.onclick = () => void update("mastered", done ? null : entry, "");
        later.onclick = () => void update("due", Date.now() + 86400000, "Review scheduled.");
        actions.append(save, known, later);
        card.append(title, origin, sentence);
        if (filter.value === "review") {
          const show = document.createElement("button");
          show.textContent = "Show answer";
          answer.hidden = true;
          show.onclick = () => {
            answer.hidden = false;
            show.hidden = true;
          };
          card.append(show);
        }
        card.append(answer, jump, reflection, actions);
        return card;
      }),
    );
  }
  filter.onchange = input.oninput = () => {
    limit = 30;
    render();
  };
  more.onclick = () => {
    limit += 30;
    render();
  };
  return async () => {
    const current = ++revision;
    try {
      const fields=chrome.storage.local.getKeys ? (await chrome.storage.local.getKeys()).filter(k=>/^(study:|note:|reflection:|due:|reviewed:|mastered:|ffLocalLibraryV1$)/.test(k)) : null;
      const data = await chrome.storage.local.get(fields);
      const response = data.ffLocalLibraryV1 ? undefined :
        await chrome.runtime.sendMessage({ type: "getPersonalNotes" }).catch(() => undefined);
      if (current !== revision) return;
      local = data;
      const migrated = Boolean(data.ffLocalLibraryV1);
      missing = !migrated && response?.type !== "personalNotes";
      const entries = new Map<string, Entry>();
      for (const [key, raw] of Object.entries(data)) {
        const entry = raw as Entry | undefined;
        if (
          !entry ||
          typeof entry.phrase !== "string" ||
          typeof entry.meaningZh !== "string" ||
          typeof entry.savedAt !== "string" ||
          typeof entry.sentenceEnglish !== "string" ||
          !/^[\w-]{11}$/.test(entry.videoId) ||
          !Number.isFinite(entry.startMs)
        )
          continue;
        if (
          entry.phrase &&
          entry.meaningZh &&
          (key.startsWith("note:") || key === "mastered:" + identity(entry) || key === "study:" + identity(entry))
        )
          entries.set(identity(entry), entry);
      }
      if (!missing && !migrated) for (const note of response.notes) entries.set(identity(note), note);
      records = [...entries.values()].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
      render();
    } catch {
      message.textContent = "Could not load study records.";
    }
  };
}
