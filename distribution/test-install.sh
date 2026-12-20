#!/bin/bash
# Test the real installer without touching the caller's Chrome profile.
set -euo pipefail
export FF_ASSETS="$PWD/dist/public" FF_NO_OPEN=1
base=$(mktemp -d)
trap 'rm -rf "$base"' EXIT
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
if [[ -n ${FF_BROWSER_TEST:-} ]]; then node distribution/test-browser.mjs "$root/release/extension" "$manifest"; fi
if CORRUPT=helper.zip "$cli" update; then exit 1; fi
"$cli" doctor
"$cli" update
"$cli" doctor
if [[ $(uname) == Darwin ]]; then
  codesign --verify "$root/release/host-runtime/prompts/AppleTranslate"
fi
"$cli" uninstall
cmp "$manifest" "$base/original"
grep -q keep "$root/notes.json"
grep -q models "$root/config.json"
test ! -d "$root/release"
echo 'Install, integrity refusal, update, uninstall and previous host restoration passed'
