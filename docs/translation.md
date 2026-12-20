# Translation providers

FluentFrame reads English YouTube captions. Open the extension popup, choose a provider and target, then press **Apply settings**. Start translation from the popup or the YouTube panel. Settings changes during a task take effect after the current session stops. A running Chrome translator and its AI notes have separate stop controls. The popup offers shortcuts for Live (Chrome), Full video (Apple) and AI study (Magpie). Check the selected engine and data notice before applying. Switching on a Chinese-only learning mode temporarily restricts the target to Simplified Chinese. Turning it off in the same edit restores the previous target. Jobs already accepted by the native host can continue in their original queue.

## Choose an installation

Run these commands at the repository root with Node 24 and pnpm 10. Choose one path.

| Command | What it prepares |
| --- | --- |
| `pnpm run setup --browser-only` | Builds an unpacked extension. Fresh installs default to Chrome Translator. |
| `pnpm run setup --translation-only` | Installs the native host for Apple, Google or model translation. Skips CLI selection and the CLI requirement in setup diagnostics. |
| `pnpm run setup` | Installs the native host and configures the learning CLI. Existing model profiles are retained. |

Load `apps/extension/dist` in Chrome's extension developer mode. For native modes, follow [the linking guide](local-chrome-install.md). After upgrading, run `pnpm build` and `pnpm link:chrome <extension-id>` to refresh the managed host, then reload the extension and any open YouTube tabs. A regular development build preserves the previous CLI default. Existing saved settings take priority.

## Where full-video captions come from

When you generate subtitles on a YouTube video, the native helper checks for saved results and source captions first. On a miss it asks the initiating tab for an English track. The extension reads the player’s subtitle tracks, then checks loaded text tracks and an already open English transcript. It does not turn on CC or open transcript menus. The player may require sign-in, and its internal interfaces can change.

Only matching, time-ordered captions with plausible start and end coverage are accepted. This heuristic cannot guarantee every line is present. On failure or timeout the helper tries yt-dlp. Queue jobs and older clients can still use the downloader directly. The optional Chrome live action works on visible CC when a full track is unavailable.

The scripting permission runs a self-contained reader in the top frame of the requesting YouTube tab. Same-origin requests use the browser session. The helper receives only the video ID, duration, timestamps and subtitle text. The extension does not request Cookie access or pass browser credentials or track URLs to the helper. Existing provider and cache settings still apply to subtitle text.

## On-device translation

