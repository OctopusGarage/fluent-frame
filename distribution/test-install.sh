#!/bin/bash
# Test the real installer without touching the caller's Chrome profile.
set -euo pipefail
export FF_ASSETS="$PWD/dist/public" FF_NO_OPEN=1
base=$(mktemp -d)
trap 'rm -rf "$base"' EXIT
if [[ $(uname) == Darwin ]]; then export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"; fi
export HOME="$base/test home" XDG_CONFIG_HOME="$base/config"
root="$HOME/.fluent-frame"
mkdir -p "$root" "$base/bin"
export PATH="$base/bin:$PATH"
cat > "$base/bin/curl" <<'SH'
#!/bin/bash
set -eu
while [[ "$1" != https://* ]]; do shift; done
case "$1" in
  */releases/latest/download/*) cp "$FF_ASSETS/${1##*/}" "$3";;
  */node-v*.tar.gz) cp "$FF_RUNTIME/node.tgz" "$3";;
  */yt-dlp_macos*) echo "Unexpected macOS standalone download" >&2; exit 1;;
  */yt-dlp_*) cp "$FF_RUNTIME/yt-dlp" "$3";;
  *) exit 1;;
esac
if [[ "${CORRUPT:-}" == "$3" ]]; then echo tampered >> "$3"; fi
SH
chmod +x "$base/bin/curl"
echo '{"models":{}}' > "$root/config.json"
echo 'keep' > "$root/notes.json"
if [[ $(uname) == Darwin ]]; then
  registry="$HOME/Library/Application Support/Google/Chrome"
else
  registry="$XDG_CONFIG_HOME/google-chrome"
fi
manifest="$registry/NativeMessagingHosts/com.octopusgarage.fluent_frame.json"
mkdir -p "$(dirname "$manifest")"
echo '{"name":"com.octopusgarage.fluent_frame","path":"/previous","allowed_origins":["chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/"]}' > "$manifest"
cp "$manifest" "$base/original"
bash "$FF_ASSETS/install.sh"
cli="$root/release/fluentframe"
"$cli" version
"$cli" doctor
grep -q 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' "$manifest"
if [[ -n ${FF_BROWSER_TEST:-} ]]; then
  target=$("$cli" version)
  node -e 'const fs=require("fs"),p=process.argv[1],m=JSON.parse(fs.readFileSync(p));m.version="0.0.1";fs.writeFileSync(p,JSON.stringify(m))' "$root/release/extension/manifest.json"
  cp "$base/bin/curl" "$root/release/curl"
  FF_TEST_UPGRADE="$target" node distribution/test-browser.mjs "$root/release/extension" "$manifest"
fi
mkdir -p "$root/.host-users"
touch "$root/.host-users/$$"
if "$cli" update > "$base/busy.log" 2>&1; then exit 1; fi
grep -q FF_HOST_BUSY "$base/busy.log"
rm "$root/.host-users/$$"
script="$PWD/distribution/test-rollback.sh"
(cd "$FF_ASSETS" && FF_DISPOSABLE=1 bash "$script")
if CORRUPT=helper.zip "$cli" update; then exit 1; fi
"$cli" doctor
"$cli" update
"$cli" doctor
if [[ $(uname) == Darwin ]]; then
  test -L "$root/release/yt-dlp"
  codesign --verify "$root/release/host-runtime/prompts/AppleTranslate"
fi
"$cli" uninstall
cmp "$manifest" "$base/original"
grep -q keep "$root/notes.json"
grep -q models "$root/config.json"
test ! -d "$root/release"
echo 'Install, integrity refusal, update, uninstall and previous host restoration passed'
