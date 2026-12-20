import { NATIVE_HOST_NAME } from "@fluent-frame/shared";
// Transfer only user-selected library data. Native credentials, model profiles and
// generated subtitle caches never enter snapshots. Import is additive.
type Data = Record<string, unknown>;
const prefix = "ffLibraryV1.";
const validId = /^[\w-]{11}$/;
const timestamp = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value < 8.64e15;
export function collectLibrary(input: Data): Data {
  const records: Data = {};
  for (const [key, value] of Object.entries(input)) {
    const item = value as Data;
    if (
      key.startsWith("savedVideo:") &&
      item &&
      typeof item.videoId === "string" &&
      validId.test(item.videoId) &&
      key === "savedVideo:" + item.videoId &&
      typeof item.title === "string" &&
      item.title.trim() &&
      timestamp(item.savedAt)
    ) {
      records[key] = {
        videoId: item.videoId,
        title: item.title.slice(0, 300),
        savedAt: item.savedAt,
        ...(item.custom === true ? { custom: true } : {}),
        ...(timestamp(item.position) ? { position: item.position } : {}),
      };
      continue;
    }
    if (!key.startsWith("study:") && !key.startsWith("mastered:")) continue;
    if (
      !item ||
      typeof item.videoId !== "string" ||
      !validId.test(item.videoId) ||
      typeof item.phrase !== "string" ||
      typeof item.meaningZh !== "string" ||
      typeof item.sentenceEnglish !== "string" ||
      !timestamp(item.startMs) ||
      typeof item.savedAt !== "string" ||
      !Number.isFinite(Date.parse(item.savedAt))
    )
      continue;
    const suffix = item.videoId + ":" + JSON.stringify([item.phrase.trim().toLowerCase(), item.meaningZh.trim()]);
    if (!key.endsWith(":" + suffix) || key.split(":", 1)[0] + ":" + suffix !== key) continue;
    records[key] = {
      videoId: item.videoId,
      phrase: item.phrase,
      meaningZh: item.meaningZh,
      sentenceEnglish: item.sentenceEnglish,
      savedAt: item.savedAt,
      startMs: item.startMs,
    };
    for (const type of ["reflection", "due", "reviewed"]) {
      const field = type + ":" + suffix;
      const v = input[field];
      if (type === "reflection" ? typeof v === "string" && v.length <= 4000 : timestamp(v)) records[field] = v;
    }
  }
  return records;
}

export function additions(data: Data, current: Data) {
  return Object.fromEntries(
    Object.entries(collectLibrary(data)).filter(([key]) => {
      if (Object.hasOwn(current, key)) return false;
      if (key.startsWith("savedVideo:")) return true;
      const suffix = key.slice(key.indexOf(":") + 1);
      return !Object.hasOwn(current, "study:" + suffix) && !Object.hasOwn(current, "mastered:" + suffix);
    }),
  );
}

export function encodeSync(data: Data): Data {
  const bytes = new TextEncoder().encode(JSON.stringify(collectLibrary(data)));
  if (bytes.length > 69000) throw Error("capacity");
  const revision = crypto.randomUUID();
  const chunks: Data = {};
  for (let i = 0; i < bytes.length; i += 5400) {
    chunks[prefix + i / 5400] = { revision, body: btoa(String.fromCharCode(...bytes.slice(i, i + 5400))) };
  }
  chunks[prefix + "index"] = { revision, count: Object.keys(chunks).length };
  return chunks;
}

export function decodeSync(input: Data): Data {
  const index = input[prefix + "index"] as Data;
  if (
    !index ||
    typeof index.revision !== "string" ||
    typeof index.count !== "number" ||
    !Number.isInteger(index.count) ||
    index.count < 1 ||
    index.count > 13
  )
    throw Error("incomplete");
  let binary = "";
  for (let i = 0; i < index.count; i++) {
    const chunk = input[prefix + i] as Data;
    if (!chunk || chunk.revision !== index.revision || typeof chunk.body !== "string") throw Error("incomplete");
    binary += atob(chunk.body);
  }
  return collectLibrary(JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)))));
}

