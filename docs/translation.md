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

When you generate subtitles on a YouTube video, the native helper checks for saved results and source captions first. On a miss it asks the initiating tab for an English track. The extension tries the active English track and the player’s advertised English tracks first. If those requests return no usable captions, it may briefly enable English CC or switch the current caption language. It asks the same player to restore its previous selection if the temporary track is still selected. Switching videos, closing the tab or interrupting the player can prevent restoration. It also checks loaded text tracks and an already open English transcript without opening menus. The player may require sign-in, and its internal interfaces can change.

Only matching, time-ordered captions with plausible start and end coverage are accepted. This heuristic cannot guarantee every line is present. The page has an eight-second request budget. The helper falls back to yt-dlp on failure or after 9.5 seconds without a reply. If the player is still starting, wait for playback and English CC to appear before retrying. Queue jobs and older clients can still use the downloader directly. The optional Chrome live action works on visible CC when a full track is unavailable.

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

## Refreshing subtitles

On a YouTube video, use the arrow next to the main generation button. The arrow remains available when the main action opens phrases. Press Escape to dismiss the choices.

- **Generate** opens an existing result or resumes saved work when available.
- **Regenerate subtitles** uses the saved English track when available. It reruns translation and any enabled learning step, skipping saved results, checkpoints and previously generated previews.
- **Force regeneration** also requests a new English track from the player or the configured downloader. It bypasses public match lookup caches when enabled. Explicit local reference files still take priority. A fresh track can change results for other translation profiles that verify the source.

Both refresh actions may use model quota. A failed download or model run leaves the prior saved result available. Unsaved previews can appear during a retry. Chrome live translation alone has no saved generation to refresh. With AI enhancement enabled, the menu refreshes AI output without interrupting active live translation.

## Names and video context

Learning and AI correction modes can send the video title, selected names from labeled lines in the current video description, nearby speech and relevant spelling hints to the selected model. The extension omits the rest of the description and comments. Plain translation and browser-only live captions do not need the entity index. Name retrieval runs locally or via the optional match provider. For API learning jobs, up to eight unresolved name spans with unique roster candidates can trigger one additional request to the selected learning model. This may use model quota. It sends the candidates and nearby lines, allows abstention, and keeps the original generation if review fails or the request exceeds 20 seconds.

The helper indexes likely names across the original transcript once per job. It compares spelling, sound keys and split names. Sports references also support approximate pronunciation matching across batches. Weak matches require different supporting spellings, and short fragments need a nearby repetition in a compatible sentence. Only the matching cue IDs receive these suggestions. Hints are read-only suggestions. The model can still be wrong. An English name in the same sentence as a goal does not prove that person scored it. Highlights often reorder plays. The helper never equates the video clock with the match clock.

To supply checked spellings, create a UTF-8 file at `~/.fluent-frame/references/VIDEO_ID.json` matching the eleven-character YouTube ID. Here is a fictional example for `abcdefghijk.json`.

```json
{
  "version": 1,
  "videoId": "abcdefghijk",
  "sport": "basketball",
  "names": [{ "name": "Alex Rivers", "zh": "亚历克斯·里弗斯", "aliases": ["Alex Rivas"] }],
  "events": ["Rivers assists Lee"]
}
```

Sport, Chinese labels, aliases and events are optional. Sport accepts `football` or `basketball`. Other subjects can use the same file without a sport. Files are limited to 32 KiB, 96 names, six aliases per name and 16 short text events. Keep sensitive information out of these files. Hints may go to the selected model. Reference files stay on the device and are excluded from library backups. After editing, choose **Generation options → Regenerate subtitles**. This can use model quota. Normal generation still opens existing results. Source captions stay unchanged.

For a specific play, add an optional `"plays": [{"anchors":["looking to rip","his shoulder"],"fact":"Mount pulls back Madueke"}]` to a file whose names include the relevant players. Supply up to 40 short, manually checked actions. Each fact must contain a listed surname. Use two to four distinct literal fragments of speech in order. Only a unique sequence within five cues and 14 seconds of the first cue start supplies a hint. The helper does not fetch articles from reference links.

API name review can use earlier and later corrections in this video as supporting evidence, including Chinese spellings. It skips conflicting candidates. When public football data includes substitutions, the helper keeps up to 16 changes. It flags unavailable players only for explicit match minutes in the commentary, skipping the minute of the change and recognized replays.

### Public match references

Open **Setup & diagnostics → Look up football and NBA players** in the extension popup. This optional setting is off by default. For an existing result, use **Generation options → Regenerate subtitles** on the video. Local spellings and translations take priority. A matching public roster can fill missing names, expand unique surnames and supply goals and cards. The helper checks nearby action words before including a public event. The switch applies to interactive AI correction and learning jobs. Background queue jobs, plain translation and browser-only captions do not initiate this lookup.

