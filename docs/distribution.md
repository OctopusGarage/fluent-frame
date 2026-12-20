# Install FluentFrame · 安装与更新

[Download center / 下载中心](https://octopusgarage.github.io/fluent-frame/#install) · [Release files / 发行文件](https://github.com/OctopusGarage/fluent-frame/releases/latest) · [简体中文](#中文指南)

## Choose one installation

Use desktop Google Chrome. Both editions use the same unpacked extension ID, `fbcgdojldongiioanlbmjdofkjcmhhmb`. Chrome requires a manual loading step. On managed devices, respect your administrator's extension policy.

**Live captions only** — [download the ZIP](https://github.com/OctopusGarage/fluent-frame/releases/latest/download/fluent-frame-chrome.zip). Extract it to a permanent folder. Do not load GitHub's source archive or the helper ZIP. This edition needs no other runtime.

**Full video and AI study** — use the [installer for your OS](https://octopusgarage.github.io/fluent-frame/#install). It includes the same extension. Read the [Bash](../distribution/install.sh) or [PowerShell](../distribution/install.ps1) script before running it. It downloads the helper from GitHub Releases, a private Node.js runtime from nodejs.org, and yt-dlp from its GitHub releases. Runtime checksums are pinned in the scripts. The release checksum list detects incomplete or altered downloads but is not an independent publisher signature. Do not disable Gatekeeper, antivirus or script policies. Use the Chrome ZIP if native software is blocked.

| Platform | Full installation | Extension folder |
| --- | --- | --- |
| macOS, Apple silicon or Intel | Terminal, Bash | `~/.fluent-frame/release/extension` |
| Linux, x64 or ARM64 | Bash, curl, tar, unzip, sha256sum, glibc | `~/.fluent-frame/release/extension` |
| Windows x64 | PowerShell with scripts permitted | `%USERPROFILE%\.fluent-frame\release\extension` |

Use the normal account that runs Chrome. No administrator access is needed. The installer registers a user-level Chrome native messaging host. Apple Translation includes a compiled universal helper and needs macOS 15+ with both language packs. It is not Apple-notarized. For AI notes configure a [model profile or signed-in CLI](translation.md). Provider accounts, keys and models are not included. Online providers receive caption text. No browser cookies are imported by the installer.

## First run

1. Open `chrome://extensions`. Enable **Developer mode** and click **Load unpacked**. Select the folder containing `manifest.json`. On macOS press **Command+Shift+G** in the folder picker to paste the path.
2. Pin FluentFrame. Open the popup, select your target, apply settings and prepare a supported Chrome language pack. Keep the popup open during preparation.
3. Refresh an already-open YouTube tab, enable English CC and start live translation. Try [this captioned course](https://www.youtube.com/watch?v=rfscVS0vtbw). The extension cannot create a missing English caption track.
4. For full videos, open **Setup / 安装与更新** in the popup and choose **Check helper**. A dash beside Codex or Claude is expected if you use another provider. This check tests connectivity and tool discovery only.

## Updates, diagnosis and removal

Open **Setup / 安装与更新 → Check for updates** to explicitly query GitHub for the latest version. Unpacked extensions do not update themselves.

- ZIP users should replace the files in the same folder. Keep your Chrome profile and extension installed.
- Helper users should finish active jobs and close the popup. Run the latest installer again or invoke the installed command below. Never run an upgrade from inside a directory you are replacing.
- After updating, click **Reload** in `chrome://extensions` and refresh open YouTube tabs.
- Before removing, export your library. Remove the extension from Chrome, then uninstall the helper. Native notes, cache and settings are retained. A previous macOS or Linux host registration is restored if still managed by the release installer.

macOS and Linux, run one command at a time:

```sh
~/.fluent-frame/release/fluentframe version
~/.fluent-frame/release/fluentframe doctor
~/.fluent-frame/release/fluentframe update
```

To remove the helper deliberately, run `~/.fluent-frame/release/fluentframe uninstall`. On Windows, use `& "$HOME\.fluent-frame\release\fluentframe.ps1" doctor` in PowerShell and substitute `version`, `update` or `uninstall` as needed.

## Migrate from a source build

First export **Library → Saved → Backup & transfer** to a private JSON file. Disable the old extension to avoid two panels. Load the release folder, import that file, reselect your provider and check your library. Keep the original profile until verified. Browser preferences do not transfer automatically between IDs. Native data stays under `~/.fluent-frame`. A bookmark backup excludes native notes, model settings and generated subtitles. Back up those separately before changing computers. When adding a helper to an existing release ZIP, keep that ZIP loaded and refresh it. The ID is already correct.

## 中文指南

1. **只用实时翻译**。下载 [Chrome ZIP](https://github.com/OctopusGarage/fluent-frame/releases/latest/download/fluent-frame-chrome.zip)，解压到固定目录并保留文件夹。请勿使用 GitHub 自动生成的源码包。
2. **需要整片翻译或 AI 笔记**。直接在[下载中心](https://octopusgarage.github.io/fluent-frame/?lang=zh#install)选择系统并查看安装脚本。完整版包含同一个插件，会校验并下载独立的 Node.js 和 yt-dlp。无需管理员权限。系统限制运行时请使用轻量版，勿关闭安全防护。Apple 翻译需要 macOS 15+ 与已下载的语言包。在线服务会收到字幕文本，可能收费。
3. **加载插件**。打开 `chrome://extensions`，启用开发者模式，点击「加载已解压的扩展程序」。轻量版选择包含 `manifest.json` 的目录。完整版在 Mac 上按 ⌘⇧G 输入 `~/.fluent-frame/release/extension`，Linux 使用同一路径，Windows 使用 `%USERPROFILE%\.fluent-frame\release\extension`。
4. **首次体验**。固定扩展，选择简体中文，准备 Chrome 语言包。刷新 YouTube，开启英文 CC 并启动实时翻译。整片模式可在「安装与更新」检查助手，AI 服务需[单独配置](translation.md)。
5. **升级**。从弹窗进入「安装与更新」，手动查询 GitHub 最新版本。轻量版替换原目录文件，完整版结束任务后重新运行安装命令。回到扩展管理页点「重新加载」，再刷新视频页。
6. **旧版迁移**。先在视频库导出 JSON 备份，停用源码版，加载新版，导入后核对收藏与学习记录，重新选择引擎。保留原配置直至确认无误。已安装发行版 ZIP 的用户新增助手时无需重复加载。
7. **卸载**。先备份，再从 Chrome 移除扩展。Mac 和 Linux 使用 `~/.fluent-frame/release/fluentframe uninstall`，Windows 使用 `& "$HOME\.fluent-frame\release\fluentframe.ps1" uninstall`。保留本地笔记、配置和缓存。将 `uninstall` 换为 `doctor` 可检查安装，换为 `version` 可查看版本。
