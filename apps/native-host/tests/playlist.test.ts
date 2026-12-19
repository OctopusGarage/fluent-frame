import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import { parseHostRequest, parseHostResponse } from "@fluent-frame/shared";
import { listPlaylist } from "../src/playlist.js";
const request = { id: "test", type: "listPlaylist", playlistId: "PL123456789" } as const;
it("reads bounded metadata only, skipping private, duplicate and malformed entries", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ff-playlist-"));
  try {
    const path = join(dir, "yt-dlp");
    writeFileSync(
      path,
      `#!${process.execPath}
const args=process.argv.slice(2);
if(args.at(-1)!=="https://www.youtube.com/playlist?list=PL123456789" || !args.includes("--ignore-config") || !args.includes("--skip-download") || !args.includes("--flat-playlist"))process.exit(1);
for(const item of [{id:"abcdefghijk",title:" Example "},{id:"01234567890",title:"[Private video]"},{id:"bad"}]) console.log(JSON.stringify(item));
for(let i=0;i<498;i++) console.log(JSON.stringify({id:"abcdefghijk",title:"Duplicate"}));
`,
      { mode: 0o700 },
    );
    expect(parseHostRequest(request)).toEqual(request);
    const response = await listPlaylist(request, path);
    expect(parseHostResponse(request.id, response)).toMatchObject({
      type: "playlist",
      videos: [{ videoId: "abcdefghijk", title: "Example" }],
      truncated: true,
    });
    expect(() => parseHostResponse(request.id, { ...response, videos: [{ videoId: "?", title: "bad" }] })).toThrow();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
it("rejects non-IDs and reports missing helper dependencies", async () => {
  const invalid = { ...request, playlistId: "https://example.com/" };
  expect(() => parseHostRequest(invalid)).toThrow();
  for (const input of [request, invalid])
    expect(await listPlaylist(input, "/missing/yt-dlp")).toMatchObject({ ok: false, code: "PLAYLIST_UNAVAILABLE" });
});
