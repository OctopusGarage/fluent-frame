#!/bin/bash
# Run only against a disposable managed installation, with the release ZIP in cwd.
set -euo pipefail
[[ ${FF_DISPOSABLE:-} == 1 ]] || exit 2
root="$HOME/.fluent-frame"
test -f "$root/release/.managed"
work=$(mktemp -d "$root/.test.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
unzip -q fluent-frame-helper.zip -d "$work/stage"
cp "$root/release/"{node,yt-dlp} "$work/stage/"
chmod +x "$work/stage/"{node,yt-dlp}
# Fail only after the replacement is in its final path.
echo 'if (import.meta.dirname.endsWith("/release/host-runtime")) process.exit(42);' >> "$work/stage/host-runtime/index.js"
cp "$root/release/host-runtime/index.js" "$work/original"
if FF_REUSED_RUNTIME=1 "$work/stage/node" "$work/stage/manage.mjs" install > "$work/result" 2>&1; then exit 1; fi
grep -q 'status: 42' "$work/result" || { cat "$work/result"; exit 1; }
cmp "$work/original" "$root/release/host-runtime/index.js"
test ! -e "$root/.commit-lock"
echo "Replacement failed as expected and original host was restored"
