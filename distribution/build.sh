#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
pnpm package:chrome
pnpm --filter @fluent-frame/native-host build
out="$PWD/dist/public"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir -p "$out" "$stage/host-runtime/node_modules/@fluent-frame/shared"
cp scripts/drive-backup-macos.mjs "$stage/"
cp dist/fluent-frame-chrome.zip "$out/"
unzip -q "$out/fluent-frame-chrome.zip" -d "$stage/extension"
cp distribution/{manage.mjs,host,host.cmd,fluentframe,fluentframe.ps1,install.sh,install.ps1} LICENSE "$stage/"
cp distribution/{install.sh,install.ps1} "$out/"
sed 's/<html lang="en">/<html lang="en" data-managed>/' distribution/welcome.html > "$stage/extension/welcome.html"
cp -R apps/native-host/dist/. "$stage/host-runtime/"
cp -R apps/native-host/prompts "$stage/host-runtime/"
cp -R packages/shared/{dist,package.json} "$stage/host-runtime/node_modules/@fluent-frame/shared/"
echo '{"type":"module"}' > "$stage/host-runtime/package.json"
for arch in arm64 x86_64; do
  swiftc -target "$arch-apple-macosx15.0" -O apps/native-host/prompts/AppleTranslate.swift -o "$stage/$arch"
done
apple="$stage/host-runtime/prompts/AppleTranslate"
lipo -create "$stage/arm64" "$stage/x86_64" -output "$apple"
codesign -s - -f "$apple"
rm "$stage/arm64" "$stage/x86_64"
rm -f "$out/fluent-frame-helper.zip"
(cd "$stage" && zip -q -X -r "$out/fluent-frame-helper.zip" . -x '*.map' '*/.DS_Store')
node -e 'const {version}=require("./apps/extension/manifest.json");console.log(JSON.stringify({version,extensionId:"fbcgdojldongiioanlbmjdofkjcmhhmb"}))' > "$out/release.json"
cd "$out"
shasum -a 256 fluent-frame-chrome.zip fluent-frame-helper.zip install.sh install.ps1 release.json > SHA256SUMS
