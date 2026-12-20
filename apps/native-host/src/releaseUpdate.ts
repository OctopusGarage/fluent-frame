import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const root = join(homedir(), ".fluent-frame");
const app = join(root, "release");
const lease = join(root, ".host-users", String(process.pid));
const origin = "chrome-extension://fbcgdojldongiioanlbmjdofkjcmhhmb/";

// Publish before checking the install lock. The installer takes the lock before
// scanning leases, so either the new reader or the writer must back off.
export function enterRelease() {
  if (process.env.FF_MANAGED_HOST !== "1") return;
  mkdirSync(join(root, ".host-users"), { recursive: true });
  writeFileSync(lease, "");
  process.once("exit", () => rmSync(lease, { force: true }));
  if (existsSync(join(root, ".commit-lock"))) throw Error("FluentFrame is updating. Retry shortly.");
}

export function updateRelease(target: unknown) {
  if (process.env.FF_MANAGED_HOST !== "1" || process.argv[2] !== origin || process.platform === "win32" ||
      typeof target !== "string" || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(target)) return { status: "unsupported" };
  const version = JSON.parse(readFileSync(join(app, "extension/manifest.json"), "utf8")).version;
  if (target.localeCompare(version, "en", { numeric: true }) <= 0) return { status: "reload", version };
  rmSync(lease, { force: true });
  try {
    execFileSync("/bin/bash", [join(app, "install.sh")], {
      cwd: root, stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, FF_NO_OPEN: "1", FF_TARGET_VERSION: target, FF_MANAGED_HOST: "" },
    });
    return { status: "reload", version: target };
  } catch (error) {
    const busy = String((error as { stderr?: Buffer }).stderr).includes("FF_HOST_BUSY");
    return { status: busy ? "busy" : "failed" };
  }
}
