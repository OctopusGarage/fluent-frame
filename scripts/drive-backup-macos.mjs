// Per-user macOS scheduler. Bind an explicit folder, never guess the Google account.
import { execFileSync } from "node:child_process";
import { accessSync, existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const home = homedir();
const label = "com.fluentframe.drive-backup";
const domain = "gui/" + process.getuid();
const folder = join(home, "Library", "LaunchAgents");
const plist = join(folder, label + ".plist");
const packaged = new URL("./host-runtime/driveBackup.js", import.meta.url);
const worker = existsSync(packaged) ? fileURLToPath(packaged) : join(home, ".fluent-frame", "host", "native-host", "driveBackup.js");
const node = !existsSync(packaged) && existsSync("/opt/homebrew/bin/node") ? "/opt/homebrew/bin/node" : process.execPath;
const launch = (...args) => execFileSync("/bin/launchctl", args, { stdio: "pipe" });
const [op, path] = process.argv.slice(2);
if (process.platform !== "darwin" || !["enable", "disable"].includes(op))
  throw Error("Use enable FOLDER or disable on macOS");
function unload() {
  try {
    launch("print", domain + "/" + label);
  } catch {
    return;
  }
  launch("bootout", domain + "/" + label);
}
if (op === "disable") {
  unload();
  rmSync(plist, { force: true });
  rmSync(join(home, ".fluent-frame", "drive-status.json"), { force: true });
} else {
  if (!path || !statSync(path).isDirectory()) throw Error("Choose an existing Drive folder");
  accessSync(worker);
  const target = resolve(path);
  mkdirSync(folder, { recursive: true });
  const tmp = plist + "." + process.pid;
  const config = {
    Label: label,
    ProgramArguments: [node, worker, "save", target],
    RunAtLoad: true,
    StartInterval: 300,
    ProcessType: "Background",
    LowPriorityIO: true,
    EnvironmentVariables: { HOME: home },
  };
  try {
    writeFileSync(tmp, JSON.stringify(config), { mode: 0o600, flag: "wx" });
    execFileSync("/usr/bin/plutil", ["-convert", "xml1", tmp]);
    unload();
    renameSync(tmp, plist);
    launch("bootstrap", domain, plist);
  } finally {
    rmSync(tmp, { force: true });
  }
}
