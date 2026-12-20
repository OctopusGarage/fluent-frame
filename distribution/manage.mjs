import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync, rmSync, mkdtempSync, copyFileSync } from "node:fs";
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
function health(dir) {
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
  const version = execFileSync(yt, ["--version"], { encoding: "utf8", timeout: 30000 }).trim();
  console.log("FluentFrame", descriptor(dir).version, "· yt-dlp", version, "· optional tools", reply.health.checks);
  origin(dir);
}
function writeAtomic(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = file + "." + process.pid;
  writeFileSync(tmp, value, { mode: 0o600, flag: "wx" });
  renameSync(tmp, file);
}
function install() {
  const stage = import.meta.dirname;
  const old = existsSync(app);
  if (old && (!existsSync(join(app, ".managed")) || origin(app) !== origin(stage))) throw Error("Unmanaged installation");
  if (win && !registered()) {
    const prior = spawnSync("reg.exe", ["query",reg,"/ve"]);
    if (prior.status === 0) throw Error("Another host is registered. Unlink it before installing.");
  }
  health(stage);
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
  console.log("CLI:", join(app, win ? "fluentframe.cmd" : "fluentframe"), "doctor | version | update | uninstall");
}
if (cmd === "install") install();
else if (cmd === "version") console.log(descriptor(app).version);
else if (cmd === "doctor") {
  health(app);
  if (!registered() || !read(manifest).allowed_origins.includes(origin(app))) throw Error("Registration missing. Reinstall the helper.");
  console.log("Chrome registration OK");
} else if (cmd === "uninstall") {
  if (readFileSync(join(app, ".managed"), "utf8") !== name) throw Error("Unmanaged installation");
  if (registered()) {
    const backup = join(app, "previous-manifest.json");
    if (win) registry("delete",reg,"/ve","/f");
    else if (existsSync(backup)) writeAtomic(manifest, readFileSync(backup));
    else rmSync(manifest);
  }
  if (!win) rmSync(app, { recursive: true });
  console.log("Remove FluentFrame in chrome://extensions after exporting your study records. Cache, notes and settings retained.");
} else throw Error("Expected install, doctor, version or uninstall");
