// Keep the macOS distribution unpacked so Python and its native libraries
// don't need extracting and loading from a new temporary path on every call.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";

const url = "https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp_macos.zip";
const archiveHash = "29148ce37b511c90c7df1972b0c42746b20eef22dfc307224a1364ca3b5e1991";
const treeHash = "fa5cf54b3d5ec4b79bd8dd80cff65732a89e2ac2808afb9b6c26933be56a0e51";
const digest = file => createHash("sha256").update(readFileSync(file)).digest("hex");

// Pin the complete relative file list and contents, including Python libraries.
export function inventory(dir) {
  const files = [];
  function visit(name) {
    const path = join(dir, name);
    const stat = lstatSync(path);
    if (stat.isDirectory()) {
      for (const child of readdirSync(path).sort()) visit(join(name, child));
    } else if (stat.isFile()) files.push([name, digest(path)]);
    else throw Error("Unexpected macOS runtime entry");
  }
  visit("yt-dlp");
  visit("_internal");
  return { files, hash: createHash("sha256").update(JSON.stringify(files)).digest("hex") };
}

export function prepareMacRuntime(stage, app) {
  // Older installers supply the single-file executable. Replace only this
  // staged copy, leaving the running installation intact until commit.
  rmSync(join(stage, "yt-dlp"), { force: true });
  let cached;
  try { cached = inventory(app); } catch { /* first install or incomplete cache */ }
  if (cached?.hash === treeHash && (lstatSync(join(app, "yt-dlp")).mode & 0o100)) {
    for (const [name] of cached.files) {
      const dest = join(stage, name);
      mkdirSync(dirname(dest), { recursive: true });
      linkSync(join(app, name), dest);
    }
  } else {
    const archive = join(stage, "macos.zip");
    console.log("Downloading yt-dlp for macOS...");
    execFileSync("curl", ["--proto", "=https", "--proto-redir", "=https", "-fsSL", "--retry", "3",
      "--connect-timeout", "20", "--max-time", "300", url, "-o", archive]);
    if (digest(archive) !== archiveHash) throw Error("macOS yt-dlp archive checksum failed");
    execFileSync("/usr/bin/unzip", ["-q", archive, "-d", stage]);
    rmSync(archive);
    renameSync(join(stage, "yt-dlp_macos"), join(stage, "yt-dlp"));
    chmodSync(join(stage, "yt-dlp"), 0o755);
  }
  if (inventory(stage).hash !== treeHash) throw Error("macOS yt-dlp runtime checksum failed");
}
