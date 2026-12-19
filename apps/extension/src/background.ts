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
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== "openVideoLibrary" || sender.id !== chrome.runtime.id) return false;
    void chrome.tabs.create({ url: chrome.runtime.getURL("popup.html#library") }).then(
      () => respond(true),
      () => respond(false),
    );
    return true;
  });
  registerQueueContextMenus(chrome as ExtensionChromeApi);
}
