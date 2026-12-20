import { accessSync, constants, symlinkSync, readdirSync, existsSync, readFileSync, writeFileSync, mkdirSync, renameSync, rmSync, mkdtempSync, copyFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const win = process.platform === "win32";
const mac = process.platform === "darwin";
const home = homedir();
const root = join(home, ".fluent-frame");
const app = join(root, "release");
const name = "com.octopusgarage.fluent_frame";
const reg = "HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\" + name;
const manifest = win ? join(app, name + ".json") : join(mac
  ? join(home, "Library/Application Support/Google/Chrome")
  : join(process.env.XDG_CONFIG_HOME || join(home, ".config"), "google-chrome"), "NativeMessagingHosts", name + ".json");
const suffix = win ? ".exe" : "";
const launcher = win ? "host.cmd" : "host";
const cmd = process.argv[2];
const read = file => JSON.parse(readFileSync(file, "utf8"));
const descriptor = dir => read(join(dir, "extension/manifest.json"));
function origin(dir) {
  const key = Buffer.from(descriptor(dir).key, "base64");
  const id = createHash("sha256").update(key).digest("hex").slice(0, 32)
    .replace(/./g, c => String.fromCharCode(97 + parseInt(c, 16)));
  if (id !== "fbcgdojldongiioanlbmjdofkjcmhhmb") throw Error("Unexpected extension ID");
  return "chrome-extension://" + id + "/";
}
function registry(...args) {
  return execFileSync("reg.exe", args, { encoding: "utf8", windowsHide: true, stdio: ["ignore","pipe","pipe"] });
}
function registered() {
  if (!win) return existsSync(manifest) && read(manifest).path === join(app, launcher);
  try { return registry("query", reg, "/ve").includes(manifest); } catch { return false; }
}
function health(dir, checkRuntime = true) {
  const node = join(dir, "node" + suffix);
  const yt = join(dir, "yt-dlp" + suffix);
  const msg = Buffer.from(JSON.stringify({ id: "doctor", type: "healthCheck" }));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(msg.length);
  const out = execFileSync(node, [join(dir, "host-runtime/index.js")], {
    env: { ...process.env, FF_YTDLP_PATH: yt }, input: Buffer.concat([size, msg]), timeout: 20000,
  });
  const reply = JSON.parse(out.subarray(4, 4 + out.readUInt32LE()).toString());
  if (!reply.health?.checks?.ytDlp) throw Error("Helper health check failed");
  origin(dir);
  if (!checkRuntime) return;
  const version = execFileSync(yt, ["--version"], { encoding: "utf8", timeout: 60000 }).trim();
  console.log("FluentFrame", descriptor(dir).version, "· yt-dlp", version, "· optional tools", reply.health.checks);
}
function writeAtomic(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = file + "." + process.pid;
  writeFileSync(tmp, value, { mode: 0o600, flag: "wx" });
  renameSync(tmp, file);
}
function ensureIdle() {
  const users = join(root, ".host-users");
  if (!existsSync(users)) return;
  for (const pid of readdirSync(users)) {
    if (!/^[1-9]\d*$/.test(pid)) continue;
    try { process.kill(Number(pid), 0); }
    catch (error) {
      if (error.code !== "ESRCH") throw error;
      rmSync(join(users, pid), { force: true });
      continue;
    }
    throw Error("FF_HOST_BUSY: finish active jobs and retry.");
  }
}
function install() {
  const stage = import.meta.dirname;
  const old = existsSync(app);
  if (old && (!existsSync(join(app, ".managed")) || origin(app) !== origin(stage))) throw Error("Unmanaged installation");
  if (win && !registered()) {
    const prior = spawnSync("reg.exe", ["query",reg,"/ve"]);
    if (prior.status === 0) throw Error("Another host is registered. Unlink it before installing.");
  }
  const version = descriptor(stage).version;
  if (process.env.FF_TARGET_VERSION && version !== process.env.FF_TARGET_VERSION) throw Error("Release changed. Check again.");
  if (old && version.localeCompare(descriptor(app).version, "en", { numeric: true }) < 0) throw Error("Downgrade refused");
  const host = join(app, launcher);
  const origins = [origin(stage)];
  const backup = join(app, "previous-manifest.json");
  if (!win && existsSync(manifest)) {
    const previous = registered() ? backup : manifest;
    if (existsSync(previous)) {
      const previousHost = read(previous);
      if (previousHost.name !== name) throw Error("Unexpected existing registration");
      copyFileSync(previous, join(stage, "previous-manifest.json"));
      for (const entry of previousHost.allowed_origins ?? []) {
        if (/^chrome-extension:\/\/[a-p]{32}\/$/.test(entry) && !origins.includes(entry)) origins.push(entry);
      }
    }
  }
  const content = JSON.stringify({name, description:"FluentFrame", type:"stdio", path:host, allowed_origins:origins});
  if (win) writeFileSync(join(stage, name + ".json"), content);
  writeFileSync(join(stage, ".managed"), name);
  const tmp = mkdtempSync(join(root, ".rollback-"));
  const before = join(tmp, "release");
  if (old) renameSync(app, before);
  try {
    renameSync(stage, app);
    if (old) health(app, false);
    if (win) registry("add",reg,"/ve","/t","REG_SZ","/d",manifest,"/f");
    else writeAtomic(manifest, content);
  } catch (error) {
    if (existsSync(app)) renameSync(app, stage);
    if (old) renameSync(before, app);
    throw error;
  }
  rmSync(tmp, { recursive: true, force: true });
  console.log("Chrome → chrome://extensions → Developer mode → Load unpacked (or Reload)");
  console.log(join(app, "extension"));
  console.log("CLI:", join(app, win ? "fluentframe.ps1" : "fluentframe"), "doctor | version | update | uninstall");
}
if (cmd === "install") {
  const stage = import.meta.dirname;
  ensureIdle();
  if (mac) {
    // 0.1.0/1 installers stage a standalone binary. Never execute that copy.
    const prefixes = process.arch === "arm64" ? ["/opt/homebrew", "/usr/local"] : ["/usr/local"];
    const yt = prefixes.map(prefix => join(prefix, "bin/yt-dlp")).find(file => {
      try { accessSync(file, constants.X_OK); return true; } catch { return false; }
    });
    if (!yt) throw Error("Install yt-dlp with Homebrew first (brew install yt-dlp), then rerun setup.");
    rmSync(join(stage, "yt-dlp"), { force: true });
    symlinkSync(yt, join(stage, "yt-dlp"));
  }
  health(stage, !mac && process.env.FF_REUSED_RUNTIME !== "1");
  if (!win) {
    const hashes = (mac ? ["node"] : ["node", "yt-dlp"]).map(file =>
      createHash("sha256").update(readFileSync(join(stage, file))).digest("hex") + "  " + file);
    writeFileSync(join(stage, "runtime.sha256"), hashes.join("\n") + "\n");
  }
  const lock = join(root, ".commit-lock");
  mkdirSync(lock);
  try {
    ensureIdle();
    install();
  } finally { rmSync(lock, { recursive: true, force: true }); }
}
else if (cmd === "version") console.log(descriptor(app).version);
else if (cmd === "doctor") {
  health(app);
  if (!registered() || !read(manifest).allowed_origins.includes(origin(app))) throw Error("Registration missing. Reinstall the helper.");
  console.log("Chrome registration OK");
} else if (cmd === "uninstall") {
  if (readFileSync(join(app, ".managed"), "utf8") !== name) throw Error("Unmanaged installation");
  if (mac) {
    const plist = join(home, "Library", "LaunchAgents", "com.fluentframe.drive-backup.plist");
    if (existsSync(plist)) {
      const worker = execFileSync("/usr/bin/plutil", ["-extract", "ProgramArguments.1", "raw", plist], {encoding:"utf8"}).trim();
      if (worker === join(app, "host-runtime", "driveBackup.js"))
        execFileSync(process.execPath, [join(app, "drive-backup-macos.mjs"), "disable"]);
    }
  }
  if (registered()) {
    const backup = join(app, "previous-manifest.json");
    if (win) registry("delete",reg,"/ve","/f");
    else if (existsSync(backup)) writeAtomic(manifest, readFileSync(backup));
    else rmSync(manifest);
  }
  if (!win) rmSync(app, { recursive: true });
  console.log("Remove FluentFrame in chrome://extensions after exporting your study records. Cache, notes and settings retained.");
} else throw Error("Expected install, doctor, version or uninstall");
