const current = chrome.runtime.getManifest().version;
const daily = 86400000;
const key = "releaseNotice";
const newer = version => /^\d+\.\d+\.\d+$/.test(version) &&
  version.localeCompare(current, "en", { numeric: true }) > 0;
export async function check(manual = false) {
  const state = await chrome.storage.local.get([key, "checkDaily"]);
  const cached = state[key] || {};
  const now = Date.now();
  if (!manual) {
    if (!state.checkDaily) return;
    if (now >= cached.time && now - cached.time < daily) return cached.version;
  }
  await chrome.storage.local.set({ [key]: { ...cached, time: now } });
  const response = await fetch("https://api.github.com/repos/OctopusGarage/fluent-frame/releases/latest", {
    credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw Error("GitHub unavailable");
  const tag = (await response.json()).tag_name;
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw Error("Unexpected release");
  const version = tag.slice(1);
  await chrome.storage.local.set({ [key]: { time: now, version } });
  return version;
}

if (location.pathname === "/popup.html") {
  check().then(version => {
    if (!newer(version)) return;
    const link = document.createElement("a");
    link.href = chrome.runtime.getURL("welcome.html#updates");
    link.target = "_blank";
    link.textContent = "↑ FluentFrame " + version + " · Update / 更新";
    link.style.cssText = "display:block;text-align:center;background:#86e6ca;color:#112d2b;font-weight:600;padding:8px;border-radius:10px";
    document.body.prepend(link);
  }).catch(() => {});
}
export { current, newer };
