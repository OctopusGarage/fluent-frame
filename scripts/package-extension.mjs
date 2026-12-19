import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";

const cwd = resolve("apps/extension/dist");
const output = resolve("dist/fluent-frame-chrome.zip");
for (const name of ["shared", "extension"]) {
  execFileSync("pnpm", ["--filter", "@fluent-frame/" + name, "build"], {
    stdio: "inherit",
    env: { ...process.env, FF_BROWSER_DEFAULT: "1" },
  });
}
const manifest = JSON.parse(await readFile(resolve(cwd, "manifest.json"), "utf8"));
if (manifest.manifest_version !== 3 || manifest.key || manifest.update_url)
  throw Error("Unexpected development manifest");
await mkdir("dist", { recursive: true });
await rm(output, { force: true });
execFileSync(
  "zip",
  [
    "-q",
    "-X",
    "-r",
    output,
    "manifest.json",
    "background.js",
    "popup.html",
    "popup.js",
    "content.js",
    "language.js",
    "styles.css",
    "assets",
    "icons",
    "dictionary",
    "-x",
    "*/.DS_Store",
    "*.map",
  ],
  { cwd },
);
console.log(output);