**Chrome Translator** works without the native host. Select a target, click **Prepare Chrome language pack** and keep the popup open until ready. Enable English CC in the player. Click Generate on the page if Chrome requires a user gesture. Click again to stop. The extension reads visible caption segments or active English text cues, keeps one translation in flight, displays the latest line in the player and releases the translator on navigation. The Library saves bookmarks locally in all modes. Live mode has no full-video queue, generated subtitle history or offline video download. Language support and first-use downloads depend on [Chrome's Translator API](https://developer.chrome.com/docs/ai/translator-api).

If YouTube asks the native helper to verify a download, the player may still have English captions. Turn on English CC and choose **Translate English CC with Chrome** in the video panel when available. This temporary session translates visible captions only. It preserves the selected provider and stops when you retry generation or switch videos. Full-video learning notes still require a readable subtitle track. If the player has no English CC, live translation cannot transcribe the audio.

**Apple Translation** uses macOS 15 or newer, Xcode Command Line Tools and both languages downloaded in macOS Translation Languages. The native host runs the bundled Swift helper locally. Apple mode fails explicitly if a language pack is missing. No Mesh Talk installation is needed.

## Online translation and local model servers

**Google Translate** uses an unofficial online endpoint, one request per cue. Availability and rate limits can change. **Google Cloud Translation** uses the v2 API in batches and requires a billing-enabled key named `FF_GOOGLE_API_KEY`. Both send English caption text to Google.

**OpenAI-compatible model** uses Chat Completions. Merge a `models` object into `~/.fluent-frame/config.json`. Use the actual model IDs installed on your server or available to your account. Enter the corresponding profile name in the popup. A compatible local helper can suggest configured profile names after a successful health check. This check does not send model requests or verify the account balance or network reachability.

```json
{
  "models": {
    "default": { "baseUrl": "http://127.0.0.1:11434/v1", "model": "qwen3:8b" },
    "studio": { "baseUrl": "http://localhost:1234/v1", "model": "your-loaded-model" },
    "hosted": {
      "baseUrl": "https://api.openai.com/v1",
      "model": "your-model-id",
      "keyEnv": "FF_MODEL_KEY",
      "revision": "1"
    }
  }
}
```

The host appends `/chat/completions`. HTTPS is required outside loopback. Redirects are refused. Bump `revision` if you replace a model under the same ID. Translate returns one line per cue. Correct + translate also revises the English. Learning notes use the existing Chinese study prompt and require valid phrase references. Learning modes support Simplified Chinese. Plain translation supports the language pairs available from the selected provider.

Set credentials in the native host environment or use macOS Keychain Access to create a generic password with service name `FluentFrame.FF_MODEL_KEY` or `FluentFrame.FF_GOOGLE_API_KEY`. Chrome launched from Finder may have a different environment from your shell. Keep credentials out of the extension, URLs and JSON configuration.

## ChatGPT through Magpie

Run `magpie status --json` and `magpie models` locally. Use the running loopback address and an available `codex/` model from your ChatGPT subscription. For example, add this entry under `models` in the host config when the gateway is listening on port 3425.

```json
"magpie": {
  "baseUrl": "http://127.0.0.1:3425/v1",
  "model": "codex/gpt-6.3-astra",
  "stream": true
}
```

Pick **Magpie · ChatGPT learning** to generate full-video study notes. To keep live translation on device while notes arrive, select **Chrome Translator · live**, check **Add AI learning notes**, enter `magpie` in **Learning model profile** and apply. Leave the correction profile blank to avoid a second pass. Magpie forwards captions to ChatGPT and consumes subscription allowance. Only use a gateway key if the gateway requires one. A ChatGPT subscription route does not need an OpenAI Platform API key.

Run `FF_EVAL_ENGINE=api FF_EVAL_PROFILE=magpie pnpm eval:ai` to measure six synthetic cues. The benchmark measures the first validated cue at the playhead and time to complete all cues. It does not download a video. After installing the host, run `FF_LIVE_MAGPIE=1 pnpm exec playwright test e2e/magpie.spec.ts` to exercise the popup, the installed native helper, ChatGPT delivery and a warm-cache replay with the same sample and a temporary browser profile.

## AI enhancement and privacy

Enable **Add AI learning notes** to send the full English captions to a separate learning provider. Leave **Learning model profile** blank to use the configured CLI or enter a model alias. Chrome live translation keeps running. In Chrome mode you can also specify an **AI correction profile**. This adds an independent full-video correction request stream, which may incur additional charges. Leaving both options off keeps Chrome captions in the browser.

For fast playback with AI notes, use Chrome with English CC, then enable learning and select a model. For native providers the quick translation or corrected text can appear while notes are still being generated. A failed enhancement leaves available translations on screen. Quick results have a separate cache that can be reused after a learning failure. Incomplete results never count as completed learning results. No provider is automatically substituted after an error.

Run `pnpm eval:lesson` separately to send 64 synthetic English captions to the local Magpie ChatGPT profile. This uses subscription quota. The test isolates the cache, verifies each incremental preview against its full snapshot and reports arrival times, host process usage and quality checks. Late cues are measured at normal speed from first cue delivery. Byte counts cover JSON previews only. Quality checks do not grade translation accuracy.

Clients that request caption updates receive an initial snapshot, changed cues with their notes, and a complete final result. Each connection starts fresh. Older clients continue to receive full previews.

The host prioritizes the playhead, the next three minutes and recent replay gaps before backfilling. A seek changes the next dispatch. Already running batches may finish. An interactive first window uses one translation cue or up to four learning cues. Later windows contain up to 20 cues with a text budget. API and Cloud use up to two workers per layer. Parallel learning adjusts the next window cap between 8 and 20 cues, targeting 45 seconds based on the latest successful window of at least eight cues. A slow response alone does not disable parallelism. CLI and on-device host jobs run one window at a time. Each validated checkpoint stores completed cue IDs, so resuming after a seek can fill holes.

Learning batches can read up to three nearby speech lines on either side, including across a playback window or retry boundary. Context is limited to twelve lines of 180 characters each and never authorizes extra output IDs. The model prioritizes complete expressions over fragments, preserves useful short phrases, and distinguishes team scores from individual totals. These are prompt instructions, not factual guarantees. Existing cached generations remain available unchanged.

For cards that match adjacent corrected captions, the player and saved examples include the matching lines, skip standalone sound labels and replay from the start of the expression. Subtitle overlay timings stay unchanged. An ambiguous or missing match falls back to the assigned line.

Learning mode translates recognized standalone sound labels such as `[music]` and `[cheering]` locally. A standalone Music cue also stays local. Dialogue containing a sound label stays intact. Literal sound cards are filtered during playback, including when reopening existing caches. This preserves expressions such as “face the music” and leaves saved personal notes untouched. A translated caption can have an explicit empty phrase list. Compact responses are matched by source ID, with original timing preserved. Missing, ambiguous or invalid rows get one targeted retry. Persistent gaps stay out of the completed cache while other windows continue. Select **Generate subtitles** again to fill the gaps from the saved checkpoint. Service and authentication errors still stop new requests.

Set `"stream": true` inside a compatible model profile to enable SSE previews for interactive learning. The host accepts only complete items for preview and validates the full response before checkpointing. If the provider ignores streaming and returns JSON, the normal window path still works. Update both the host and extension before using combined profiles.

Chrome local storage holds the selection, profile name and saved video IDs, titles and bookmark dates. The full library can request public playlist metadata from YouTube via the native helper. A manual backup can include saved links, positions, browser study cards with source sentences, review dates and reflections. Chrome Sync writes require confirmation and replace the previous snapshot. Deleting that snapshot leaves local records intact. File imports and Sync restores only add missing items. Pure Chrome mode processes current captions in the tab. Native modes can use the player or yt-dlp, store captions, results and queue data under the configured host paths, and share personal notes. A configured GitHub remote cache can read or publish generated content, including on-device translations. Leave it disabled for local-only storage. The unofficial Google endpoint places text in the query string. Online services may retain requests and charge for usage.

## Distribution and verification

Run `pnpm package:chrome` to build `dist/fluent-frame-chrome.zip` with a Chrome-first default. The archive contains the Manifest V3 extension. Install the native host separately for full-video modes. The extension uses storage for preferences, YouTube access and scripting for subtitles, activeTab for player controls, contextMenus for queue actions and nativeMessaging for optional host features. Review provider disclosures and store privacy requirements before submitting a release.

Run `pnpm run doctor --translation-only` for a host without a CLI. This checks installation and tooling. Generate a short video to check provider access. Run `FF_TEST_APPLE=1 pnpm --filter @fluent-frame/native-host exec vitest run tests/translation.test.ts` on a Mac with English and Simplified Chinese installed for an actual translation check. Browser fixtures use a simulated Translator and temporary profile.

After building, run `node scripts/evals/sound-labels.mjs` to check sound-only cues, mixed speech and idioms. This opt-in test uses the configured Magpie profile with synthetic captions.
