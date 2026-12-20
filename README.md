<a id="readme-top"></a>

# FluentFrame

[![CI](https://github.com/OctopusGarage/fluent-frame/actions/workflows/ci.yml/badge.svg)](https://github.com/OctopusGarage/fluent-frame/actions/workflows/ci.yml)
[![Gitleaks](https://github.com/OctopusGarage/fluent-frame/actions/workflows/gitleaks.yml/badge.svg)](https://github.com/OctopusGarage/fluent-frame/actions/workflows/gitleaks.yml)
[![Node](https://img.shields.io/badge/node-%3E%3D24-brightgreen)](https://nodejs.org)
[![pnpm](https://img.shields.io/badge/pnpm-10-F69220?logo=pnpm&logoColor=white)](https://pnpm.io)
[![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![platform: Chrome | macOS](https://img.shields.io/badge/platform-Chrome%20%7C%20macOS-000000?logo=googlechrome&logoColor=white)](#prerequisites)

<p align="center">
  FluentFrame is a local-first Chrome extension for learning English while watching YouTube. Translate live English captions in Chrome, or process full videos with Apple Translation, Google, OpenAI-compatible models, Codex or Claude.
  <br />
  <br />
  <a href="docs/local-chrome-install.md"><strong>Read the quick Chrome install guide</strong></a>
  <br />
  <br />
  <a href="#features">Features</a>
  ·
  <a href="#getting-started">Getting Started</a>
  ·
  <a href="#architecture">Architecture</a>
  ·
  <a href="docs/manual-verification.md">Manual Verification</a>
</p>

<details>
  <summary>Table of Contents</summary>
  <ol>
    <li><a href="#about-the-project">About The Project</a></li>
    <li><a href="#features">Features</a></li>
    <li><a href="#architecture">Architecture</a></li>
    <li>
      <a href="#getting-started">Getting Started</a>
      <ul>
        <li><a href="#prerequisites">Prerequisites</a></li>
        <li><a href="#installation">Installation</a></li>
        <li><a href="#first-run">First Run</a></li>
      </ul>
    </li>
    <li><a href="#usage">Usage</a></li>
    <li><a href="#configuration">Configuration</a></li>
    <li><a href="#development">Development</a></li>
    <li><a href="#manual-verification">Manual Verification</a></li>
    <li><a href="#contributing-and-security">Contributing And Security</a></li>
    <li><a href="#license">License</a></li>
  </ol>
</details>

## About The Project

FluentFrame turns YouTube videos into an English-learning workspace. It keeps the original caption timing as the source of truth, then adds corrected English, natural Chinese translation, phrase explanations, usage notes, a Now pane, History, and Personal Notes.

The system is local-first. The Chrome extension never calls a hosted LLM API directly. Caption download, local agent execution, cache, notes, and diagnostics run through a native host on your machine.

It has two main runtime paths:

- **Video learning mode** - the YouTube page overlay and side panel show bilingual subtitles, learning events, history, and saved notes.
- **Local setup mode** - development-mode installation scripts build the extension, register the native host, link the Chrome extension ID, and diagnose missing dependencies.

The goal is not to replace watching the video. It lets the video remain the main experience while adding enough bilingual context and phrase explanation to make each clip useful for English study.

Detailed operation and verification docs:

- [docs/architecture.md](docs/architecture.md)
- [docs/local-chrome-install.md](docs/local-chrome-install.md)
- [docs/local-development-installation.md](docs/local-development-installation.md)
- [docs/manual-verification.md](docs/manual-verification.md)

### Built With

- **Language / runtime** - [TypeScript](https://www.typescriptlang.org/) on [Node.js](https://nodejs.org) 24+
- **Browser surface** - Chrome extension Manifest V3, content script, service worker, popup
- **Local bridge** - Chrome Native Messaging host
- **Caption source** - `yt-dlp`
- **Agent backends** - Codex CLI or Claude CLI
- **Build & test** - Vite, Vitest, Playwright, gitleaks, pnpm workspaces

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Interface language

Choose **English** or **简体中文** in the popup header or under **Display settings → Interface language** on YouTube. The selection is saved in this Chrome profile and updates open panels without restarting translation. English is the default. This setting leaves subtitle languages, video titles, study material and notes unchanged. External service errors may appear in their original language.

## Save a video for later

Choose **Save to Library** in the YouTube panel, or right-click a YouTube recommendation and select **Save to FluentFrame Library**. Click **Saved ↗** on a saved video to open the collection. The extension popup also accepts the current video or a pasted link with an optional title.

Saved videos stay in this Chrome profile by default. Open **Library → Saved → Import a playlist** to preview up to 500 public YouTube entries via the updated local helper and yt-dlp. Saving adds missing videos and retains existing titles and positions. Saving does not download a video, generate subtitles or call an AI service. Removing a bookmark leaves generated subtitles intact. **Subtitle history** lists processed videos for native engines. **Queue** schedules subtitle generation.

### Review and resume

Open **Library → Open full library ↗** to rename videos or paste one video link per line under **Import links**. Pausing a bookmarked video saves its position locally. The full library opens that video at the saved time. Finishing the video clears its position. Use **Phrases → Mark known** while watching, then open **Study records** in the full library to search phrases and sentences, save reflections, reveal answers or schedule another review in 24 hours. Markdown, CSV and Anki-compatible TSV exports include the current filtered selection.

In the YouTube study panel, **Level** filters the current phrases, the in-video pane and the phrase list. **Foundation** includes every level. **Standard** (default) skips basic cards. **Advanced** shows only advanced cards and previews up to three within 30 seconds. **Hide known** optionally excludes mastered cards for this video. Both settings are stored in the Chrome profile. Switching levels uses existing tags without generating subtitles or changing saved notes. Cached labels remain intact. For repeated expressions with the same Chinese gloss, the panel uses a majority level (Standard on a tie) and groups history entries with links to each occurrence. Different meanings stay separate.

Study cards and panel notes show a US IPA hint for at most one difficult word selected by the learning model in the same generation request. Exact forms from a small offline list take priority for known readings and provide hints on older lessons. Invalid hints are discarded independently. Turn off **US pronunciation (IPA)** in Display settings to hide them. Playback subtitles, the floating preview and copied phrases stay unchanged. This works on existing lessons without a model request.

**Display settings → Fill missing IPA offline** is opt-in. It supplements old and new lessons locally without regeneration. The extension remembers this preference, and saved notes keep the reading shown when added. Turning it off leaves existing lessons intact. This does not rewrite previously saved notes. The worker loads the packaged US dictionary on demand for model checks or supplementation, with no remote dictionary requests. Model checks only catch large transcription length discrepancies. They cannot establish phonetic correctness. Offline suggestions prioritize irregular spellings and stress, skipping ambiguous entries and capitalized names.

The offline [CMUdict](https://github.com/cmusphinx/cmudict) subset is distributed with its [license](apps/extension/dictionary/LICENSE). Normal builds use the compressed asset directly. To regenerate it, install `cmudict==1.1.3` in a Python 3.11 environment and run `python3 scripts/build-pronunciations.py`. The converter keeps single-reading entries with a primary stress and uses a broad American transcription. The selection tests in `apps/extension/tests/offlineDictionary.test.ts` use AI-labelled examples for regression checks. They do not estimate population recall.

In learning mode, an isolated lowercase consonant caught between nearby sound cues and overlapping the next sound is preserved as source text and marked unclear locally. This prevents an empty model translation from blocking the lesson.

After building, `node scripts/evals/study-cards.mjs lesson.json` replays saved learning result JSON offline, reports grouping and pronunciation coverage, and flags unmatched examples. The separate `approximateCueIds` list marks uncertain transcription fragments. The study panel keeps the original wording and labels these cases. Matching checks text alignment only.

`node scripts/evals/levels.mjs` checks classification with six synthetic lines using the configured Magpie profile. Add `--ipa` to check both readings of *lead*, the sounds and primary stress of *entrepreneur* and *psychological*, and the absence of IPA on simple greetings. This optional check consumes model allowance.

**Study records** counts distinct phrases across videos, mastered cards, cards due and cards reviewed today. Filter repeated phrases to compare examples. Removing mastery keeps the card and reflection.

Under **Saved → Backup & transfer**, download a plain JSON file or explicitly save a snapshot to Chrome Sync. Import on another device with the same extension ID and sync account, or use the file. This is manual. Imports skip existing videos and study cards. Chrome Sync snapshots are limited to 69,000 UTF-8 bytes. Use a file for larger collections (12 MiB import limit). Keep backup files private. Native-only notes, generated subtitles and model settings are excluded.

Bookmarks, resume positions, mastery, review dates and reflections belong to the current Chrome profile. A study entry is grouped by video, normalized phrase and meaning. Saved personal notes and subtitle history require the local helper. Uninstalling the extension can remove profile-local records, so export any material you need to keep first.

**Stop generation** stops a foreground stream. With live captions and AI enabled, stop AI notes and live captions separately. In the queue, **Stop** requests cancellation at the next processing checkpoint. Already submitted requests may still finish. A stopped task can be retried. The queue is scoped to the active provider configuration. Relink the helper after upgrading to use the new queue controls.

## Features

- **Real YouTube caption pipeline** - downloads available English captions with `yt-dlp`.
- **Timing-safe bilingual subtitles** - preserves original SRT timing while adding corrected English and Chinese text.
- **Learning event generation** - uses Codex or Claude to produce phrase explanations, usage notes, and difficulty labels.
- **Streaming long-video batching** - splits long caption files into as many batches as needed, with at most 20 cues per local-agent batch, and renders each completed batch while later batches continue.
- **Video-native overlay** - renders subtitles and the Now pane inside the YouTube video instead of a detached learning page.
- **History and Personal Notes** - keeps generated learning sentences and user-saved notes under `~/.fluent-frame`.
- **Development-mode install wizard** - avoids Chrome Web Store payment while making local setup guided and repeatable.
- **Native-host diagnostics** - popup and CLI health checks report extension linking, `yt-dlp`, selected agent, and local paths.
- **Local quality gates** - unit tests, browser extension E2E, live YouTube E2E, AI output validation, CI, and Gitleaks.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Architecture

```text
                              Chrome / YouTube
        ┌────────────────────────────────────────────────────────────┐
        │ YouTube watch page                                          │
        │ content script, video overlay, Now pane, History, Notes     │
        └──────────────────────────────┬─────────────────────────────┘
                                       │ chrome.runtime.sendMessage
                                       ▼
        ┌────────────────────────────────────────────────────────────┐
        │ Chrome extension                                            │
        │ popup, service worker, protocol normalization               │
        └──────────────────────────────┬─────────────────────────────┘
                                       │ chrome.runtime.connect / connectNative
                                       ▼
        ┌────────────────────────────────────────────────────────────┐
        │ Native Messaging boundary                                   │
        │ com.octopusgarage.fluent_frame                              │
        │ allowed_origins = chrome-extension://<extension-id>/         │
        └──────────────────────────────┬─────────────────────────────┘
                                       │ stdio JSON messages
                                       ▼
        ┌────────────────────────────────────────────────────────────┐
        │ FluentFrame native host                                     │
        │ request validation, health checks, cache, notes, processing │
        └───────────────┬──────────────────────┬─────────────────────┘
                        │                      │
                        ▼                      ▼
        ┌──────────────────────────┐   ┌─────────────────────────────┐
        │ caption downloader        │   │ local agent runner          │
        │ yt-dlp -> source SRT      │   │ codex exec / claude --print │
        └──────────────┬───────────┘   └──────────────┬──────────────┘
                       │                              │
                       └──────────────┬───────────────┘
                                      ▼
        ┌────────────────────────────────────────────────────────────┐
        │ result validation + timing merge                            │
        │ original SRT timing remains authoritative                   │
        └──────────────────────────────┬─────────────────────────────┘
                                       ▼
        ┌────────────────────────────────────────────────────────────┐
        │ ~/.fluent-frame                                             │
        │ config.json, cache, notes.json, native-host wrapper         │
        └────────────────────────────────────────────────────────────┘
```

**Key points:**

- **Chrome cannot run shell commands directly** - it can only start the registered native host when the manifest allows the exact extension ID.
- **Original captions own timing** - the host prefers SRT and converts WebVTT locally when needed, without FFmpeg. The agent can correct English, translate Chinese, and explain phrases, but source SRT timing is merged back into the final result.
- **Long videos are batched dynamically** - there is no fixed video-duration limit and no fixed batch count. The native host derives the batch count from the source SRT size, with at most 20 cues per batch, so longer videos naturally create more batches.
- **Streaming generation is idempotent per video** - repeated clicks while one video is generating reuse the active stream; YouTube navigation disconnects stale work before the next video starts.
- **Local agents are explicit** - Codex and Claude are invoked by the native host only for generation requests.
- **One shared protocol** - extension and native host both import `packages/shared` types so request and response drift is caught by TypeScript and tests.
- **Development-mode distribution** - `pnpm setup` and `pnpm link:chrome` provide a no-store install path while preserving Chrome's required manual `Load unpacked` step.

Local state is stored under `~/.fluent-frame` by default:

```text
~/.fluent-frame/
├── bin/native-host
├── config.json
├── cache/<videoId>/<language>/<workflowVersion>/result.json
└── notes.json
```

Browser-side generation timing estimates are stored in YouTube page localStorage:

```text
fluentFrame.generationHistory.v1
```

See [docs/architecture.md](docs/architecture.md) for the full architecture notes.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Getting Started

Start with the [translation provider guide](docs/translation.md). Use `pnpm run setup --browser-only` for live Chrome translation or `pnpm run setup --translation-only` for native translation without a learning CLI.

### Prerequisites

- Node.js 24+
- pnpm 10+
- Google Chrome
- For full-video modes, `yt-dlp` available on `PATH`, or an absolute path passed with `FF_YTDLP_PATH`
- For CLI learning and optional AI enhancement, Codex CLI or Claude CLI available on `PATH`, or absolute paths passed with `FF_CODEX_PATH` / `FF_CLAUDE_PATH`

Optional overrides:

- `FF_YTDLP_PATH=/absolute/path/to/yt-dlp`
- `FF_AGENT=codex` or `FF_AGENT=claude`
- `FF_CODEX_PATH=/absolute/path/to/codex`
- `FF_CLAUDE_PATH=/absolute/path/to/claude`
- `FF_CACHE_DIR=/absolute/path/to/cache`

### Installation

FluentFrame is intended to run as a Chrome development-mode extension. No Chrome Web Store payment is required.

```bash
pnpm local:install
```

`pnpm setup` is kept as an alias for the same guided installer.

The interactive wizard detects local tools, lets you choose Codex or Claude, builds the workspace, installs the native host, opens `chrome://extensions`, and guides you through loading `apps/extension/dist`.

After the first install, update the development-mode extension with:

```bash
pnpm local:update
```

This pulls the latest source with `git pull --ff-only`, installs dependencies with the lockfile, rebuilds the extension and native host, refreshes the native-host wrapper, runs diagnostics, and opens `chrome://extensions` so you can click Reload on FluentFrame.

Useful local install commands:

```bash
pnpm local:install
pnpm local:update
pnpm local:open
pnpm run doctor
pnpm ff:doctor
pnpm link:chrome <extension-id>
pnpm uninstall:local
```

See [docs/local-development-installation.md](docs/local-development-installation.md) for the full guided install flow.

### First Run

1. Run `pnpm local:install`.
2. In Chrome, open `chrome://extensions`.
3. Enable Developer Mode.
4. Click `Load unpacked`.
5. Select `apps/extension/dist`.
6. Copy the extension ID and run `pnpm link:chrome <extension-id>` if you did not paste it into the setup wizard.
7. Open a YouTube video with English captions.
8. Click `Generate learning subtitles`.

For later updates, run `pnpm local:update`, then click Reload for FluentFrame in `chrome://extensions`.

Run local diagnostics any time:

```bash
pnpm run doctor
```

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Usage

### YouTube Learning

1. Open a YouTube video with English captions.
2. Click `Generate learning subtitles`.
3. Read the corrected English subtitle and Chinese translation in the video overlay.
4. Use the Now pane and History to review generated learning events.
5. Save useful sentences and phrase explanations to Personal Notes.

Results are cached by video and workflow version. The default cache location is:

```text
~/.fluent-frame/cache
```

### Native Host Health

The extension popup runs a native-host health check and shows whether FluentFrame can reach:

- the native host
- `yt-dlp`
- the selected Codex or Claude agent
- the linked Chrome extension origin

If the popup reports setup issues, run:

```bash
pnpm run doctor
pnpm link:chrome <extension-id>
```

### Manual Debug Install

The preferred path is `pnpm setup`. Manual native-host commands are kept for debugging:

```bash
pnpm --filter @fluent-frame/native-host build
FF_EXTENSION_ID=<copied-extension-id> pnpm --filter @fluent-frame/native-host install:native-host
```

Chrome does not reliably inherit your interactive shell `PATH` on macOS. During install, the native-host installer resolves `yt-dlp`, Codex, and Claude, then writes absolute paths into the wrapper that Chrome launches. If a tool is not found, rerun the installer with explicit paths:

```bash
FF_EXTENSION_ID=<copied-extension-id> \
FF_YTDLP_PATH=/absolute/path/to/yt-dlp \
FF_CODEX_PATH=/absolute/path/to/codex \
FF_CLAUDE_PATH=/absolute/path/to/claude \
pnpm --filter @fluent-frame/native-host install:native-host
```

The installer writes the Chrome manifest to:

```text
~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.octopusgarage.fluent_frame.json
```

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Configuration

Local config is stored in:

```text
~/.fluent-frame/config.json
```

Example:

```json
{
  "agent": "codex",
  "ytDlpPath": "/opt/homebrew/bin/yt-dlp",
  "codexPath": "/opt/homebrew/bin/codex",
  "claudePath": "/opt/homebrew/bin/claude"
}
```

Environment variables override the config file:

```bash
FF_AGENT=claude FF_CLAUDE_PATH=/absolute/path/to/claude pnpm setup
```

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Development

```bash
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:coverage
pnpm verify:local
```

`pnpm test:coverage` runs every workspace package test and the script tests, then
enforces at least **80% line coverage** over one executable-source manifest.
The manifest includes JS/TS under every workspace package's `src/` and top-level
operational `scripts/*.mjs`. Declarations, HTML/CSS assets, generated output, tests
and coverage tooling are excluded. An omitted source file fails the check.

Package reports use Vitest V8; script reports use [c8 `--all`](https://github.com/bcoe/c8#checking-for-full-source-coverage-using---all)
so scripts not loaded by tests still count as uncovered. Reports merge through
Istanbul's file coverage map, deduplicating source identities and summing covered
and total lines instead of averaging percentages. The combined map and source
manifest are written to `coverage/coverage-final.json` and
`coverage/workspace-summary.json`. Branch and function coverage are reported
separately; the enforced 80% threshold applies to lines. Both local verification
and Linux/macOS CI run this gate. Script CLI tests use a temporary home and fake
external commands; they do not register a host in the operator's Chrome profile,
open a real browser, contact providers, or invoke a live agent.

Run the browser E2E test with a real Chrome extension context:

```bash
pnpm e2e
```

Run the live YouTube E2E test with the real native host:

```bash
pnpm e2e:live
```

This opens a real YouTube watch page, downloads real captions with `yt-dlp`, runs the configured local agent through the native host, and verifies that generated subtitles and phrase explanations render in the extension. It defaults to `https://www.youtube.com/watch?v=dQw4w9WgXcQ`; override with `FF_LIVE_YOUTUBE_URL=<url>`.

Run `pnpm eval:all` for the subtitle-quality eval, playback benchmark and interface checks together. Use `pnpm eval:ui` for isolated browser fixtures with simulated translation. The UI checks cover bookmark creation, recovery, navigation and pagination, applied settings for eight engines, live captions, generation, saving a note, switching views, layout controls, keyboard interaction, queue filters, library search, and narrow screens. Inspect screenshots and layout measurements in `dist/evals/after`. Review the latest screenshots for visual hierarchy, readable captions, discoverable actions and actionable error messages. Automated checks cover clipping, viewport bounds, control names, button dimensions, save layout stability and popup height. Provider settings tests exercise the interface without submitting captions to online services.

Run `pnpm eval:magpie` for an opt-in check using the local Magpie profile at `http://127.0.0.1:3425`. It consumes model allowance for synthetic bilingual subtitles, difficulty and IPA checks, audio labels and a 64-line lesson. It also runs the simulated playback benchmark. It exits with a failure if any suite fails, a lesson card arrives after its playback deadline or incremental updates exceed the full snapshot payload. The first card defines the fixture playback start. Real player and network behavior need separate checks.

Run the local subtitle-quality eval:

```bash
pnpm eval:ai
```

Run `pnpm eval:playback` to compare one and two workers over 1,200 synthetic cues, including real checkpoint and warm-cache reads. The fixed delay simulates a provider and cannot predict model latency.

Set `FF_EVAL_ENGINE=apple` or `FF_EVAL_ENGINE=codex` before `pnpm eval:ai` to measure first and final delivery through the production scheduler on six English cues. Use `FF_EVAL_ENGINE=api FF_EVAL_PROFILE=studio pnpm eval:ai` to opt into a configured model endpoint. This transmits the synthetic sample and may incur charges. These timings exclude YouTube retrieval, package downloads and rendering.

Optional real-device checks use isolated browser profiles. After building, run `FF_APPLE_FIXTURE=1 pnpm exec playwright test e2e/live-youtube.spec.ts` on macOS to check real Apple translation with an isolated player and a simulated yt-dlp executable returning VTT at 20 and 30 minutes. This does not exercise YouTube login, live caption retrieval or network playback. `FF_LIVE_YOUTUBE=1` takes precedence over fixture mode. For an installed-host test using the local Magpie subscription and six synthetic cues, run `FF_LIVE_MAGPIE=1 pnpm exec playwright test e2e/magpie.spec.ts`.

For a long-course regression on macOS, run `FF_APPLE_FIXTURE=1 FF_APPLE_COURSE_CACHE="$HOME/.fluent-frame/cache" pnpm exec playwright test e2e/live-youtube.spec.ts`. This requires previously downloaded English captions for `rfscVS0vtbw`. It copies only those captions into a disposable host cache and disables downloading. The test checks the source line and a changed Chinese translation at 20 minutes, 30 minutes and four hours, then seeks back to check the original translation. Replace `FF_APPLE_FIXTURE=1` with `FF_LIVE_YOUTUBE=1` to run the same checks on the real watch page in a fresh browser profile. A login challenge fails that check even when the captions are cached.

Set `FF_TRANSLATE_KIT` to the installed Chrome TranslateKit directory and run `pnpm exec playwright test e2e/chrome-translation.spec.ts` to exercise the actual browser model with synthetic captions. Chrome may initialize or download a language pack. For a real YouTube seek check on macOS, run `FF_LIVE_APPLE=1 FF_LIVE_YOUTUBE_URL="https://www.youtube.com/watch?v=rfscVS0vtbw" pnpm e2e:live` with English and Chinese installed. This checks local translation at 20 and 30 minutes without sending the course to an LLM.

The default AI eval sends a small SRT sample to the same prompt used by the native host, then validates that the local agent returns strict JSON with preserved cue IDs/timing, corrected English, natural Chinese text, phrase references, explanations, and valid difficulty labels.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Manual Verification

Use [docs/manual-verification.md](docs/manual-verification.md) for the full local QA checklist, including missing dependency checks, same-tab YouTube navigation, overlay toggling, cache behavior, and native-host wrapper verification.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Contributing And Security

- [CONTRIBUTING.md](CONTRIBUTING.md) describes the local quality gate and project conventions.
- [SECURITY.md](SECURITY.md) documents the native-host trust boundary and vulnerability reporting path.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## License

MIT. See [LICENSE](LICENSE).

<p align="right">(<a href="#readme-top">back to top</a>)</p>
