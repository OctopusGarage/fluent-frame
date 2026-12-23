import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { defineConfig } from "vite";

function copyDirectory(sourceDir: string, targetDir: string): void {
  mkdirSync(targetDir, { recursive: true });
  for (const entry of readdirSync(sourceDir)) {
    const sourcePath = join(sourceDir, entry);
    const targetPath = join(targetDir, basename(entry));
    if (statSync(sourcePath).isDirectory()) {
      copyDirectory(sourcePath, targetPath);
    } else {
      copyFileSync(sourcePath, targetPath);
    }
  }
}

export default defineConfig({
  // Inline the validator in the classic content script. The background module
  // also uses it via the shared package's compiled personal note parser.
  resolve: { alias: {
    "@fluent-frame/shared/dist/personalNotes.js": resolve(__dirname, "../../packages/shared/src/personalNotes.ts"),
    "@fluent-frame/shared/dist/pronunciation.js": resolve(__dirname, "../../packages/shared/src/pronunciation.ts"),
  } },
  define: {
    __FF_DEFAULT_TRANSLATION__: process.env.FF_BROWSER_DEFAULT === "1"
      ? JSON.stringify({engine:"chrome",mode:"quick",target:"zh-Hans",profile:"default",enhance:false})
      : "undefined",
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        background: resolve(__dirname, "src/background.ts"),
        language: resolve(__dirname, "src/language.ts"),
        content: resolve(__dirname, "src/content.ts"),
        popup: resolve(__dirname, "src/popup.ts"),
      },
      output: {
        entryFileNames: "[name].js",
      },
    },
  },
  plugins: [
    {
      name: "copy-extension-static",
      generateBundle(_, bundle) {
        // Discover the entry's static dependencies while parsing the popup.
        // Dynamically imported views stay off the startup path.
        const popup = bundle["popup.js"];
        if (!popup || popup.type !== "chunk") this.error("Missing popup entry");
        const preload = popup.imports.map(file => `<link rel="modulepreload" href="${file}">`).join("\n");
        const html = readFileSync(resolve(__dirname, "src/popup.html"), "utf8");
        this.emitFile({ type: "asset", fileName: "popup.html", source: html.replace("<head>", "<head>" + preload) });
        // Manifest scripts share a classic-script global scope after minification.
        for (const file of ["content.js", "language.js"]) {
          const chunk = bundle[file];
          if (!chunk || chunk.type !== "chunk" || chunk.imports.length) {
            this.error("Expected a self-contained content script: " + file);
          }
          chunk.code = "(() => {\n" + chunk.code + "\n})();";
        }
      },
      closeBundle() {
        mkdirSync(resolve(__dirname, "dist"), { recursive: true });
        copyFileSync(resolve(__dirname, "manifest.json"), resolve(__dirname, "dist/manifest.json"));
        copyFileSync(resolve(__dirname, "src/styles.css"), resolve(__dirname, "dist/styles.css"));
        copyDirectory(resolve(__dirname, "dictionary"), resolve(__dirname, "dist/dictionary"));
        copyDirectory(resolve(__dirname, "icons"), resolve(__dirname, "dist/icons"));
      },
    },
  ],
});