<a href="https://sportscore.com/" rel="dofollow" title="Sports data by SportScore">Powered by SportScore</a>. This third-party [public API](https://sportscore.com/developers/) requires no key. The helper sends the sport, two predefined team identifiers and a fixed app identifier. It does not send the video URL, title, captions, account data or cookies to SportScore. As with other references, the selected AI provider can receive spelling hints. The panel credits the source when the model receives those hints. This does not certify any correction.

The helper recognizes English names for selected football clubs and NBA teams. It requests up to two team orders within five seconds and checks the finished fixture against the title. Include an ISO or English date, for example **Lakers vs Nuggets Highlights December 19, 2026**. NBA dates use US Eastern time. Football uses UTC. When only a year is available, the score and at least three distinct matching surnames in the captions are required. For undated highlights with a score, only a finished match from the last 14 days with that score is eligible. Four distinct surname matches are required, including a distinctive starter from each side (active players for basketball). This is checked again on cache hits. Archive and season labels disable this fallback. Football uses confirmed starting lineups and listed substitutes. Basketball uses players with positive minutes. Historical fixtures, ambiguous titles and incomplete lineups may have no match.

The helper matches nearby goal calls to unique score changes and checks shirt numbers against both teams. These clues can help distinguish the scorer from a player passing the ball. It skips ambiguous numbers and does not fetch news articles.

To reuse verified spellings across matches, put a file such as `{"version":1,"sport":"football","names":[{"name":"Alex Rivers","zh":"里弗斯","aliases":["Alex Rivas"]}]}` in `~/.fluent-frame/references/football.json`. Use `basketball.json` and sport `basketball` for NBA games. This optional dictionary only enriches a matching full name from a confirmed public roster. Duplicate entries are ignored. Video-specific entries take priority. The model cannot add spellings to this file.

The first batch never waits for a network response. Later batches can use the lookup. Completed batches stay unchanged. The helper keeps one derived roster and up to 16 match events per team pair in `~/.fluent-frame/sports/` for reuse for seven days, checks inconclusive matches again after 15 minutes and skips expired entries. Turning the option off stops new public lookups and use of these name lists. Existing generated captions retain their content and attribution.

### Optional credentialed football provider

Optional football data is provided by [football-data.org](https://www.football-data.org/). The integration is off by default. Only enable it with an account that permits [match lineups](https://docs.football-data.org/general/v4/match.html). Set `FF_FOOTBALL_DATA_TOKEN` in the native helper environment. With no local reference and an explicit ISO date and score in the title, the helper may request matches for that day. It sends the API token and date range to the provider, never the video ID, title or captions. It accepts a unique finished match with matching UTC date, ordered team names, score and two starting elevens. The first batch does not wait. Late matches can guide subsequent batches only. Ambiguity, missing permissions, network errors or a 2.5-second timeout leave local processing available.

To check roster corrections and ordinary-language controls, run `pnpm --filter @fluent-frame/native-host... build && node scripts/evals/roster.mjs` with the local Magpie profile. This opt-in check sends synthetic commentary to the configured ChatGPT model and uses an isolated temporary library.

## AI enhancement and privacy

Enable **Add AI learning notes** to send the full English captions to a separate learning provider. Leave **Learning model profile** blank to use the configured CLI or enter a model alias. Chrome live translation keeps running. In Chrome mode you can also specify an **AI correction profile**. This adds an independent full-video correction request stream, which may incur additional charges. Leaving both options off keeps Chrome captions in the browser.

For fast playback with AI notes, use Chrome with English CC, then enable learning and select a model. For native providers the quick translation or corrected text can appear while notes are still being generated. A failed enhancement leaves available translations on screen. Quick results have a separate cache that can be reused after a learning failure. Incomplete results never count as completed learning results. No provider is automatically substituted after an error.

Run `pnpm eval:lesson` separately to send 64 synthetic English captions to the local Magpie ChatGPT profile. This uses subscription quota. The test isolates the cache, verifies each incremental preview against its full snapshot and reports arrival times, host process usage and quality checks. Late cues are measured at normal speed from first cue delivery. Byte counts cover JSON previews only. Quality checks do not grade translation accuracy.

Clients that request caption updates receive an initial snapshot, changed cues with their notes, and a complete final result. Each connection starts fresh. Older clients continue to receive full previews.

The host prioritizes the playhead, the next three minutes and recent replay gaps before backfilling. A seek changes the next dispatch. Already running batches may finish. An interactive first window uses one translation cue or up to four learning cues. Parallel learning targets 240 characters for the first window and after a seek, always keeping the first cue intact. Later windows contain up to 20 cues with a text budget. API and Cloud use up to two workers per layer. Parallel learning adjusts the next window cap between 8 and 20 cues, targeting 45 seconds based on the latest successful window of at least eight cues. A slow response alone does not disable parallelism. CLI and on-device host jobs run one window at a time. Each validated checkpoint stores completed cue IDs, so resuming after a seek can fill holes.

Learning batches normally read three nearby speech lines on either side, including across a playback window or retry boundary. Short fragments and unfinished phrases can extend that to six lines per side within the same scene. Context is limited to twelve lines of 180 characters each and never authorizes extra output IDs. The model prioritizes complete expressions over fragments, preserves useful short phrases, and distinguishes team scores from individual totals. These are prompt instructions, not factual guarantees. Existing cached generations remain available unchanged.

For cards that match adjacent corrected captions, the player and saved examples include the matching lines, skip standalone sound labels and replay from the start of the expression. Subtitle overlay timings stay unchanged. An ambiguous or missing match falls back to the assigned line.

Learning mode translates recognized standalone sound labels such as `[music]` and `[cheering]` locally. A standalone Music cue also stays local. Dialogue containing a sound label stays intact. Literal sound cards are filtered during playback, including when reopening existing caches. This preserves expressions such as “face the music” and leaves saved personal notes untouched. A translated caption can have an explicit empty phrase list. The host accepts compact card arrays and legacy card objects. For both compact and full learning responses, common web addresses added by the model without an exact match in the source cue are marked unverified and excluded from study cards. This check does not verify the accuracy of the original transcription. Dubious names can appear as quoted transcript fragments with an uncertainty label. Cards containing uncertainty markers are omitted. In compact responses, an English gloss shorter than three words is also omitted without retrying the translation or losing other cards. Compact responses are matched by source ID, with original timing preserved. Missing, ambiguous or invalid rows get one targeted retry. Persistent gaps stay out of the completed cache while other windows continue. Select **Generate subtitles** again to fill the gaps from the saved checkpoint. Service and authentication errors still stop new requests.

Set `"stream": true` inside a compatible model profile to enable SSE previews for interactive learning. The host accepts only complete items for preview and validates the full response before checkpointing. If the provider ignores streaming and returns JSON, the normal window path still works. Update both the host and extension before using combined profiles.

Chrome local storage holds provider selection, profile name, playback positions, interface settings and an offline copy of library records. With the current helper, the device library is shared by Chrome profiles using the same operating system account and helper data directory. The full library can request public playlist metadata from YouTube via the native helper. A manual backup can include saved links, positions, browser study cards with source sentences, review dates and reflections. Chrome Sync writes require confirmation and replace the previous snapshot. Deleting that snapshot leaves local records intact. File imports and Sync restores only add missing items. Pure Chrome mode processes current captions in the tab. Native modes can use the player or yt-dlp, store captions, results and queue data under the configured host paths, and share personal notes. A configured GitHub remote cache can read or publish generated content, including on-device translations. Leave it disabled for local-only storage. The unofficial Google endpoint places text in the query string. Online services may retain requests and charge for usage.

## Distribution and verification

Run `pnpm package:chrome` to build `dist/fluent-frame-chrome.zip` with a Chrome-first default. The archive contains the Manifest V3 extension. Install the native host separately for full-video modes. The extension uses storage for preferences, YouTube access and scripting for subtitles, activeTab for player controls, contextMenus for queue actions and nativeMessaging for optional host features. Review provider disclosures and store privacy requirements before submitting a release.

Run `pnpm run doctor --translation-only` for a host without a CLI. This checks installation and tooling. Generate a short video to check provider access. Run `FF_TEST_APPLE=1 pnpm --filter @fluent-frame/native-host exec vitest run tests/translation.test.ts` on a Mac with English and Simplified Chinese installed for an actual translation check. Browser fixtures use a simulated Translator and temporary profile.

After building, run `node scripts/evals/sound-labels.mjs` to check sound-only cues, mixed speech and idioms. This opt-in test uses the configured Magpie profile with synthetic captions.


## Device library

Open **Library → On this computer** to sync, search generated phrases, make a snapshot or restore missing items. In the full installation, the helper keeps records in `~/.fluent-frame/data/library.sqlite`. The first sync imports legacy personal notes and completed subtitle and source files. Existing files stay in place. New generated versions under the standard cache path are also archived in SQLite. A custom cache directory is scanned at migration but subsequent writes there are outside the automatic archive. Partial generations, queue files, browser preferences, credentials and provider settings are outside the database.

The browser keeps a working copy of saved links, notes, mastery, reflections and review dates. Local changes are submitted after a short delay. Reopening the library, starting Chrome or choosing **Sync with this computer** retries offline edits. Keep the extension installed until sync succeeds. Other profiles see changes on their next sync. If edits conflict, the browser retains its version. **Use the device copy** saves a separate copy of the conflicting browser records in extension storage before fetching the device versions. Avoid editing from an older extension after migration.

**Back up on this computer** creates a verified SQLite snapshot under `~/.fluent-frame/backups/`. The first successful sync each UTC day creates a daily snapshot. Seven daily snapshots are retained. Manual snapshots are retained until removed by the user. Copy a completed snapshot to another disk for disaster recovery. These files contain private learning data in plain text. Do not copy an open database without its transaction log.

To recover on a new machine, install the full helper, put the snapshot with its original filename in the backups directory, sync, select it and choose **Restore missing items**. Recovery creates a safety snapshot first, then adds missing records and material paths. Existing paths and live records take precedence. Review the device status before removing any old files. The Chrome Sync and JSON controls under **Backup & transfer** remain separate, smaller exports.

### Reuse a reviewed caption or card

The native helper reads optional local edits from `~/.fluent-frame/reviews/<videoId>.json` once when you request English learning subtitles. To correct a line, copy its exact timestamps and English text from the generated result. For example, a file named `abcdefghijk.json` can contain

```json
{
  "version": 1,
  "videoId": "abcdefghijk",
  "edits": [
    {
      "startMs": 1000,
      "endMs": 3200,
      "english": "We called it off.",
      "field": "chinese",
      "before": "我们打了电话。",
      "after": "我们取消了这件事。"
    }
  ]
}
```

Use `english` or `chinese` for a caption. For `meaningZh` or `explanationEn`, also specify the exact `phrase`. Each edit requires the original field value in `before`. Changed wording, timing or video identity prevents a stale correction. A file can contain up to 500 edits and 256 KiB. Malformed or conflicting files are ignored.

Edits apply to outgoing learning previews, completed results and cache reads. Reopen the video or request the cached result again to see a change. Move the file out of the directory to undo it. The helper does not send these files to providers or rewrite the original cache, library search index or previous exports. Keep a separate copy of this folder when moving computers. It is outside the SQLite snapshot.

### Google Drive for desktop on macOS

The full helper can publish a compressed SQLite snapshot to a private folder in Google Drive for desktop. Sign in to Drive, choose an existing folder under My Drive and keep it available offline. Avoid shared folders. The archive contains private learning data and is compressed, **not encrypted**. No Google API token is stored in FluentFrame.

For the macOS full installer from v0.2.0, run the command for the action you want. Drag the destination folder from Finder into Terminal to enter its path.

```sh
~/.fluent-frame/release/fluentframe drive enable "/path/to/My Drive"
~/.fluent-frame/release/fluentframe drive save "/path/to/My Drive"
~/.fluent-frame/release/fluentframe drive restore "/path/to/ff-TIMESTAMP-SHA256.sqlite.gz"
~/.fluent-frame/release/fluentframe drive disable
```

For a source checkout with the current helper installed, use the following equivalents. Replace the sample path with the actual folder or downloaded archive.

```sh
node scripts/drive-backup-macos.mjs enable "/path/to/My Drive"
node ~/.fluent-frame/host/native-host/driveBackup.js save "/path/to/My Drive"
node ~/.fluent-frame/host/native-host/driveBackup.js restore "/path/to/ff-TIMESTAMP-SHA256.sqlite.gz"
node scripts/drive-backup-macos.mjs disable
```

The per-user LaunchAgent runs at login and every five minutes while signed in and awake. It checks library revisions and reviewed text even when Chrome is closed. Browser-only changes must first reach the local helper. A missing folder triggers a later retry. The Library reports local publication only. Check the Drive client or web interface for completed upload.

Each library has its own folder under `FluentFrame/Backups`. Only tracked automatic archives are rotated. Keep the latest seven versions and representative daily, weekly and monthly versions for approximately six months. Local manual snapshots are separate. Disable before changing accounts or uninstalling. Disabling leaves existing backups intact.

Restore only trusted archives. The checksum in the filename detects accidental damage, not malicious replacement. The helper checks SQLite integrity, makes a local safety snapshot, adds missing materials and records and preserves existing reviews. Reopen Library and sync the browser after restoring. Playback position, credentials, settings and pending jobs are excluded. This is a backup, not a two-way merge.
