# FluentFrame

**FluentFrame 是一款免费开源的 YouTube 中英双语字幕 Chrome 插件。** 用 Chrome 本地翻译英文字幕，回看短语出现的原句。搭配助手还能生成 AI 学习笔记、查看难词音标，并导出 Anki 卡片。

[English](README.md) · [互动演示](https://octopusgarage.github.io/fluent-frame/zh.html) · [快速安装](#快速安装) · [常见问题](https://octopusgarage.github.io/fluent-frame/zh.html#faq) · [详细手册](docs/handbook.md) · [反馈问题](https://github.com/OctopusGarage/fluent-frame/issues)

[![FluentFrame 双语字幕与短语发音示例](docs/preview-zh.png)](https://octopusgarage.github.io/fluent-frame/zh.html#demo)

完整版助手将学习资料库保存在本机。macOS 用户可[启用 Google Drive 桌面版自动备份及恢复](docs/translation.md#google-drive-for-desktop-on-macos)。备份包含个人学习数据，未经加密，请使用私有目录。

## 快速安装

[下载轻量版 ZIP](https://github.com/OctopusGarage/fluent-frame/releases/latest/download/fluent-frame-chrome.zip) · [完整版安装](https://octopusgarage.github.io/fluent-frame/zh.html#install) · [升级、迁移与卸载](docs/distribution.md#中文指南)

[复制 AI 安装或更新提示词](https://octopusgarage.github.io/fluent-frame/zh.html#ai-setup) · 粘贴给能操作本机的 AI 助手，或让聊天助手逐步指导。

实时翻译需要视频提供英文 CC，支持 Chrome 内置翻译的设备和语言组合无需 API 密钥。把 ZIP 解压到固定目录，打开 `chrome://extensions`，启用开发者模式，加载已解压的扩展程序。固定插件，按欢迎页提示准备语言包。

整片翻译和 AI 学习请直接使用完整版安装器，包含插件并自动注册助手。Mac 请先执行 `brew install yt-dlp`。首次仍需在 Chrome 手动加载一次。

## 开发者从源码安装

准备桌面版 Chrome、Git、Node.js 24+ 和 pnpm 10。以下命令安装 Chrome 本地实时翻译。

```sh
git clone https://github.com/OctopusGarage/fluent-frame.git
cd fluent-frame
pnpm run setup --browser-only
```

1. 打开 `chrome://extensions`，启用「开发者模式」，点击「加载已解压的扩展程序」，选择项目中的 `apps/extension/dist`。
2. 打开 FluentFrame，在弹窗顶部切换到简体中文。选择 Chrome 翻译和目标语言，应用设置。首次准备语言包时保持弹窗打开。
3. 打开有英文字幕的 YouTube 视频，开启英文 CC，在视频面板启动翻译。

界面语言和字幕目标语言可以分别设置。实时翻译需要当前设备支持 Chrome 对应的语言包。

## 选择适合你的方式

在当前 YouTube 页面生成字幕时，FluentFrame 先检查缓存，再利用浏览器现有登录状态尝试读取播放器英文字幕。本机助手只接收带时间的字幕，不接收 Cookie。后台队列和播放器取不到字幕时仍会使用 yt-dlp。

在项目根目录执行下列命令之一。整片处理需要安装 `yt-dlp`，并按终端提示将扩展 ID 绑定到本地助手。

| 使用场景 | 安装命令 | 说明 |
| --- | --- | --- |
| 边看边译 | `pnpm run setup --browser-only` | Chrome 在设备上翻译正在显示的英文字幕，无需本地助手。 |
| 整片翻译 | `pnpm run setup --translation-only` | 支持 Apple、Google 和兼容 OpenAI 的模型服务。配置模型后也能生成学习笔记。 |
| 用命令行工具生成学习字幕 | `pnpm local:install` | 登录 Codex 或 Claude CLI 后，生成双语字幕、短语释义和用法提示。 |

Apple 翻译需要 macOS 15+、Xcode 命令行工具和已下载的语言包。在线服务会收到字幕文本，也可能产生费用。详见[翻译引擎配置](docs/translation.md)。

## 从收藏到复习

- **收藏视频**。右键点击 YouTube 推荐视频即可收藏。在视频库中继续上次进度，也可以导入播放列表。收藏只保存书签。
- **按难度学习**。基础模式显示全部短语，默认的标准模式略过简单表达，进阶模式只显示难点。部分难词会显示音标。
- **回到原句**。在学习记录里查看例句、写心得、标记已掌握，或将筛选结果导出为 Markdown、CSV 和 Anki 可用的 TSV。

播放位置保存在当前 Chrome 配置中。使用完整版助手时，收藏和学习记录也会同步到本机资料库。卸载前请先导出备份，备份范围见[使用手册](docs/handbook.md#review-and-resume)。

## 开发与验证

安装依赖后可运行 `pnpm verify:local` 检查代码、类型、测试覆盖率、构建和依赖安全。真实模型评测需另行启动，可能消耗服务额度。

[安装与更新](docs/local-development-installation.md) · [架构](docs/architecture.md) · [AI 评测](docs/handbook.md#development) · [贡献指南](CONTRIBUTING.md) · [安全说明](SECURITY.md)

[MIT 许可证](LICENSE) · [CMUdict 授权说明](apps/extension/dictionary/LICENSE)
