// Owned by the MV3 worker. No caption text or dictionary is stored in the profile.
let index: Promise<string[]> | undefined;
async function load() {
  const response = await fetch(chrome.runtime.getURL("dictionary/us.gz"));
  if (!response.ok || !response.body) throw Error("Dictionary unavailable");
  const text = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).text();
  return text.trimEnd().split("\n");
}

export function lookup(lines: string[], word: string) {
  let lo = 0, hi = lines.length;
  const key = word + " ";
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (lines[mid]! < key) lo = mid + 1;
    else hi = mid;
  }
  return lines[lo]?.startsWith(key) ? lines[lo]!.slice(key.length) : "";
}

export async function readings(words: unknown) {
  if (!Array.isArray(words) || words.length > 1024 ||
      !words.every(w => typeof w === "string" && /^[a-z]{3,32}$/.test(w))) return null;
  const lines = await (index ??= load().catch(error => { index = undefined; throw error; }));
  return words.map(word => lookup(lines, word));
}
