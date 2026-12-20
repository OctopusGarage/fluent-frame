import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync, backup } from "node:sqlite";
import { createReadStream, createWriteStream, realpathSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { createGzip, createGunzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { loadHostConfig } from "./config.js";
import { openLibrary, migrate, restoreLibrary } from "./localLibrary.js";
import { writeJsonFileAtomically } from "./jsonFile.js";

const reviewName = /^[\w-]{11}\.json$/;
const packName = /^ff-(\d{13})-([a-f0-9]{64})\.sqlite\.gz$/;
type State = { history?: string[]; revision?: string; saved?: number; file?: string; pending?: boolean };

export async function driveStatus(root: string): Promise<State | undefined> {
  try {
    const { saved, pending, file, revision, history } = JSON.parse(
      await readFile(join(root, "drive-status.json"), "utf8"),
    );
    return { saved, pending, file, revision, history };
  } catch {
    return undefined;
  }
}

async function checksum(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

function check(db: DatabaseSync) {
  db.exec("PRAGMA trusted_schema=OFF");
  if (db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok") throw Error("Invalid backup");
}

// Only the local command can select a destination. Never accept arbitrary paths from Chrome.
export async function saveDrive(root: string, drive: string) {
  const status = join(root, "drive-status.json");
  const previous = await driveStatus(root);
  const db = openLibrary(root);
  const tmp = await mkdtemp(join(root, ".drive-"));
  try {
    if (!(await stat(drive)).isDirectory()) throw Error("Drive unavailable");
    const identity = String(db.prepare("SELECT value FROM meta WHERE key='identity'").get()!.value);
    if (!/^[a-f0-9-]{36}$/.test(identity)) throw Error("Invalid library ID");
    const dir = join(drive, "FluentFrame", "Backups", identity);
    const reviews = new Map<string, string>();
    const folder = join(root, "reviews");
    const entries = await readdir(folder, { withFileTypes: true }).catch((e) => {
      if (e.code === "ENOENT") return [];
      throw e;
    });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isFile() || !reviewName.test(entry.name)) continue;
      const body = await readFile(join(folder, entry.name), "utf8");
      if (Buffer.byteLength(body) > 262144 || JSON.parse(body).videoId + ".json" !== entry.name)
        throw Error("Invalid review");
      reviews.set(entry.name, body);
    }
    const rev = db.prepare("SELECT (SELECT max(rev) FROM records) r, (SELECT max(id) FROM assets) a").get();
    const revision = createHash("sha256")
      .update(JSON.stringify([dir, rev, [...reviews]]))
      .digest("hex");
    if (
      previous?.revision === revision &&
      previous.file &&
      packName.test(previous.file) &&
      (await stat(join(dir, previous.file)).then(
        (s) => s.isFile(),
        () => false,
      ))
    ) {
      if (previous.pending) await writeJsonFileAtomically(status, { ...previous, pending: false });
      return "unchanged";
    }
    const path = join(tmp, "copy.sqlite");
    await backup(db, path);
    const copy = new DatabaseSync(path);
    try {
      copy.exec("PRAGMA journal_mode=DELETE; CREATE TABLE backup_reviews(name TEXT PRIMARY KEY, body TEXT NOT NULL)");
      const insert = copy.prepare("INSERT INTO backup_reviews VALUES(?,?)");
      for (const [key, body] of reviews) insert.run(key, body);
      check(copy);
      copy.exec("VACUUM");
    } finally {
      copy.close();
    }
    const gz = path + ".gz";
    await pipeline(createReadStream(path), createGzip(), createWriteStream(gz, { mode: 0o600 }));
    const hash = await checksum(gz);
    const saved = Date.now(),
      file = "ff-" + saved + "-" + hash + ".sqlite.gz";
    for (const folder of [join(drive, "FluentFrame"), join(drive, "FluentFrame", "Backups"), dir]) {
      await mkdir(folder, { mode: 0o700 }).catch((e) => {
        if (e.code !== "EEXIST") throw e;
      });
    }
    const part = join(dir, "." + randomUUID() + ".part");
    try {
      await pipeline(createReadStream(gz), createWriteStream(part, { flags: "wx", mode: 0o600 }));
      if ((await checksum(part)) !== hash) throw Error("Drive copy failed");
      await rename(part, join(dir, file));
    } finally {
      await rm(part, { force: true });
    }
    // Only prune versions recorded as our own on this device, never other files.
    const history = [file];
    const periods = new Set<string>();
    for (const old of Array.isArray(previous?.history) ? previous.history : []) {
      const match = typeof old === "string" && packName.exec(old);
      if (!match || old === file) continue;
      const date = new Date(Number(match[1]));
      const days = (saved - date.getTime()) / 86400000;
      const bucket =
        days < 7
          ? date.toISOString().slice(0, 10)
          : days < 35
            ? "w" + Math.floor(date.getTime() / 604800000)
            : days < 186
              ? date.toISOString().slice(0, 7)
              : "";
      if (history.length < 7 || (bucket && !periods.has(bucket))) {
        history.push(old);
        periods.add(bucket);
      } else {
        await rm(join(dir, old), { force: true }).catch(() => history.push(old));
      }
    }
    await writeJsonFileAtomically(status, { revision, saved, file, pending: false, history });
    return file;
  } catch (e) {
    await writeJsonFileAtomically(status, { ...previous, pending: true });
    throw e;
  } finally {
    db.close();
    await rm(tmp, { recursive: true, force: true });
  }
}

export async function restoreDrive(root: string, file: string) {
  const match = packName.exec(basename(file));
  if (!match || (await checksum(file)) !== match[2]) throw Error("Backup checksum mismatch");
  const backups = join(root, "backups");
  await mkdir(backups, { recursive: true, mode: 0o700 });
  const name = "manual-" + Date.now() + "-" + randomUUID() + ".sqlite";
  const path = join(backups, name);
  try {
    await pipeline(createReadStream(file), createGunzip(), createWriteStream(path, { flags: "wx", mode: 0o600 }));
    const source = new DatabaseSync(path, { readOnly: true, allowExtension: false });
    const reviews = new Map<string, string>();
    try {
      check(source);
      for (const r of source.prepare("SELECT name,body FROM backup_reviews").iterate()) {
        if (
          typeof r.name !== "string" ||
          !reviewName.test(r.name) ||
          typeof r.body !== "string" ||
          Buffer.byteLength(r.body) > 262144 ||
          JSON.parse(r.body).videoId + ".json" !== r.name
        )
          throw Error("Invalid review");
        reviews.set(r.name, r.body);
      }
    } finally {
      source.close();
    }
    const db = openLibrary(root);
    try {
      const restored = await restoreLibrary(db, root, name);
      await mkdir(join(root, "reviews"), { recursive: true, mode: 0o700 });
      for (const [key, body] of reviews)
        await writeFile(join(root, "reviews", key), body, { flag: "wx", mode: 0o600 }).catch((e) => {
          if (e.code !== "EEXIST") throw e;
        });
      return restored;
    } finally {
      db.close();
    }
  } finally {
    await rm(path, { force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const config = loadHostConfig();
  const [op, location] = process.argv.slice(2);
  if (!location || !["save", "restore"].includes(op ?? "")) throw Error("Specify save FOLDER or restore FILE");
  const db = openLibrary(config.dataDir);
  try {
    migrate(db, config);
  } finally {
    db.close();
  }
  console.log(
    op === "save"
      ? await saveDrive(config.dataDir, resolve(location))
      : await restoreDrive(config.dataDir, resolve(location)),
  );
}
