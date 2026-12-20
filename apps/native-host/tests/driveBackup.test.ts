import { expect, it } from "vitest";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, mkdir, rm, writeFile, readFile, readdir, rename } from "node:fs/promises";
import { saveDrive, restoreDrive, driveStatus } from "../src/driveBackup.js";
import { openLibrary, exchange } from "../src/localLibrary.js";

it("backs up same-day edits, retries after Drive returns and restores without replacing existing reviews", async () => {
  const base = await mkdtemp(join(tmpdir(), "ff-drive-"));
  const root = join(base, "source"),
    drive = join(base, "My Drive"),
    fresh = join(base, "restore");
  try {
    const db = openLibrary(root);
    const id = "abcdefghijk";
    const file = id + ".json";
    const review = JSON.stringify({ videoId: id, version: 1, edits: [] });
    await mkdir(join(root, "reviews"));
    await writeFile(join(root, "reviews", file), review);
    const entry = { key: "reflection:" + id, value: "first", base: 0 };
    const first = exchange(db, 0, [entry]);
    await expect(saveDrive(root, drive)).rejects.toThrow();
    expect((await driveStatus(root))?.pending).toBe(true);
    await mkdir(drive);
    const name = await saveDrive(root, drive);
    expect(name).toMatch(/^ff-/);
    expect(await saveDrive(root, drive)).toBe("unchanged");
    exchange(db, 0, [{ ...entry, value: "second", base: first.ack[0]! }]);
    db.close();
    await rename(drive, drive + "-offline");
    await expect(saveDrive(root, drive)).rejects.toThrow();
    await expect(readdir(drive)).rejects.toThrow();
    await rename(drive + "-offline", drive);
    const newer = await saveDrive(root, drive);
    expect(newer).not.toEqual(name);
    expect((await driveStatus(root))?.pending).toBe(false);
    const path = join(drive, "FluentFrame", "Backups", String(first.library), newer);
    expect(await restoreDrive(fresh, path)).toBe(1);
    const restored = openLibrary(fresh);
    expect(exchange(restored, 0, []).rows[0]?.body).toBe('"second"');
    restored.close();
    const dest = join(fresh, "reviews", file);
    expect(await readFile(dest, "utf8")).toBe(review);
    await writeFile(dest, "existing");
    expect(await restoreDrive(fresh, path)).toBe(0);
    expect(await readFile(dest, "utf8")).toBe("existing");
    await writeFile(path, "truncated");
    await expect(restoreDrive(fresh, path)).rejects.toThrow("checksum");
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
