import { parseYoutubeVideoId } from "@fluent-frame/shared";

function validVideoId(value: string | null | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  try {
    return parseYoutubeVideoId(value);
  } catch {
    return undefined;
  }
}

function parsePosition(value: string | null): number | undefined {
  const match = value?.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i);
  if (!match) return undefined;
  const seconds = Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined;
}

export function parseYoutubeLink(url?: string): { videoId: string; position?: number } | undefined {
  const value = url?.trim();
  if (!value) return undefined;
  try {
    const bare = /^(?:(?:www\.|m\.)?youtube\.com|(?:www\.)?youtu\.be)\//i.test(value);
    const parsed = new URL(bare ? "https://" + value : value);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) return undefined;
    const host = parsed.hostname.replace(/^www\./, "");
    const [path, shortId] = parsed.pathname.split("/").filter(Boolean);
    let videoId;
    if (host === "youtube.com" || host === "m.youtube.com") {
      videoId = validVideoId(path === "shorts" ? shortId : parsed.searchParams.get("v"));
    } else if (host === "youtu.be") {
      videoId = validVideoId(path);
    }
    if (!videoId) return undefined;
    const position = parsePosition(parsed.searchParams.get("t") ?? parsed.searchParams.get("start"));
    return position ? { videoId, position } : { videoId };
  } catch {
    return undefined;
  }
}

export function extractYoutubeVideoIdFromUrl(url: string | undefined): string | undefined {
  return parseYoutubeLink(url)?.videoId;
}