export function bindLibraryTransfer() {
  const area = document.getElementById("library-transfer")!;
  area.hidden = false;
  const status = document.getElementById("transfer-state")!;
  type DeviceStatus = {
    offline?: boolean;
    conflicts?: number;
    records?: number;
    assets?: number;
    backup?: string;
    backups?: string[];
    drive?: { saved?: number; pending?: boolean };
  };
  let latest: DeviceStatus | undefined;
  function showDeviceStatus(result?: DeviceStatus, created = false) {
    latest = result;
    const el = document.getElementById("device-status");
    if (!el) return;
    const zh = document.documentElement.lang.startsWith("zh");
    const select = document.querySelector<HTMLSelectElement>("#device-snapshots")!;
    const conflict = document.querySelector<HTMLButtonElement>("#device-conflict")!;
    conflict.hidden = !result?.conflicts;
    conflict.onclick = async () => {
      if (
        !window.confirm(
          zh
            ? "将浏览器冲突记录存为本地副本，并采用本机版本？"
            : "Keep a separate browser copy of conflicting records and use the device versions?",
        )
      )
        return;
      showDeviceStatus(await chrome.runtime.sendMessage({ type: "syncLibrary", resolveConflicts: true }));
    };
    const selected = created ? result?.backup : select.value;
    const format = (name: string) => {
      const manual = /^manual-(\d+)-/.exec(name);
      const label = manual
        ? (zh ? "手动备份" : "Manual") + " · " + new Date(Number(manual[1])).toLocaleString(zh ? "zh-CN" : "en-GB")
        : (zh ? "每日备份" : "Daily") + " · " + name.slice(6, 16);
      const option = new Option(label, name);
      option.title = name;
      return option;
    };
    select.replaceChildren(...(result?.backups ?? []).map(format));
    if (selected && result?.backups?.includes(selected)) select.value = selected;
    select.disabled = !select.value;
    el.title = result?.backup ? "~/.fluent-frame/backups/" + result.backup : "";
    el.textContent =
      !result || result.offline
        ? zh
          ? "浏览器本地保存中 · 本机助手未连接，稍后重试"
          : "Browser only · Local helper unavailable. Retry later."
        : result.conflicts
          ? zh
            ? "存在未同步的修改，已保留两端数据"
            : "Conflicts pending · Both copies kept"
          : zh
            ? `本机已同步 · ${result.records} 条记录，${result.assets} 份资料`
            : `Synced · ${result.records} records, ${result.assets} materials`;
    if (result?.drive) {
      const { saved, pending } = result.drive;
      el.textContent += " · Google Drive " + (pending
        ? (zh ? "等待重试" : "Retry pending")
        : (zh ? "已写入同步文件夹" : "Saved to sync folder")) +
        (saved ? " · " + new Date(saved).toLocaleString(zh ? "zh-CN" : "en") : "");
    }
  }
  if (document.getElementById("device-status") && chrome.runtime?.id) {
    document.getElementById("device-library")!.hidden = false;
    bindDeviceSearch();
    new MutationObserver(() => showDeviceStatus(latest)).observe(document.documentElement, { attributeFilter: ["lang"] });
    void chrome.runtime.sendMessage({ type: "syncLibrary" }).then(showDeviceStatus, () => showDeviceStatus());
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.ffLibraryStatus)
        showDeviceStatus(changes.ffLibraryStatus.newValue as Parameters<typeof showDeviceStatus>[0]);
    });
  }
  const file = area.querySelector<HTMLInputElement>("input")!;
  const buttons = Array.from(
    document.querySelectorAll<HTMLButtonElement>(
      "#library-transfer button,#device-sync,#device-backup,#device-restore",
    ),
  );
  const confirm = area.querySelector<HTMLButtonElement>("#confirm-transfer")!;
  const cancel = area.querySelector<HTMLButtonElement>("#cancel-transfer")!;
  let action: (() => Promise<void>) | undefined;
  function reset() {
    cancel.hidden = confirm.hidden = true;
    action = undefined;
    status.textContent = "";
  }
  async function perform(task: () => Promise<void>) {
    reset();
    buttons.forEach((b) => (b.disabled = true));
    status.textContent = "";
    try {
      await task();
    } catch (error) {
      status.textContent =
        error instanceof Error && error.message === "capacity"
          ? "Too large for Chrome Sync. Use a file."
          : "Transfer failed. Check the backup or Chrome Sync.";
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  }
  function ask(text: string, fn: () => Promise<void>) {
    status.textContent = text;
    action = fn;
    cancel.hidden = confirm.hidden = false;
  }
  async function preview(data: Data) {
    const incoming = additions(data, await chrome.storage.local.get(null));
    const count = Object.keys(incoming).filter(
      (k) =>
        k.startsWith("savedVideo:") ||
        k.startsWith("study:") ||
        (k.startsWith("mastered:") && !incoming["study:" + k.slice(9)]),
    ).length;
    if (!count) {
      status.textContent = "Nothing new to import.";
      return;
    }
    ask("New library items · " + count, async () => {
      await chrome.storage.local.set(additions(data, await chrome.storage.local.get(null)));
      status.textContent = "Import complete.";
    });
  }
  file.onchange = () =>
    void perform(async () => {
      const selected = file.files?.[0];
      if (!selected) return;
      file.value = "";
      if (selected.size > 12 * 1024 * 1024) throw Error("size");
      const parsed = JSON.parse(await selected.text());
      if (parsed.version !== 1 || typeof parsed.records !== "object") throw Error("format");
      await preview(parsed.records);
    });
  for (const button of buttons)
    button.onclick = () => {
      switch (button.id) {
        case "device-restore": {
          const restore = document.querySelector<HTMLSelectElement>("#device-snapshots")!.value;
          if (restore && confirmRestore())
            void perform(async () =>
              showDeviceStatus(await chrome.runtime.sendMessage({ type: "syncLibrary", restore })),
            );
          break;
        }
        case "device-sync":
        case "device-backup":
          void perform(async () => {
            const result = await chrome.runtime.sendMessage({
              type: "syncLibrary",
              backup: button.id === "device-backup",
            });
            showDeviceStatus(result, button.id === "device-backup");
          });
          break;
        case "confirm-transfer":
          if (action) void perform(action);
          break;
        case "cancel-transfer":
          reset();
          break;
        case "file-read":
          reset();
          file.click();
          break;
        case "file-write":
          void perform(async () => {
            const records = collectLibrary(await chrome.storage.local.get(null));
            const anchor = document.createElement("a");
            anchor.download = "FluentFrame-library.json";
            anchor.href = URL.createObjectURL(
              new Blob([JSON.stringify({ version: 1, records })], { type: "application/json" }),
            );
            anchor.click();
            setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
          });
          break;
        case "sync-write":
          ask("Replace the Chrome Sync backup with this device’s library?", async () => {
            const data = collectLibrary(await chrome.storage.local.get(null));
            if (!Object.keys(data).length) {
              status.textContent = "Nothing to back up.";
              return;
            }
            const chunks = encodeSync(data);
            const old = Object.keys(await chrome.storage.sync.get(null)).filter(
              (k) => k.startsWith(prefix) && !Object.hasOwn(chunks, k),
            );
            await chrome.storage.sync.set(chunks);
            if (old.length) await chrome.storage.sync.remove(old);
            status.textContent = "Saved to Chrome Sync storage.";
          });
          break;
        case "sync-read":
          void perform(async () => preview(decodeSync(await chrome.storage.sync.get(null))));
          break;
        case "sync-clear":
          ask("Delete the Chrome Sync backup? Local data will stay.", async () => {
            const keys = Object.keys(await chrome.storage.sync.get(null)).filter((k) => k.startsWith(prefix));
            if (keys.length) await chrome.storage.sync.remove(keys);
            status.textContent = "Backup removed.";
          });
          break;
      }
    };
}

