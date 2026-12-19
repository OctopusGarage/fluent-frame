import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { HostRequest, HostResponse } from "@fluent-frame/shared";

const run = promisify(execFile);

export async function listPlaylist(
  request: Extract<HostRequest, { type: "listPlaylist" }>,
  binary: string,
): Promise<HostResponse> {
  const { id, playlistId } = request;
  try {
    if (!/^[a-zA-Z0-9_-]{10,100}$/.test(playlistId)) throw Error("Invalid playlist ID");
    const { stdout } = await run(
      binary,
      [
        "--ignore-config",
        "--flat-playlist",
        "--skip-download",
        "--no-progress",
        "--playlist-end",
        "501",
        "--print",
        "%(.{id,title})j",
        "--",
        "https://www.youtube.com/playlist?list=" + playlistId,
      ],
      { timeout: 45000, maxBuffer: 2 * 1024 * 1024, encoding: "utf8" },
    );
    const videos = new Map<string, string>();
    const lines = stdout.trim().split(/\r?\n/);
    for (const line of lines.slice(0, 500)) {
      const item = JSON.parse(line);
      if (typeof item?.id !== "string" || !/^[\w-]{11}$/.test(item.id) || videos.has(item.id)) continue;
      const title = typeof item.title === "string" ? item.title.trim().slice(0, 300) : "";
      if (!/^\[(Private|Deleted) video\]$/i.test(title)) videos.set(item.id, title || item.id);
    }
    if (!videos.size) throw Error("Empty playlist");
    return {
      id,
      ok: true,
      type: "playlist",
      truncated: lines.length > 500,
      videos: [...videos].map(([videoId, title]) => ({ videoId, title })),
    };
  } catch {
    return {
      id,
      ok: false,
      type: "error",
      code: "PLAYLIST_UNAVAILABLE",
      message: "Cannot read playlist. Check the public link and yt-dlp.",
    };
  }
}
