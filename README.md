# FluentFrame

**FluentFrame is an open-source Chrome extension for bilingual YouTube subtitles.** Translate English captions on device, replay a phrase in context and export your study notes to Anki.

[YouTube 中英双语字幕与英语学习插件 · 中文官网](https://octopusgarage.github.io/fluent-frame/zh.html) · [Do I need an API key or a helper?](https://octopusgarage.github.io/fluent-frame/#faq)

[简体中文](README.zh-CN.md) · [Interactive demo](https://octopusgarage.github.io/fluent-frame/) · [Quick start](#quick-start) · [Handbook](docs/handbook.md) · [Report an issue](https://github.com/OctopusGarage/fluent-frame/issues)

[![FluentFrame interactive example with English and Chinese captions and a pronunciation hint](site/preview.png)](https://octopusgarage.github.io/fluent-frame/#demo)

The full helper stores your learning library on this computer. On macOS you can [enable automatic Google Drive backups and restore a snapshot](docs/translation.md#google-drive-for-desktop-on-macos). Backups contain private data and are not encrypted.

## Quick start

[Download Chrome ZIP](https://github.com/OctopusGarage/fluent-frame/releases/latest/download/fluent-frame-chrome.zip) · [Full installer](https://octopusgarage.github.io/fluent-frame/#install) · [Update, migrate or uninstall](docs/distribution.md)

[Copy an AI prompt to install or update FluentFrame](https://octopusgarage.github.io/fluent-frame/#ai-setup) · Paste it into a local agent or chat assistant for guidance.

For live captions, choose a video with English CC. No API key is needed for Chrome Translator on supported devices. Extract the ZIP into a permanent folder. Open `chrome://extensions`, enable Developer mode and load that folder unpacked. Pin FluentFrame and follow the welcome page. No build tools required.

For full videos or AI notes, use the helper installer. On macOS, first install yt-dlp with Homebrew (`brew install yt-dlp`). The installer includes the extension and registers the helper for the release ID. You still need to load the folder once in Chrome.

## Build from source

Use desktop Chrome, Git, Node.js 24+ and pnpm 10. Start with Chrome Translator for live captions on supported devices.

```sh
git clone https://github.com/OctopusGarage/fluent-frame.git
cd fluent-frame
pnpm run setup --browser-only
```

1. Open `chrome://extensions`, enable **Developer mode** and choose **Load unpacked**. Select `apps/extension/dist`.
2. Open FluentFrame, choose **Chrome Translator** and a target language, then apply settings. Keep the popup open while the language pack downloads.
3. Open a YouTube video with English CC. Turn on captions and start translation from the FluentFrame panel.

Switch the interface between English and 简体中文 in the popup. This leaves your subtitle language unchanged.

## Choose a setup

On the current YouTube tab, FluentFrame checks the cache and then tries English captions from the player using the browser session. The local helper receives timed text without cookies. Keep yt-dlp installed for queued videos and as a fallback. [How caption sources work](docs/translation.md#where-full-video-captions-come-from)

Run **one** setup command from the repository root. Full-video modes require the local helper and `yt-dlp`. Follow the installer to link the Chrome extension ID.

| Goal | Command | How it works |
| --- | --- | --- |
| Live captions | `pnpm run setup --browser-only` | Chrome translates visible English captions on your device. |
| Full video | `pnpm run setup --translation-only` | Choose Apple, Google or an OpenAI-compatible model. A configured model can also generate study notes. |
| Study with a CLI | `pnpm local:install` | Sign in to Codex or Claude CLI, then generate bilingual subtitles and Chinese explanations. |

Apple requires macOS 15+, Xcode Command Line Tools and downloaded languages. Online providers receive caption text and may charge for usage. Check the [provider guide](docs/translation.md) before selecting a service.

## From video to vocabulary

- **Save** a recommendation by right-clicking it. Open **Library → Saved** to resume playback or import a playlist. Saving a bookmark does not download the video.
- **Study** a phrase alongside its original sentence. Selected words include pronunciation hints. Foundation shows all cards, Standard skips basic cards and Advanced shows only advanced cards.
- **Review** in Study records. Mark phrases as known, write reflections or export a filtered set to Markdown, CSV or Anki-compatible TSV.

Playback positions stay in Chrome. The full helper also saves bookmarks and study records on this computer. Export a backup before uninstalling. The [handbook](docs/handbook.md#review-and-resume) explains what backups include.

## Development

Edit [the bilingual website template](scripts/site/home.html) and run `node scripts/site/build.mjs` to refresh both pages and the sitemap.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
```

Run `pnpm verify:local` for lint, types, coverage, build and dependency audit. Model evaluations are opt-in and can consume provider credits.

[Install and update](docs/local-development-installation.md) · [Architecture](docs/architecture.md) · [Testing and AI evals](docs/handbook.md#development) · [Manual checks](docs/manual-verification.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

[MIT license](LICENSE) · [CMUdict attribution](apps/extension/dictionary/LICENSE)
