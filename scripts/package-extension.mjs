import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const cwd = resolve("dist/release-extension");
const output = resolve("dist/fluent-frame-chrome.zip");
for (const name of ["shared", "extension"]) {
  execFileSync("pnpm", ["--filter", "@fluent-frame/" + name, "build"], {
    stdio: "inherit",
    env: { ...process.env, FF_BROWSER_DEFAULT: "1" },
  });
}
await rm(cwd, { recursive: true, force: true });
await cp("apps/extension/dist", cwd, { recursive: true });
const manifest = JSON.parse(await readFile(resolve(cwd, "manifest.json"), "utf8"));
if (manifest.manifest_version !== 3 || manifest.key || manifest.update_url)
  throw Error("Unexpected development manifest");
manifest.key = (await readFile("distribution/public-key.txt", "utf8")).trim();
await writeFile(resolve(cwd, "manifest.json"), JSON.stringify(manifest, null, 2));
await cp("distribution/welcome.html", resolve(cwd, "welcome.html"));
await cp("distribution/welcome.js", resolve(cwd, "welcome.js"));
await cp("distribution/updates.js", resolve(cwd, "updates.js"));
const popup = resolve(cwd, "popup.html");
await writeFile(popup, (await readFile(popup, "utf8")).replace("</body>", '<script type="module" src="updates.js"></script></body>'));
await cp("LICENSE", resolve(cwd, "LICENSE"));
await rm(output, { force: true });
execFileSync(
  "zip",
  [
    "-q",
    "-X",
    "-r",
    output,
    "manifest.json",
    "welcome.html", "welcome.js", "updates.js", "LICENSE",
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
