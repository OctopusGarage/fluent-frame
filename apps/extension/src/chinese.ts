// Only FluentFrame interface copy belongs here. Subtitle and saved content stay in their original language.
const labels: Record<string, string> = {
  "Shrink phrase pane": "缩小短语面板",
  "Enlarge phrase pane": "放大短语面板",
  "YouTube requires verification for subtitle downloads. Check English CC in the player.": "YouTube 要求验证，暂时无法下载字幕。请查看播放器的英文 CC。",
  "YouTube is rate-limiting subtitle downloads. Try again later.": "YouTube 暂时限制了字幕下载，请稍后重试。",
  "YouTube rejected the request. Check for a yt-dlp update and retry.": "YouTube 拒绝了请求，请更新 yt-dlp 后重试。",
  "No English subtitles were downloaded. Check English CC in the player.": "未下载到英文字幕，请检查播放器是否有英文 CC。",
  "The downloaded subtitles are unreadable. Try updating yt-dlp.": "下载的字幕无法解析，请尝试更新 yt-dlp。",
  "Timed out while downloading captions": "下载字幕超时，请稍后重试。",
  "Subtitle download failed. Check your connection and retry.": "字幕下载失败，请检查网络后重试。",
  "YouTube requires verification. Turn on English CC, wait for subtitles, then generate again.": "YouTube 要求验证。请开启英文 CC，等字幕出现后再点「生成字幕」。",
  "No English track received. Turn on English CC, wait for subtitles, then generate again.": "未获取到英文字幕。请开启英文 CC，等字幕出现后再点「生成字幕」。",
  "Translate English CC with Chrome": "用 Chrome 实时翻译英文 CC",
  "Jump to occurrences": "跳转到出现位置",
  "Fill missing IPA offline": "离线补充难词音标",
  "Offline dictionary unavailable.": "离线词典暂不可用。",
  "US pronunciation (IPA)": "美式音标（IPA）",
  "Caption wording may differ": "字幕原文与短语可能有出入",
  Level: "难度",
  "Learning level": "学习难度",
  Foundation: "基础",
  Standard: "标准",
  Advanced: "进阶",
  "Hide known": "隐藏已掌握",
  "Could not save learning preferences.": "无法保存学习偏好。",
  "Unique phrases":"不同短语",
  "Mastered cards":"已掌握卡片",
  "Due now":"当前待复习",
  "Reviewed today":"今日已复习",
  "Last reviewed":"上次复习",
  "Across videos":"跨视频表达",
  "Import a playlist":"导入播放列表",
  "The local helper reads up to 500 public video titles from YouTube. No videos are downloaded.":"本机助手从 YouTube 读取最多 500 条公开视频标题，不下载视频。",
  "YouTube playlist":"YouTube 播放列表链接",
  Preview:"预览",
  "Save new videos":"收藏新视频",
  "Paste a YouTube playlist link.":"请粘贴 YouTube 播放列表链接。",
  "Reading playlist…":"正在读取播放列表…",
  "Playlist import needs the updated local helper.":"导入播放列表需要安装或更新本机助手。",
  "Cannot read playlist. Check the public link and yt-dlp.":"无法读取播放列表，请检查公开链接和 yt-dlp。",
  "Backup & transfer":"备份与跨设备传输",
  "Includes saved links, positions, local study cards and reflections. Native notes and model settings stay on this device. Imports add missing items only.":"包含收藏链接、播放位置、本地学习卡片和心得。助手笔记与模型设置留在本机。导入只补充缺少的项目。",
  "Use the device copy":"采用本机版本",
  "Search":"搜索",
  "Backup":"备份",
  "On this computer":"本机数据",
  "Restore missing items":"恢复缺失的资料",
  "Search generated phrases":"搜索已生成的短语",
  "Sync with this computer":"同步到本机",
  "Back up on this computer":"在本机备份",
  "Device backups include personal notes and generated materials. Playback positions and credentials stay separate.":"本机备份包括个人笔记和已生成的学习资料，不含播放进度及凭据。",
  "Download backup":"下载备份",
  "Import file":"从文件导入",
  "Optional Chrome Sync uses your browser account. Save here, then import on another synced device.":"可选用浏览器账号的 Chrome 同步服务。在此保存后，请在已开启同步的另一台设备上导入。",
  "Save to Chrome Sync":"存入 Chrome 同步空间",
  "Import from Chrome Sync":"从 Chrome 同步空间导入",
  "Delete synced backup":"删除同步备份",
  "Too large for Chrome Sync. Use a file.":"数据超出 Chrome 同步容量，请改用文件。",
  "Transfer failed. Check the backup or Chrome Sync.":"传输失败，请检查备份文件或 Chrome 同步状态。",
  "Nothing new to import.":"没有需要导入的新项目。",
  "Import complete.":"已完成导入。",
  "Replace the Chrome Sync backup with this device’s library?":"用本机数据替换 Chrome 同步空间中的备份？",
  "Nothing to back up.":"没有可备份的数据。",
  "Saved to Chrome Sync storage.":"已写入 Chrome 同步存储。",
  "Delete the Chrome Sync backup? Local data will stay.":"删除 Chrome 同步备份？本机数据会保留。",
  "Backup removed.":"备份已删除。",
  Confirm:"确认",
  "Translation task": "翻译任务",
  Live: "实时翻译",
  "Full video": "整段翻译",
  "AI study": "AI 学习",
  "Open full library ↗": "打开完整视频库 ↗",
  "Saved ↗": "已收藏 ↗",
  "Check setup": "检查配置",
  "Stop generation": "停止生成",
  "Stop AI notes": "停止生成 AI 笔记",
  "Generating…": "生成中…",
  Stop: "停止",
  "Stopping…": "正在停止…",
  "Stopped by you": "已手动停止",
  "Stop after this batch": "当前批次结束后停止",
  "Queue task has changed. Refresh and try again.": "任务状态已变化，请刷新后重试。",
  "Chrome Translator API unavailable.": "Chrome 翻译接口不可用。",
  "Language pair unavailable.": "不支持该语言组合。",
  "Configure this model profile in ~/.fluent-frame/config.json": "请在 ~/.fluent-frame/config.json 中添加此模型配置。",
  "Local setup ready. Online service not tested.": "本机配置已就绪，尚未测试在线服务。",
  "Generation progress": "生成进度",
  "Generation stopped.": "已停止生成。",
  "New settings apply after the current session.": "当前任务结束后应用新设置。",
  "Could not copy phrase.": "复制失败，请检查剪贴板权限。",
  "Could not save study record.": "无法保存学习记录。",
  "Could not load study records.": "无法读取学习记录。",
  Phrases: "全部短语",
  Rename: "重命名",
  "Study records": "学习记录",
  "Personal reflection": "我的心得",
  "Find a phrase or sentence": "搜索短语或原句",
  "Back to sentence": "回到原句",
  "Save reflection": "保存心得",
  "Remove mastery": "取消已掌握",
  "Reflection saved.": "心得已保存。",
  "No matching phrases.": "暂无匹配的短语。",
  "Mark phrases as known or save notes while watching.": "观看时可标记已掌握或收藏短语。",
  "All phrases": "全部短语",
  "Needs review": "待复习",
  "Review": "复习",
  "Show answer": "查看释义",
  "Download filtered phrases as Markdown": "将筛选后的全部短语导出为 Markdown",
  "Could not export notes.": "导出笔记失败。",
  "Export notes": "导出笔记",
  "Import links": "批量收藏",
  "One YouTube link per line": "每行一条 YouTube 链接",
  "Save links": "收藏链接",
  "Enter a video title": "输入视频标题",
  "Saved videos are links. Removing them keeps notes and subtitles.": "收藏仅保存链接，移除不会删除笔记或字幕。",
  "Notes unavailable. Check the local helper.": "无法读取笔记，请检查本机助手。",
  "Revisit tomorrow": "明天复习",
  "Review scheduled.": "已安排明天复习。",
  "Could not save changes.": "无法保存更改。",
  "Resume": "继续观看",
  "Reading English captions from the player": "正在读取播放器英文字幕",
  "Player captions ready": "已获取播放器字幕",
  "Trying the local subtitle downloader": "正在尝试通过本机助手下载字幕",
  "Checking subtitle cache": "正在检查字幕缓存",
  "Finalizing learning subtitles": "正在完成学习字幕",
  "Already generating this video": "当前视频正在生成字幕",
  "Generating learning subtitles... ETA after first run": "正在生成学习字幕，首次完成后可预估时间",
  "Translation settings unavailable. Reload the page.": "无法读取翻译设置，请刷新页面。",
  "Subtitle stream out of sync. Start again.": "字幕流不同步，请重新开始。",
  "Check the helper and selected provider.": "请检查本地助手和所选翻译引擎。",
  "Error: Invalid translation settings": "翻译设置无效，请检查模型配置名称。",
  "Error: Invalid learning profile": "学习模型配置名称无效。",
  "Error: Invalid correction profile": "纠错模型配置名称无效。",
  "Error: Unsupported translation mode or target": "不支持该翻译模式或目标语言。",
  "Already queued": "已在队列中",
  "Already generating": "正在生成中",
  "Already ready": "字幕已就绪",
  "Retry required": "需要重试",
  "Learning subtitles ready": "学习字幕已就绪",
  "Could not access Library. Refresh the tab and retry.": "无法打开视频库，请刷新标签页后重试。",
  "Interface language": "界面语言",
  "English captions": "英文字幕",
  Workspace: "工作区",
  Translate: "翻译",
  Library: "视频库",
  Queue: "队列",
  Add: "加入",
  "Translation settings": "翻译设置",
  "Translation engine": "翻译引擎",
  "On device": "本机翻译",
  "Chrome Translator · live": "Chrome 翻译 · 实时字幕",
  "Apple Translation · full video": "Apple 翻译 · 完整视频",
  "Online translation": "在线翻译",
  "Google Translate · unofficial": "Google 翻译 · 非官方",
  "Google Cloud Translation": "Google 云翻译",
  "AI models & learning": "AI 模型与学习",
  "Magpie · ChatGPT learning": "Magpie · ChatGPT 学习字幕",
  "OpenAI-compatible model": "兼容 OpenAI 的模型",
  "Configured learning CLI": "已配置的学习命令行工具",
  "Translate into": "翻译为",
  Mode: "模式",
  "Fix & translate": "纠错并翻译",
  "Study notes": "学习笔记",
  "Add AI learning notes": "添加 AI 学习笔记",
  "Model profile": "模型配置",
  "AI correction profile": "AI 纠错配置",
  "Learning model profile": "学习模型配置",
  Optional: "可选",
  "Default CLI": "默认命令行工具",
  "Prepare language pack": "准备语言包",
  "Apply settings": "应用设置",
  Cancel: "取消",
  "Generate learning subtitles": "生成学习字幕",
  "Translate this video": "翻译当前视频",
  "Start live translation": "开始实时翻译",
  "Stop live translation": "停止实时翻译",
  "Add current video to queue": "将当前视频加入队列",
  "YouTube URL": "YouTube 链接",
  "Paste YouTube URL": "粘贴 YouTube 链接",
  "Generation queue": "生成队列",
  "Filter queue": "筛选队列",
  "All jobs": "全部任务",
  "In progress": "进行中",
  Failed: "失败",
  Ready: "就绪",
  Queued: "已加入队列",
  "Loading queue...": "正在加载队列…",
  "Checking active job...": "正在检查任务…",
  "Show more": "显示更多",
  Saved: "已收藏",
  "Subtitle history": "字幕历史",
  "Saved videos": "收藏的视频",
  "Save current video": "收藏当前视频",
  "✓ Current video saved": "✓ 已收藏当前视频",
  "YouTube link": "YouTube 链接",
  "Paste a YouTube link": "粘贴 YouTube 链接",
  Save: "收藏",
  "Video title": "视频标题",
  "Video title (optional)": "视频标题（可选）",
  "Search saved videos": "搜索收藏的视频",
  "Subtitle library": "字幕库",
  "Search by video title or ID": "按视频标题或 ID 搜索",
  "Search subtitle library": "搜索字幕库",
  "Loading subtitle results...": "正在加载字幕…",
  "Hide/show page pane": "显示或隐藏视频面板",
  "Show / hide panel": "显示或隐藏面板",
  "Reset page pane layout": "重置面板布局",
  "Reset layout": "重置布局",
  "Look up football and NBA players": "查询足球和 NBA 比赛球员名单",
  "Shares team identifiers with SportScore for AI captions. Regenerate to update existing captions.": "仅向 SportScore 发送球队标识，辅助 AI 校对人名。已有字幕需重新生成。",
  "Could not open view. Please try again.": "无法打开此页面，请重试。",
  "Cannot save sports settings": "保存赛事设置失败",
  "Setup & diagnostics": "设置与诊断",
  "Setup status": "配置状态",
  "Refresh status": "刷新状态",
  Run: "运行",
  and: "和",
  "in the FluentFrame folder, then refresh status.": "（请在 FluentFrame 目录下运行，然后刷新状态）。",
  "Video library": "视频库",
  "Library · FluentFrame": "视频库 · FluentFrame",
  "Save a video from the YouTube panel or paste a link above. No subtitles required.":
    "在视频面板点击「收藏到视频库」，或在上方粘贴链接，无需生成字幕。",
  "No matching videos.": "没有匹配的视频。",
  "No matching videos. Try a shorter search.": "没有匹配的视频，请缩短搜索词。",
  "No subtitle results yet": "暂无已生成的字幕",
  "Removed from saved videos.": "已移出收藏。",
  Undo: "撤销",
  "Already in Library.": "视频已在收藏中。",
  "Saved to Library.": "已收藏到视频库。",
  "Paste a YouTube video or Shorts link.": "请粘贴 YouTube 视频或 Shorts 链接。",
  "Could not remove video. Try again.": "移除失败，请重试。",
  "Could not read saved videos. Reopen Library.": "无法读取收藏，请重新打开视频库。",
  "Could not save video. Check extension storage.": "收藏失败，请检查扩展存储空间。",
  "No active generation": "当前没有生成任务",
  "No jobs match this filter.": "当前筛选条件下没有任务。",
  "Add a video to get started.": "添加视频即可开始。",
  "Paste a valid YouTube video URL.": "请粘贴有效的 YouTube 视频链接。",
  "Local helper unavailable. Open Setup & diagnostics.": "本机助手不可用，请打开「设置与诊断」。",
  "FluentFrame is ready.": "FluentFrame 已就绪。",
  "Open FluentFrame": "打开 FluentFrame",
  "Show FluentFrame pane": "显示 FluentFrame 面板",
  "Hide FluentFrame pane": "隐藏 FluentFrame 面板",
  "Show FluentFrame": "显示 FluentFrame",
  "Hide FluentFrame": "隐藏 FluentFrame",
  "Drag learning subtitles": "拖动学习字幕",
  "Current learning events in video": "当前视频学习内容",
  "Drag panel": "拖动面板",
  "Reset FluentFrame layout": "重置 FluentFrame 布局",
  "Close FluentFrame pane": "关闭 FluentFrame 面板",
  "Close pane": "关闭面板",
  "Generate subtitles": "生成字幕",
  Generate: "生成字幕",
  "Save to Library": "收藏到视频库",
  "Open Library": "打开视频库",
  "Library ↗": "视频库 ↗",
  "Queue subtitle generation": "加入字幕生成队列",
  "Add current video to FluentFrame queue": "将当前视频加入 FluentFrame 队列",
  "Display settings": "显示设置",
  Subtitles: "字幕",
  Visible: "显示",
  Hidden: "隐藏",
  "Now pane": "当前短语面板",
  "Subtitle text": "字幕内容",
  Bilingual: "双语",
  "English only": "仅英文",
  "Panel layout": "面板布局",
  "Display style": "显示样式",
  Panel: "浮窗",
  Bar: "工具栏",
  Study: "学习侧栏",
  "Now pane text size": "当前短语字号",
  Small: "小",
  Medium: "中",
  Large: "大",
  Learning: "学习",
  Now: "当前短语",
  History: "历史",
  Notes: "我的笔记",
  "Personal Notes": "个人笔记",
  Play: "播放",
  Replay: "回看",
  "Open phrases": "查看短语",
  "Running": "正在使用",
  "Slow generation. Check the engine.": "生成较慢，请检查当前引擎。",
  "Switch now": "立即切换并生成",
  "Regenerate subtitles": "重新生成字幕",
  "Generation options": "生成选项",
  "Force regeneration": "强制重新生成",
  "Keep the original captions and redo the translation and notes.": "复用原文字幕，重新生成翻译和学习资料。",
  "Fetch captions again and refresh any enabled match lookup.": "重新获取原文字幕并重新生成。已开启的赛事名单查询也会刷新。",
  "Both options may use model quota.": "两种方式都可能消耗模型额度。",
  "Already generating this video.": "该视频正在生成中。",
  "Reload subtitles": "重新加载字幕",
  "Finish subtitles": "补全字幕",
  "Add note": "添加笔记",
  Note: "记笔记",
  Copy: "复制",
  Known: "已掌握",
  "Mark known": "标记已掌握",
  Remove: "移除",
  Open: "打开",
  Retry: "重试",
  "Show more phrases": "显示更多短语",
  "Note already saved": "已保存过这条笔记",
  "Adding note...": "正在添加笔记…",
  "Added to personal notes": "已添加到个人笔记",
  "Removed from personal notes": "已从个人笔记移除",
  "Phrase copied": "短语已复制",
  "Open a YouTube video first.": "请先打开 YouTube 视频。",
  "Adding video to queue...": "正在加入队列…",
  "Live translation stopped.": "已停止实时翻译。",
  "Starting live translation…": "正在启动实时翻译…",
  "Translation settings updated.": "已更新翻译设置。",
  "Cannot read translation settings.": "无法读取翻译设置。",
  "Preparing Chrome translation…": "正在准备 Chrome 翻译…",
  "Chrome Translator API unavailable. Check your desktop Chrome version.":
    "Chrome 翻译不可用，请检查桌面版 Chrome 版本。",
  "This language pair is unavailable in Chrome.": "Chrome 暂不支持该语言组合。",
  "Preparing Chrome language pack. Press Stop to cancel.": "正在准备语言包，点击停止可取消。",
  "Live translation on · Use English CC": "实时翻译中 · 请开启英文字幕",
  "Chrome translation failed. Start again to retry.": "Chrome 翻译失败，请重新启动。",
  "Start translation on the YouTube page to download the Chrome language pack.":
    "请在 YouTube 页面启动翻译以下载 Chrome 语言包。",
  "Invalid settings. Choose a provider and apply again.": "设置无效，请重新选择引擎并应用。",
  "Preparing language pack. Keep this popup open…": "正在准备语言包，请保持弹窗打开…",
  "Language pack ready.": "语言包已就绪。",
  "Error: Chrome Translator API unavailable.": "Chrome 翻译接口不可用。",
  "Error: Language pair unavailable.": "不支持该语言组合。",
  "Turn on English CC in YouTube. Translation runs on this device.": "请打开 YouTube 英文字幕。翻译在本机完成。",
  "On-device • macOS 15+, Command Line Tools and downloaded languages.":
    "本机翻译需要 macOS 15 或更高版本、命令行工具及已下载的语言包。",
  "Sends captions to Google’s unofficial online endpoint. It may be rate limited.":
    "字幕将发送至 Google 非官方接口，可能受到限流。",
  "Sends captions to Google Cloud Translation. Charges may apply.": "字幕将发送至 Google 云翻译，可能产生费用。",
  "Sends English captions to ChatGPT through the host’s magpie profile. Uses your ChatGPT allowance.":
    "通过本机 magpie 配置将英文字幕发送至 ChatGPT，消耗 ChatGPT 额度。",
  "Sends captions to the named model endpoint in the host config. Charges may apply.":
    "字幕将发送至本机配置指定的模型接口，可能产生费用。",
  "Full video captions go to the translation and learning APIs. Charges may apply.":
    "完整视频字幕将发送至翻译和学习接口，可能产生费用。",
  "Enable English CC for live translation. Full video captions go to both the correction API and the learning API. Charges may apply.":
    "请开启英文字幕进行实时翻译。完整视频字幕将发送至纠错和学习接口，可能产生费用。",
  "Sends captions to the selected learning CLI.": "字幕将发送至所选的学习命令行工具。",
  "Full captions also go to the correction API. Charges may apply.": "完整字幕还将发送至纠错接口，可能产生费用。",
  "Sends full video captions to the learning API. Charges may apply.": "完整视频字幕将发送至学习接口，可能产生费用。",
  "Also sends the full video captions to your configured learning CLI.":
    "完整视频字幕还将发送至已配置的学习命令行工具。",
  "Local helper failed": "本机助手运行失败",
  "Local helper disconnected before generation finished.": "生成尚未完成，本机助手已断开连接。",
  "Opening saved captions": "正在打开已保存的字幕",
  "Preparing current captions": "正在准备当前字幕",
  "Learning subtitles streaming...": "正在逐句生成学习字幕…",
  "Checking cache and captions": "正在检查缓存和字幕",
  "Preparing caption batches": "正在分批处理字幕",
  "Generating local batches": "正在本机生成字幕",
  "Still generating long-video batches": "长视频字幕仍在生成中",
  "ETA after first successful run": "首次成功后可预估时间",
  "No active tab.": "没有可用的标签页。",
  "Refresh the YouTube tab, then try again.": "请刷新 YouTube 标签页后重试。",
  "Could not reach the YouTube page.": "无法连接 YouTube 页面。",
  "Could not complete the page command.": "无法执行页面操作。",
  "Check the YouTube panel for translation status.": "请在 YouTube 面板查看翻译状态。",
  "Starting generation on this YouTube tab...": "正在启动字幕生成…",
  "Generation started on the YouTube page.": "已在 YouTube 页面开始生成。",
  "Toggling page pane...": "正在切换面板…",
  "Page pane toggled.": "已切换面板显示。",
  "Resetting page pane layout...": "正在重置布局…",
  "Page pane layout reset.": "面板布局已重置。",
  "Could not add current video to queue.": "无法将当前视频加入队列。",
  "Queue refresh failed.": "刷新队列失败。",
  "Queue request failed.": "队列请求失败。",
  "Subtitle library refresh failed.": "刷新字幕库失败。",
  "Extension was reloaded. Refresh this YouTube tab.": "扩展已重新加载，请刷新当前 YouTube 标签页。",
};

