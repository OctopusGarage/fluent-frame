import { NATIVE_HOST_NAME } from "@fluent-frame/shared";
import { collectLibrary } from "./libraryTransfer.js";

type Values = Record<string, unknown>;
type Stamp = { rev: number; hash: string };
type State = { identity?: string; cursor: number; stamps: Record<string, Stamp> };
type Delta = { key: string; value: unknown; base: number };
type Reply = {
  ok: boolean;
  library: string;
  rows: { rev: number; key: string; body: string | null }[];
  more: boolean;
  ack: number[];
  assets: number;
  records: number;
  backup: string;
  backups: string[];
  drive?: { saved?: number; pending?: boolean };
};
const stateKey = "ffLocalLibraryV1";
const keys = /^(savedVideo|mastered|study|reflection|reviewed|due|note):/;
const normalized = (key: string, value: unknown) => {
  if (!key.startsWith("savedVideo:") || !value) return value;
  const { position, ...video } = value as Values;
  return video;
};
async function fingerprint(value: unknown) {
  if (value == null) return "";
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}
export async function reconcile(
  area: chrome.storage.StorageArea,
  send: (msg: object) => Promise<Reply>,
  backup = false,
  restore?: string,
  changed?: string[],
) {
  const header = await area.get([stateKey, "ffLibraryStatus"]);
  const status = header.ffLibraryStatus as { offline?: boolean; conflicts?: number } | undefined;
  const incremental = changed && header[stateKey] && status && !status.offline && !status.conflicts;
  const selection = new Set<string>();
  if (incremental)
    for (const key of changed!) {
      selection.add(key);
      const suffix = key.slice(key.indexOf(":") + 1);
      if (!key.startsWith("savedVideo:") && !key.startsWith("note:"))
        for (const type of ["study", "mastered", "reflection", "due", "reviewed"]) selection.add(type + ":" + suffix);
    }
  const snapshot = await area.get(
    incremental ? [stateKey, ...selection, ...Array.from(selection, (k) => "ffRemoved:" + k)] : null,
  );
  const state = (snapshot[stateKey] as State | undefined) ?? { cursor: 0, stamps: {} };
  const data: Values = collectLibrary(snapshot);
  for (const [key, value] of Object.entries(snapshot)) if (key.startsWith("note:")) data[key] = value;
  // Losing a mirror (uninstall, quota reset, interrupted refresh) is never a delete.
  // Re-read missing records unless Chrome delivered an individual removal event.
  const markers = Object.keys(snapshot).filter((k) => k.startsWith("ffRemoved:"));
  for (const [key, stamp] of Object.entries(state.stamps)) {
    if (incremental && !selection.has(key)) continue;
    if (stamp.hash && !Object.hasOwn(snapshot, key) && !snapshot["ffRemoved:" + key]) {
      delete state.stamps[key];
      state.cursor = 0;
    }
  }
  const pending: Delta[] = [];
  const hashes = new Map<string, string>();
  for (const key of new Set([...Object.keys(data), ...(incremental ? selection : Object.keys(state.stamps))])) {
    // A record rejected by the legacy importer is never a deletion.
    if (!Object.hasOwn(data, key) && Object.hasOwn(snapshot, key)) continue;
    const value = normalized(key, data[key] ?? null);
    const hash = await fingerprint(value);
    hashes.set(key, hash);
    const stamp = state.stamps[key];
    if (hash !== (stamp?.hash ?? "")) pending.push({ key, value, base: stamp?.rev ?? 0 });
  }
  const dirty = new Set(pending.map((x) => x.key));
  let reply: Reply;
  let conflicts = 0;
  const conflictKeys: string[] = [];
  do {
    const changes = pending.splice(0, 100);
    reply = await send({
      type: "libraryV1",
      cursor: state.cursor,
      identity: state.identity,
      changes,
      restore,
      backup: backup && !pending.length,
    });
    restore = undefined;
    backup = backup && pending.length > 0;
    if (
      !reply?.ok ||
      typeof reply.library !== "string" ||
      !Array.isArray(reply.rows) ||
      reply.ack?.length !== changes.length
    )
      throw Error("Local library unavailable");
    state.identity = reply.library;
    changes.forEach(({ key }, i) => {
      const rev = reply.ack[i]!;
      if (rev < 0) {
        conflicts++;
        conflictKeys.push(key);
        return;
      }
      state.stamps[key] = { rev, hash: hashes.get(key)! };
      dirty.delete(key);
    });
    const updates: Values = {},
      remove: string[] = [];
    const fresh = await area.get(reply.rows.map((r) => r.key));
    for (const { key, rev, body } of reply.rows) {
      if (!keys.test(key) || rev <= state.cursor) throw Error("Invalid page");
      state.cursor = rev;
      if (dirty.has(key) || rev <= (state.stamps[key]?.rev ?? 0)) continue;
      const current = fresh[key] as Values | undefined;
      const edited =
        incremental && !selection.has(key)
          ? (await fingerprint(normalized(key, current))) !== (state.stamps[key]?.hash ?? "")
          : JSON.stringify(normalized(key, current)) !== JSON.stringify(normalized(key, snapshot[key]));
      if (edited) {
        conflicts++;
        conflictKeys.push(key);
        continue;
      }
      const value = body === null ? null : JSON.parse(body);
      state.stamps[key] = { rev, hash: await fingerprint(value) };
      if (value === null) remove.push(key);
      else
        updates[key] =
          key.startsWith("savedVideo:") && current?.position !== undefined
            ? { ...value, position: current.position }
            : value;
    }
    if (remove.length) await area.remove(remove);
    await area.set({ ...updates, [stateKey]: state });
  } while (reply.more || pending.length);
  if (markers.length && !conflicts) await area.remove(markers);
  return {
    records: reply.records,
    assets: reply.assets,
    backup: reply.backup,
    backups: reply.backups,
    ...(reply.drive ? { drive: reply.drive } : {}),
    conflicts,
    conflictKeys,
  };
}

