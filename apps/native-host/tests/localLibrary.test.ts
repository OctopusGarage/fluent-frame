import { it, expect } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { loadHostConfig } from "../src/config.js";
import { libraryRequest, exchange, openLibrary, migrate, queryCards, snapshot, restoreLibrary, archived } from "../src/localLibrary.js";

it("migrates once, searches, rejects stale edits, restores tombstones and retains source files", async () => {
  const home = mkdtempSync(join(tmpdir(), "ff-db-"));
  const config = loadHostConfig({ HOME: home });
  const db = openLibrary(config.dataDir);
  const key = "savedVideo:dQw4w9WgXcQ";
  const video = { videoId: "dQw4w9WgXcQ", title: "example", savedAt: 5 };
  try {
    const dir = join(config.cacheDir, video.videoId, "en", "v1");
    mkdirSync(dir, { recursive: true });
    const path = join(dir, "result.json");
    const result = { subtitles: [], phrases: [{ phrase: "open up", meaningZh: "敞开", cueId: 5 }] };
    writeFileSync(path, JSON.stringify(result));
    migrate(db, config);
    migrate(db, config);
    expect(queryCards(db, "敞开")).toHaveLength(1);
    expect(queryCards(db, "OPEN", 1)).toHaveLength(0);
    rmSync(path);
    expect(archived(path)).toBe(JSON.stringify(result));
    const first = exchange(db, 0, [{ key, base: 0, value: video }]);
    expect(exchange(db, 0, [{ key, base: 0, value: video }]).ack).toEqual(first.ack);
    expect(exchange(db, 0, [{ key, base: 0, value: null }]).ack).toEqual([-1]);
    const file = await snapshot(db, config.dataDir, true);
    expect(() =>
      exchange(db, 0, [
        { key, base: 1, value: null },
        { key: "translation", base: 0, value: null },
      ]),
    ).toThrow();
    expect(exchange(db, 0, []).rows[0]?.body).toBeTruthy();
    exchange(db, 1, [{ key, base: first.ack[0]!, value: null }]);
    expect(exchange(db, 1, []).rows[0]?.body).toBeNull();
    await expect(restoreLibrary(db, config.dataDir, "../other.sqlite")).rejects.toThrow();
    await expect(libraryRequest(config, {cursor:0, changes:[], identity:"another-library", restore:file})).rejects.toThrow("Different library");
    expect(exchange(db, 0, []).rows[0]?.body).toBeNull();
    expect(await restoreLibrary(db, config.dataDir, file)).toBe(1);
    expect(exchange(db, 2, []).rows[0]?.body).toBe(JSON.stringify(video));
  } finally {
    db.close();
    rmSync(home, { recursive: true, force: true });
  }
});
