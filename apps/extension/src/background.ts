import { registerLocalMessageListener } from "./backgroundLocalMessages.js";
import { registerQueueContextMenus, type QueueContextMenuChromeApi } from "./backgroundQueueContextMenus.js";
import { registerNativeMessageListener, type NativeMessageRuntime } from "./backgroundNativeMessages.js";
import { registerStreamingPortListener, type StreamingRuntime } from "./backgroundStreaming.js";

export type ExtensionRuntime = NativeMessageRuntime & StreamingRuntime;

type ExtensionChromeApi = {
  runtime: ExtensionRuntime & {
    onInstalled?: { addListener(callback: () => void): void };
    onStartup?: { addListener(callback: () => void): void };
  };
} & QueueContextMenuChromeApi;

export function registerBackgroundListener(runtime: ExtensionRuntime): void {
  registerStreamingPortListener(runtime);
  registerNativeMessageListener(runtime);
}

if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
  registerBackgroundListener(chrome.runtime);
  registerLocalMessageListener();
  registerQueueContextMenus(chrome as ExtensionChromeApi);
}

if (typeof chrome !== "undefined" && chrome.runtime?.getManifest?.().key) {
  chrome.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === "update") void finishReleaseUpdate().catch(() => {});
    if (reason === "install") void chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") });
  });
}

async function finishReleaseUpdate() {
  const { pendingReload } = await chrome.storage.local.get("pendingReload");
  if (!pendingReload) return;
  await chrome.storage.local.remove("pendingReload");
  const version = chrome.runtime.getManifest().version;
  if (typeof pendingReload !== "object" ||
      !("version" in pendingReload) || pendingReload.version !== version ||
      !("time" in pendingReload) || typeof pendingReload.time !== "number" || Date.now() - pendingReload.time > 120000 ||
      !("tabId" in pendingReload) || typeof pendingReload.tabId !== "number") return;
  const url = chrome.runtime.getURL("welcome.html?updated=" + version + "#updates");
  const tab = await chrome.tabs.get(pendingReload.tabId).catch(() => null);
  if (tab?.url?.split(/[?#]/)[0] === chrome.runtime.getURL("welcome.html")) {
    await chrome.tabs.update(pendingReload.tabId, { url });
  } else {
    await chrome.tabs.create({ url });
  }
}