export function registerLibrarySync() {
  let chain = Promise.resolve();
  function sync(manual = false, restore?: string, changed?: string[], resolveConflicts = false) {
    const task = chain.then(async () => {
      try {
        if (resolveConflicts) {
          const area = chrome.storage.local;
          const stored = await area.get(["ffLibraryStatus", stateKey]);
          const conflictKeys = (stored.ffLibraryStatus as { conflictKeys?: string[] })?.conflictKeys;
          const state = stored[stateKey] as State;
          if (!state || !conflictKeys?.length || !conflictKeys.every((key) => keys.test(key))) throw Error();
          const current = await area.get(conflictKeys);
          const copy = "ffConflictCopy:" + Date.now();
          for (const key of conflictKeys) delete state.stamps[key];
          state.cursor = 0;
          await area.set({ [copy]: { conflictKeys, current }, [stateKey]: state });
          await area.remove(conflictKeys);
        }
        const status = await reconcile(
          chrome.storage.local,
          (m) => chrome.runtime.sendNativeMessage(NATIVE_HOST_NAME, m),
          manual,
          restore,
          changed,
        );
        await chrome.storage.local.set({ ffLibraryStatus: status });
        return status;
      } catch {
        await chrome.storage.local.set({ ffLibraryStatus: { offline: true } });
        return { offline: true };
      }
    });
    chain = task.then(
      () => {},
      () => {},
    );
    return task;
  }
  let timer: ReturnType<typeof setTimeout>;
  const queued = new Set<string>();
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const changed = [...queued];
      queued.clear();
      void sync(false, undefined, changed.length ? changed : undefined);
    }, 250);
  };
  chrome.runtime.onStartup.addListener(schedule);
  chrome.runtime.onInstalled.addListener(schedule);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[stateKey] && !changes[stateKey].newValue) {
      schedule();
      return;
    }
    const removed = Object.fromEntries(
      Object.entries(changes)
        .filter(([key, c]) => keys.test(key) && c.oldValue !== undefined && c.newValue === undefined)
        .map(([key]) => ["ffRemoved:" + key, true]),
    );
    if (Object.keys(removed).length) {
      chain = chain.then(() => chrome.storage.local.set(removed)).catch(() => {});
    }
    for (const [key, c] of Object.entries(changes))
      if (keys.test(key) && JSON.stringify(normalized(key, c.oldValue)) !== JSON.stringify(normalized(key, c.newValue)))
        queued.add(key);
    if (queued.size) schedule();
  });
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message?.type !== "syncLibrary") return false;
    const popup = sender.url?.split("#")[0] === chrome.runtime.getURL("popup.html");
    void sync(
      popup && message.backup === true,
      popup ? message.restore : undefined,
      undefined,
      popup && message.resolveConflicts === true,
    ).then(respond);
    return true;
  });
}
