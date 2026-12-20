import type { DatabaseSync } from "node:sqlite";
// Keep status and translation-only requests independent of SQLite initialization.
const sqlite = () => process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { parsePersonalNotes } from "@fluent-frame/shared";
import type { HostConfig } from "./config.js";

type Change = { key: string; value: unknown; base: number };
type RecordRow = { key: string; body: string | null; rev: number };
const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const allowed = /^(savedVideo|study|mastered|reflection|reviewed|due):[\w-]{11}(:|$)|^note:[A-Za-z0-9_.:-]{1,240}$/;
function transaction<T>(db: DatabaseSync, fn: () => T) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
export function openLibrary(root: string) {
  const dir = join(root, "data");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new (sqlite().DatabaseSync)(join(dir, "library.sqlite"));
  try {
    db.exec("PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL");
    db.exec(`
      CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS records(rev INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, body TEXT);
      CREATE TABLE IF NOT EXISTS assets(id INTEGER PRIMARY KEY, path TEXT NOT NULL, hash TEXT NOT NULL,
        body TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE(path,hash));
      CREATE INDEX IF NOT EXISTS latest_asset ON assets(path,id DESC);
      CREATE TABLE IF NOT EXISTS cards(asset INTEGER REFERENCES assets(id), phrase TEXT, meaning TEXT, cue INTEGER);
      CREATE INDEX IF NOT EXISTS by_phrase ON cards(phrase COLLATE NOCASE);
    `);
    db.prepare("INSERT OR IGNORE INTO meta VALUES('identity',?)").run(randomUUID());
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}

function storeAsset(db: DatabaseSync, path: string, body: string) {
  const parsed = JSON.parse(body);
  const hash = digest(body);
  const result = db
    .prepare("INSERT OR IGNORE INTO assets(path,hash,body,created) VALUES(?,?,?,?)")
    .run(path, hash, body, Date.now());
  if (!result.changes) return;
  if (path.endsWith("/result.json")) {
    if (!Array.isArray(parsed.phrases) || !Array.isArray(parsed.subtitles)) throw Error("Invalid material");
    const insert = db.prepare("INSERT INTO cards VALUES(?,?,?,?)");
    for (const card of parsed.phrases) insert.run(result.lastInsertRowid, card.phrase, card.meaningZh, card.cueId);
  } else if (typeof parsed.captionText !== "string") throw Error("Invalid source");
}

// Only manage the standard helper directory. Never infer a data root from a custom cache.
function assetLocation(file: string) {
  const parts = file.split(sep);
  const i = parts.lastIndexOf(".fluent-frame");
  if (i < 0 || parts[i + 1] !== "cache") return;
  return { root: parts.slice(0, i + 1).join(sep), path: parts.slice(i + 2).join("/") };
}
export function archive(file: string, data: unknown) {
  const location = assetLocation(file);
  if (!location) return;
  const db = openLibrary(location.root);
  try {
    transaction(db, () => storeAsset(db, location.path, JSON.stringify(data)));
  } finally {
    db.close();
  }
}
export function archived(file: string) {
  const location = assetLocation(file);
  if (!location || !existsSync(join(location.root, "data", "library.sqlite"))) return;
  const db = openLibrary(location.root);
  try {
    return db.prepare("SELECT body FROM assets WHERE path=? ORDER BY id DESC LIMIT 1").get(location.path)?.body as
      | string
      | undefined;
  } finally {
    db.close();
  }
}

export function migrate(db: DatabaseSync, config: HostConfig) {
  if (db.prepare("SELECT 1 FROM meta WHERE key='migrated'").get()) return;
  const files = existsSync(config.cacheDir)
    ? readdirSync(config.cacheDir, { recursive: true, withFileTypes: true }).filter(
        (f) => f.isFile() && ["captions.json", "result.json"].includes(f.name),
      )
    : [];
  for (const file of files) {
    const name = join(file.parentPath, file.name);
    const path = relative(config.cacheDir, name).split(sep).join("/");
    const body = JSON.stringify(JSON.parse(readFileSync(name, "utf8")));
    transaction(db, () => storeAsset(db, path, body));
  }
  const notes = existsSync(config.notesFile)
    ? parsePersonalNotes(JSON.parse(readFileSync(config.notesFile, "utf8")).notes)
    : [];
  transaction(db, () => {
    for (const note of notes)
      db.prepare("INSERT OR IGNORE INTO records(key,body) VALUES(?,?)").run("note:" + note.id, JSON.stringify(note));
    db.exec("INSERT OR IGNORE INTO meta VALUES('migrated','1')");
  });
}

function encode(change: Change) {
  const { key, value, base } = change;
  if (typeof key !== "string" || !allowed.test(key) || key.length > 12000 || !Number.isSafeInteger(base) || base < 0)
    throw Error("Invalid library change");
  if (value === null) return null;
  const body = JSON.stringify(value);
  if (!body || Buffer.byteLength(body) > 128000) throw Error("Invalid library value");
  if (key.startsWith("note:")) {
    if ("note:" + parsePersonalNotes([value])[0]?.id !== key) throw Error("Note mismatch");
  } else if (/^(due|reviewed):/.test(key)) {
    if (!Number.isSafeInteger(value)) throw Error("Invalid timestamp");
  } else if (key.startsWith("reflection:")) {
    if (typeof value !== "string" || value.length > 4000) throw Error("Invalid reflection");
  } else {
    const entry = value as { videoId: string; title: string; phrase: string };
    if (
      entry.videoId !== key.split(":")[1] ||
      typeof (key.startsWith("savedVideo:") ? entry.title : entry.phrase) !== "string"
    )
      throw Error("Invalid entry");
  }
  return body;
}

export function exchange(db: DatabaseSync, cursor: number, changes: Change[], identity?: string) {
  if (!Array.isArray(changes) || changes.length > 100 || !Number.isSafeInteger(cursor) || cursor < 0)
    throw Error("Invalid request");
  return transaction(db, () => {
    const library = db.prepare("SELECT value FROM meta WHERE key='identity'").get()!.value;
    if (identity && identity !== library) throw Error("Different library");
    const ack: number[] = [];
    const read = db.prepare("SELECT rev,body FROM records WHERE key=?");
    const write = db.prepare("INSERT OR REPLACE INTO records(key,body) VALUES(?,?)");
    for (const change of changes) {
      const body = encode(change);
      const current = read.get(change.key);
      if (current && current.body === body) ack.push(Number(current.rev));
      else if ((current?.rev ?? 0) !== change.base) ack.push(-1);
      else ack.push(Number(write.run(change.key, body).lastInsertRowid));
    }
    const rows: RecordRow[] = [];
    let bytes = 0;
    for (const item of db
      .prepare("SELECT rev,key,body FROM records WHERE rev>? ORDER BY rev LIMIT 101")
      .iterate(cursor)) {
      bytes += Buffer.byteLength(JSON.stringify(item));
      if (bytes > 500000 || rows.length === 100) break;
      rows.push(item as RecordRow);
    }
    return {
      library,
      ack,
      rows,
      more: !!db.prepare("SELECT 1 FROM records WHERE rev>?").get(rows.at(-1)?.rev ?? cursor),
    };
  });
}

export async function snapshot(db: DatabaseSync, root: string, manual: boolean) {
  const dir = join(root, "backups");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const day = new Date().toISOString().slice(0, 10);
  const name = manual ? "manual-" + Date.now() + "-" + randomUUID() + ".sqlite" : "daily-" + day + ".sqlite";
  const dest = join(dir, name);
  if (!manual && existsSync(dest)) return name;
  const tmp = dest + "." + randomUUID() + ".tmp";
  try {
    await sqlite().backup(db, tmp);
    const check = new (sqlite().DatabaseSync)(tmp);
    try {
      // Ship one self-contained file without WAL sidecars.
      check.exec("PRAGMA journal_mode=DELETE");
      if (check.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok") throw Error("Backup failed");
    } finally {
      check.close();
    }
    renameSync(tmp, dest);
  } finally {
    for (const suffix of ["", "-shm", "-wal"]) rmSync(tmp + suffix, { force: true });
  }
  if (!manual)
    for (const file of readdirSync(dir)
      .filter((x) => /^daily-\d{4}-\d\d-\d\d\.sqlite$/.test(x))
      .sort()
      .slice(0, -7))
      rmSync(join(dir, file), { force: true });
  return name;
}

export async function libraryRequest(
  config: HostConfig,
  request: {
    cursor: number;
    changes: Change[];
    identity?: string;
    backup?: boolean;
    restore?: string;
    query?: string;
    after?: number;
  },
) {
  const db = openLibrary(config.dataDir);
  try {
    // Restore must never mutate an unrelated library before the sync check.
    if (request.identity && request.identity !== db.prepare("SELECT value FROM meta WHERE key='identity'").get()!.value)
      throw Error("Different library");
    migrate(db, config);
    if (request.query !== undefined) return { ok: true, cards: queryCards(db, request.query, request.after) };
    if (request.restore) await restoreLibrary(db, config.dataDir, request.restore);
    const result = exchange(db, request.cursor, request.changes, request.identity);
    const name = await snapshot(db, config.dataDir, request.backup === true);
    const drive = await (await import("./driveBackup.js")).driveStatus(config.dataDir);
    const stats = db
      .prepare(
        "SELECT (SELECT count(*) FROM records WHERE body IS NOT NULL) records,(SELECT count(*) FROM assets) assets",
      )
      .get();
    const backups = readdirSync(join(config.dataDir, "backups"))
      .filter((x) => /^(daily|manual)-[0-9a-f-]+\.sqlite$/.test(x))
      .sort()
      .reverse()
      .slice(0, 100);
    return {
      ok: true,
      ...result,
      ...stats,
      backups,
      backup: name,
      ...(drive ? { drive: { saved: drive.saved, pending: drive.pending } } : {}),
      bytes: statSync(join(config.dataDir, "data", "library.sqlite")).size,
    };
  } finally {
    db.close();
  }
}

// Restores are additive. Existing edits win, and tombstones may be restored
// only by this explicit operation. No snapshot paths are used for disk I/O.
export async function restoreLibrary(db: DatabaseSync, root: string, name: string) {
  if (!/^(daily|manual)-[0-9a-f-]+\.sqlite$/.test(name)) throw Error("Invalid backup");
  const source = new (sqlite().DatabaseSync)(join(root, "backups", name), { readOnly: true, allowExtension: false });
  try {
    source.exec("PRAGMA trusted_schema=OFF");
    if (source.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok") throw Error("Corrupt backup");
    await snapshot(db, root, true);
    return transaction(db, () => {
      let restored = 0;
      for (const row of source.prepare("SELECT key,body FROM records WHERE body IS NOT NULL").iterate()) {
        const key = String(row.key);
        if (db.prepare("SELECT 1 FROM records WHERE key=? AND body IS NOT NULL").get(key)) continue;
        const body = encode({ key, base: 0, value: JSON.parse(String(row.body)) });
        db.prepare("INSERT OR REPLACE INTO records(key,body) VALUES(?,?)").run(key, body);
        restored++;
      }
      const existing = new Set(
        db
          .prepare("SELECT DISTINCT path FROM assets")
          .all()
          .map((r) => r.path),
      );
      for (const row of source.prepare("SELECT path,body,hash FROM assets ORDER BY id").iterate()) {
        const body = String(row.body);
        if (digest(body) !== row.hash) throw Error("Corrupt material");
        if (!existing.has(row.path)) {
          storeAsset(db, String(row.path), body);
          restored++;
        }
      }
      return restored;
    });
  } finally {
    source.close();
  }
}

export function queryCards(db: DatabaseSync, query: string, after = 0) {
  if (typeof query !== "string" || query.length > 160 || !Number.isSafeInteger(after) || after < 0)
    throw Error("Invalid search");
  return db
    .prepare(
      `SELECT cards.rowid AS id,substr(phrase,1,300) phrase,substr(meaning,1,300) meaning,
    substr(path,1,240) path, cue FROM cards JOIN assets ON assets.id=cards.asset
    WHERE cards.rowid>? AND (instr(lower(phrase),lower(?)) OR instr(meaning,?))
    ORDER BY cards.rowid LIMIT 50`,
    )
    .all(after, query, query);
}

export function archivedSummaries(cache: string, version: string) {
  const location = assetLocation(join(cache, "placeholder"));
  if (!location || !existsSync(join(location.root, "data", "library.sqlite"))) return [];
  const prefix = location.path.slice(0, -"placeholder".length);
  const db = openLibrary(location.root);
  try {
    const result = [];
    const seen = new Set<string>();
    for (const row of db
      .prepare(
        `SELECT path,json_extract(body,'$.generatedAt') generated,
        json_array_length(body,'$.subtitles') subtitles,json_array_length(body,'$.phrases') phrases
        FROM assets WHERE path LIKE '%/result.json' ORDER BY id DESC`,
      )
      .iterate()) {
      const path = String(row.path);
      if (!path.startsWith(prefix) || seen.has(path)) continue;
      const [videoId, captionLanguage, v, file, ...rest] = path.slice(prefix.length).split("/");
      if (
        !videoId ||
        !captionLanguage ||
        v !== version ||
        file !== "result.json" ||
        rest.length ||
        !/^[\w-]{11}$/.test(videoId) ||
        !/^\w[-\w]*$/.test(captionLanguage)
      )
        continue;
      seen.add(path);
      result.push({
        videoId,
        captionLanguage,
        workflowVersion: version,
        generatedAt: String(row.generated),
        sortAt: String(row.generated),
        subtitleCount: Number(row.subtitles),
        phraseCount: Number(row.phrases),
      });
    }
    return result;
  } finally {
    db.close();
  }
}
