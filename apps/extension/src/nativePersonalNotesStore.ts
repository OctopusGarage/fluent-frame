import type { HostResponse, PersonalNote } from "@fluent-frame/shared";
import { parsePersonalNotes } from "@fluent-frame/shared/dist/personalNotes.js";
import { errorMessage, isExtensionContextInvalidated } from "./chromeRuntimeErrors.js";
import type { ContentScriptRuntime } from "./learningGenerationClient.js";
import type { PersonalNotesStore } from "./personalNotesController.js";

function runtimeErrorMessage(error: unknown): string {
  const message = errorMessage(error);
  return isExtensionContextInvalidated(error)
    ? "Extension was reloaded. Refresh this YouTube tab."
    : message
      ? message
      : "Local helper failed";
}

function rejectRuntimeLastError(
  error: chrome.runtime.LastError | undefined,
  reject: (reason?: unknown) => void,
): boolean {
  if (!error) {
    return false;
  }
  reject(new Error(error.message ?? "Local helper failed"));
  return true;
}

function rejectHostFailure(response: HostResponse | undefined, reject: (reason?: unknown) => void): boolean {
  if (response?.ok) {
    return false;
  }
  reject(new Error(response?.message ?? "Local helper failed"));
  return true;
}

export function createNativePersonalNotesStore(runtime: ContentScriptRuntime): PersonalNotesStore {
  // Diff against the exact list the controller read. Never replace another tab's notes.
  let baseline: PersonalNote[] | undefined;
  const area = typeof chrome !== "undefined" && chrome.runtime?.id ? chrome.storage?.local : undefined;
  async function readMirror() {
    const data = await area!.get(typeof area!.getKeys === "function" ? (await area!.getKeys()).filter((k) => k.startsWith("note:")) : null);
    const notes = parsePersonalNotes(
      Object.entries(data)
        .filter(([k]) => k.startsWith("note:"))
        .map(([, v]) => v),
    );
    baseline = notes.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    return baseline;
  }
  return {
    async load() {
      if (area) {
        const state = await area.get(["ffLocalLibraryV1", "ffLibraryStatus"]);
        if (!state.ffLocalLibraryV1) await chrome.runtime.sendMessage({ type: "syncLibrary" }).catch(() => {});
        return readMirror();
      }
      return new Promise((resolve, reject) => {
        try {
          runtime.sendMessage({ type: "getPersonalNotes" }, (response: HostResponse | undefined) => {
            if (rejectRuntimeLastError(runtime.lastError, reject) || rejectHostFailure(response, reject)) {
              return;
            }
            const notes = response?.ok && response.type === "personalNotes" ? response.notes : [];
            resolve(notes);
          });
        } catch (error) {
          reject(new Error(runtimeErrorMessage(error)));
        }
      });
    },
    async save(notes: PersonalNote[]) {
      if (area && baseline) {
        const previous = new Map(baseline.map((note) => [note.id, note]));
        const updates: Record<string, PersonalNote> = {};
        for (const note of notes) {
          if (JSON.stringify(previous.get(note.id)) !== JSON.stringify(note)) updates["note:" + note.id] = note;
          previous.delete(note.id);
        }
        if (Object.keys(updates).length) await area.set(updates);
        if (previous.size) await area.remove([...previous.keys()].map((id) => "note:" + id));
        baseline = notes;
        return;
      }
      return new Promise((resolve, reject) => {
        try {
          runtime.sendMessage({ type: "savePersonalNotes", notes }, (response: HostResponse | undefined) => {
            if (rejectRuntimeLastError(runtime.lastError, reject) || rejectHostFailure(response, reject)) {
              return;
            }
            resolve();
          });
        } catch (error) {
          reject(new Error(runtimeErrorMessage(error)));
        }
      });
    },
  };
}