function time(value: string) {
  return value
    .replace("just now", "刚刚")
    .replace(
      /(\d+)([smhd]) ago/g,
      (_, n, u: string) => n + ({ s: " 秒", m: " 分钟", h: " 小时", d: " 天" } as Record<string, string>)[u] + "前",
    )
    .replace(
      /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d+)(?:, (\d+))?$/,
      (_, month, day, year) =>
        (year ? year + "年" : "") +
        ("Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ").indexOf(month) + 1) +
        "月" +
        day +
        "日",
    );
}

export function chinese(text: string): string {
  if (/^(First 500 items only\. )?New videos · \d+$/.test(text))
    return text.replace("First 500 items only. ","仅预览前 500 条。").replace("New videos","新增视频");
  if (/^New library items · \d+$/.test(text)) return text.replace("New library items","待导入项目");
  if (Object.hasOwn(labels, text)) return labels[text]!;
  if (text.startsWith("English → ")) return text.replace("English → ", "英语 → ");
  if (text.startsWith("Remove ") && text.endsWith(" from Library")) return "从视频库移除「" + text.slice(7, -13) + "」";
  const saved = /^Saved (.+?) · Open on YouTube ↗(?: · (\d+:\d{2}))?$/.exec(text);
  if (saved) return time(saved[1]!) + "收藏 · " +
    (saved[2] ? "从 " + saved[2] + " 继续观看 ↗" : "在 YouTube 打开 ↗");
  if (text.startsWith("Generating: "))
    return text
      .replace(/^Generating: /, "正在生成：")
      .replace(
        / - (preparing captions|\d+\/\d+) - (.*)$/,
        (_, n, t) => " · " + (n === "preparing captions" ? "准备字幕" : n) + " · " + time(t),
      );
  if (text.startsWith("Queued ") && text.includes(" · Running "))
    return text
      .replace("Queued", "排队")
      .replace("Running", "生成中")
      .replace("Ready", "已完成")
      .replace("Failed", "失败");
  if (text.startsWith("OK - ") || text.startsWith("Needs setup - "))
    return text
      .replace("OK - ", "正常 · ")
      .replace("Needs setup - ", "待配置 · ")
      .replace("Native host", "本机助手")
      .replace("Specified native messaging host not found.", "找不到本机助手。")
      .replace("not connected", "未连接")
      .replace("Agent", "生成工具")
      .replace(" agent", " 工具")
      .replace("check helper installation", "检查助手安装");
  if (text.includes(" · ")) return text.split(" · ").map(chinese).join(" · ");
  if (text.includes(". ")) {
    const prefix = Object.keys(labels).find((label) => label.endsWith(".") && text.startsWith(label + " "));
    if (prefix) return labels[prefix] + chinese(text.slice(prefix.length + 1));
  }
  if (text.startsWith("watched ")) return time(text.slice(8)) + "观看";
  if (text.startsWith("generated ")) return time(text.slice(10)) + "生成";
  if (text.startsWith("Preparing captions - updated "))
    return "准备字幕 · 更新于 " + time(text.slice("Preparing captions - updated ".length));
  return time(text)
    .replace(/^Generating learning subtitles\.\.\. ETA about /, "正在生成学习字幕，预计用时 ")
    .replace(/^Part (\d+) of (\d+) ready$/, "已完成 $1/$2")

    .replace(/^(\d+\/\d+) ready\. Generate again to retry (\d+)\.$/, "已完成 $1，再次生成可重试剩余 $2 条。")
    .replace(/^Generating (\d+\/\d+) - updated /, "生成中 $1 · 更新于 ")
    .replace(/^Preparing captions - updated /, "准备字幕 · 更新于 ")
    .replace(/^Resuming$/, "继续生成")
    .replace(/^(\d+(?:\/\d+)?) saved$/, "已保存 $1")
    .replace(/^(\d+\/\d+) studied$/, "学习字幕已处理 $1")
    .replace(/^([\d.]+) cues\/min$/, "每分钟 $1 条")
    .replace(/^Remaining ~/, "预计剩余约 ")
    .replace(/^(\d+\/\d+) translated$/, "已翻译 $1")
    .replace(/^elapsed /, "已用时 ")
    .replace(/^ETA about /, "预计用时 ")
    .replace(/^Learning subtitles ready in /, "学习字幕已就绪，用时 ")
    .replace(/^Translated subtitles ready in /, "字幕已翻译，用时 ")
    .replace(/^Ready in /, "已就绪，用时 ")
    .replace(/^(\d+[ms]) ahead$/, "已提前生成 $1")
    .replace(/(\d+)s$/, "$1 秒")
    .replace(/(\d+)m$/, "$1 分钟")
    .replace(/^Regeneration incomplete\. Previous saved results are unchanged/, "重新生成未完成，已保留原有结果")
    .replace(/^Partial subtitles saved/, "已保存部分字幕")
    .replace(/^Source subtitles only/, "仅显示原文")
    .replace(/^Note not saved:/, "笔记保存失败：")
    .replace(/^Note not removed:/, "笔记移除失败：")
    .replace(/^(\d+) videos? with subtitles$/, "$1 个视频已有字幕")
    .replace(/^(\d+) subtitles?$/, "$1 条字幕")
    .replace(/^(\d+) phrases?$/, "$1 个短语")

    .replace("YouTube requires sign-in. Try the captions in the YouTube player.", "YouTube 要求登录，请尝试使用播放器中的字幕。")
    .replace("YouTube rejected the request. Check for a yt-dlp update and retry.", "YouTube 拒绝了请求，请检查 yt-dlp 更新后重试。")
    .replace("No matching SRT or VTT captions found", "未下载到可用字幕，请检查播放器是否有英文 CC。")
    .replace("yt-dlp did not produce an SRT caption file", "yt-dlp 未能获取 SRT 字幕文件")
    .replace(/^Try again$/, "请重试");
}