function confirmRestore() {
  return window.confirm(
    document.documentElement.lang.startsWith("zh")
      ? "先备份本机资料，再补回缺失的记录和资料。现有内容不会被替换。继续吗？"
      : "Back up this computer, then restore missing records and materials? Current items will be kept.",
  );
}

function bindDeviceSearch() {
  const form = document.querySelector<HTMLFormElement>("#device-search")!;
  const field = form.querySelector("input")!;
  const results = document.getElementById("device-results")!;
  const more = document.querySelector<HTMLButtonElement>("#device-more")!;
  let query = "",
    after = 0,
    serial = 0;
  async function lookup() {
    const ticket = ++serial;
    more.hidden = true;
    try {
      const reply = await chrome.runtime.sendNativeMessage(NATIVE_HOST_NAME, { type: "libraryV1", query, after });
      if (ticket !== serial) return;
      if (!reply?.ok || !Array.isArray(reply.cards)) throw Error();
      for (const card of reply.cards) {
        const item = document.createElement("li");
        item.textContent = card.phrase + " · " + card.meaning;
        const id = card.path.split("/").at(-4);
        if (/^[\w-]{11}$/.test(id)) {
          const a = document.createElement("a");
          a.textContent = " ↗ " + id;
          a.href = "https://www.youtube.com/watch?v=" + id;
          a.target = "_blank";
          a.rel = "noopener";
          item.append(a);
        }
        results.append(item);
        after = card.id;
      }
      more.hidden = reply.cards.length < 50;
      if (!results.childElementCount)
        results.textContent = document.documentElement.lang.startsWith("zh") ? "没有匹配的短语" : "No matching phrases";
    } catch {
      if (ticket === serial)
        results.textContent = document.documentElement.lang.startsWith("zh")
          ? "本机搜索不可用"
          : "Device search unavailable";
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    query = field.value.trim();
    after = 0;
    results.replaceChildren();
    void lookup();
  };
  more.onclick = () => void lookup();
}
