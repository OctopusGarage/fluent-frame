# Contributing

FluentFrame is a pnpm TypeScript monorepo:

```text
apps/extension     Chrome extension UI and background bridge
apps/native-host   local native messaging host and caption/agent pipeline
packages/shared    protocol types, validators, and subtitle parsing
e2e                Playwright extension tests
```

## Setup

```bash
pnpm install
pnpm build
```

Load `apps/extension/dist` from `chrome://extensions`, then install the native host:

```bash
FF_EXTENSION_ID=<copied-extension-id> pnpm --filter @fluent-frame/native-host install:native-host
```

## Local Quality Gate

Run the local gate before pushing:

```bash
pnpm verify:local
```

That runs:

- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm build`
- `pnpm audit`

For browser UI/native-messaging changes, also run:

```bash
pnpm e2e
```

For prompt/schema quality changes, also run:

```bash
pnpm eval:ai
```

## Development Rules

- Keep native-host requests narrow and typed in `packages/shared`.
- Preserve original SRT timing; agent output must not drive subtitle timing.
- Keep Chrome UI behavior covered in `apps/extension/tests`.
- Keep native-host filesystem and process behavior covered in `apps/native-host/tests`.
- Do not commit `.superpowers`, `docs/superpowers`, `test-results`, local cache, or browser profile data.

## Commit Style

Use conventional commit prefixes when practical:

```text
feat:
fix:
test:
docs:
chore:
refactor:
```

## Pull Request Automation

Dependency updates and bot-managed PRs target `dev`; `main` is promoted
manually. See [docs/pr-automation.md](docs/pr-automation.md) for the automatic
merge gates and the tmux-claude-bot review policy.

## Website

The bilingual landing page lives in `site/`. Open `site/index.html` directly to preview it. Run `pnpm exec playwright test e2e/site.spec.ts` to check navigation, example cards, languages and setup commands across five viewport sizes. Keep the commands in both READMEs aligned with the installer.

For a release, publish the matching main branch first so the website's install instructions resolve. Publish only the static files with `git subtree push --prefix=site origin gh-pages`. GitHub Pages serves the root of that branch. The site uses relative asset paths for project hosting under `/fluent-frame/`.

## Distribute a release

The public extension ID comes from `distribution/public-key.txt`. Keep it stable. The source build intentionally omits this key. Release packages include a Chrome-first default and a welcome page. The helper archive includes compiled host modules and a universal macOS Translation executable. Runtime dependencies download at installation time.

Run `bash distribution/build.sh` on macOS with Xcode tools. Verify `node distribution/test-browser.mjs` after installing Playwright Chromium. To test the entire Unix installation offline, set `FF_RUNTIME` to an absolute directory containing the pinned Node tarball as `node.tgz` and yt-dlp as `yt-dlp`, and run `bash distribution/test-install.sh`. The test uses a disposable home. Set `FF_BROWSER_TEST=1` and an absolute `PLAYWRIGHT_BROWSERS_PATH` to verify native messaging too.

The Release workflow rehearses packaging and installation on changes to distribution files on dev. Manual workflow runs do not publish. For a stable build, match the extension manifest version to the new release, validate the main commit, and push the corresponding new `vX.Y.Z` tag on that commit. The tag workflow checks main ancestry, builds, exercises installation on three runner platforms, verifies the checksums and creates the GitHub Release. Never move a published tag. Publish the website after verifying the release links.

## Dependency updates

Dependabot targets `dev`. After CI and Gitleaks finish, the default branch's
[merge policy](scripts/dependabot-merge.mjs) checks the same PR head and base.
Only a single verified Dependabot commit in the npm minor/patch group that
modifies existing package manifests or the pnpm lockfile can be squash-merged.
The workflow never checks out the PR or retargets it. Review Actions updates,
conflicts, requested changes and other exceptions manually. Promotion to
`main` remains manual.

Run `node --test scripts/tests/dependabot-merge.test.mjs` to check the policy.
