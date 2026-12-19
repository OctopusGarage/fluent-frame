import { readings } from "./offlineDictionary.js";
import { isBackgroundMessage } from "./backgroundMessages.js";

export function registerLocalMessageListener() {
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || !isBackgroundMessage(message)) return false;
    if (message.type === "lookupPronunciations") {
      void readings(message.words).then(respond, () => respond(null));
      return true;
    }
    if (message.type !== "openVideoLibrary") return false;
    void chrome.tabs.create({ url: chrome.runtime.getURL("popup.html#library") }).then(
      () => respond(true),
      () => respond(false),
    );
    return true;
  });
}
