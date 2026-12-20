#!/bin/bash
set -euo pipefail
umask 077
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) platform=darwin-arm64; node_hash=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14 ;;
  Darwin-x86_64) platform=darwin-x64; node_hash=584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272 ;;
  Linux-x86_64) platform=linux-x64; node_hash=dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937 ;;
  Linux-aarch64) platform=linux-arm64; node_hash=b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8 ;;
  *) echo "Unsupported platform. Use the Chrome ZIP." >&2; exit 1 ;;
esac
case "$platform" in
  darwin-*)
    if [[ ! -x /usr/local/bin/yt-dlp && ( "$platform" != darwin-arm64 || ! -x /opt/homebrew/bin/yt-dlp ) ]]; then
      echo "Install yt-dlp first (brew install yt-dlp), then rerun setup." >&2
      exit 1
    fi ;;
  linux-arm64) yt=yt-dlp_linux_aarch64; yt_hash=13bfe554bc33a4c476a57f95484ddc3003a67d57381002ce2193005b84cbb81a ;;
  linux-x64) yt=yt-dlp_linux; yt_hash=57fb976d662123be366065e364f0f4a8924007c2988c7b1ca3b309201333cc7a ;;
esac
root="$HOME/.fluent-frame"
mkdir -p "$root"
cd "$root"
work=$(mktemp -d "$root/.install.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
cd "$work"
download() { curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 --connect-timeout 20 --max-time 300 "$1" -o "$2"; }
verify() {
  if command -v sha256sum >/dev/null; then echo "$1  $2" | sha256sum -c -
  else echo "$1  $2" | shasum -a 256 -c -; fi
}
base=https://github.com/OctopusGarage/fluent-frame/releases/latest/download
echo 'Downloading FluentFrame...'
download "$base/SHA256SUMS" sums
download "$base/fluent-frame-helper.zip" helper.zip
verify "$(awk '$2=="fluent-frame-helper.zip" {print $1}' sums)" helper.zip
unzip -q helper.zip -d stage
unset FF_REUSED_RUNTIME
if cmp -s stage/install.sh "$root/release/install.sh" && [[ -f "$root/release/runtime.sha256" ]] && (cd "$root/release" && shasum -a 256 -c runtime.sha256); then
  export FF_REUSED_RUNTIME=1
  cp "$root/release/"{node,NODE-LICENSE} stage/
  if [[ $platform == linux-* ]]; then cp "$root/release/yt-dlp" stage/; fi
else
  echo "Downloading Node.js for $platform..."
  node=node-v24.24.0-$platform
  download "https://nodejs.org/dist/v24.24.0/$node.tar.gz" node.tgz
  verify "$node_hash" node.tgz
  tar -xzf node.tgz "$node/bin/node" "$node/LICENSE"
  mv "$node/bin/node" stage/node
  mv "$node/LICENSE" stage/NODE-LICENSE
  if [[ $platform == linux-* ]]; then
    echo 'Downloading yt-dlp...'
    download "https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/$yt" yt-dlp
    verify "$yt_hash" yt-dlp
    mv yt-dlp stage/
  fi
fi
chmod 755 stage/{host,fluentframe,node}
if [[ $platform == linux-* ]]; then chmod 755 stage/yt-dlp; fi
if [[ $platform == darwin-* ]]; then chmod 755 stage/host-runtime/prompts/AppleTranslate; fi

stage/node stage/manage.mjs install
cd "$root"
if [[ $platform == darwin-* && -z ${FF_NO_OPEN:-} ]]; then
  open "$root/release/extension" || true
  open -a "Google Chrome" 'chrome://extensions/' || true
fi
