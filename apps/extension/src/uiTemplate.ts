export function createCoachRoot(doc: Document): HTMLElement {
  const root = doc.createElement("section");
  root.id = "ff-root";
  root.dataset.overlayHidden = "false";
  root.dataset.layout = "panel";
  root.dataset.panelCollapsed = "false";
  root.dataset.hasResult = "false";
  root.dataset.nowPaneHidden = "false";
  root.dataset.nowSize = "medium";
  root.dataset.subtitleLanguageMode = "bilingual";
  const mark = `<svg class="ff-brand-mark" viewBox="0 0 32 32" aria-hidden="true">
            <path d="M6 8h20v14H15l-5 4v-4H6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
            <path d="M10 13h12M10 17h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          </svg>`;
  root.innerHTML = `
    <button id="ff-video-badge" type="button" aria-label="Open FluentFrame" title="FluentFrame">
      ${mark}
    </button>
    <div id="ff-overlay" aria-live="polite">
      <div class="ff-caption-card" aria-label="Drag learning subtitles">
        <div id="ff-english"></div>
        <div id="ff-chinese"></div>
      </div>
    </div>
    <aside id="ff-video-now" aria-label="Current learning events in video" data-now-size="medium" hidden>
      <div class="ff-now-zoom">
        <button type="button" data-zoom="small" aria-label="Shrink phrase pane" title="Shrink phrase pane"></button>
        <button type="button" data-zoom="large" aria-label="Enlarge phrase pane" title="Enlarge phrase pane"></button>
      </div>
      <div class="ff-now-cards"></div>
    </aside>
    <aside id="ff-panel" aria-label="FluentFrame">
      <div class="ff-header">
        <div class="ff-drag-handle" aria-label="Drag panel">
          <span aria-hidden="true"></span>
        </div>
        <div class="ff-brand">
          ${mark}
          <div>
            <div class="ff-title">FluentFrame</div>
            <div class="ff-subtitle">English captions</div>
          </div>
        </div>
        <div class="ff-header-actions">
          <button id="ff-reset-layout" class="ff-icon-button" type="button" aria-label="Reset FluentFrame layout" title="Reset layout">↺</button>
          <button id="ff-hide-panel" class="ff-icon-button" type="button" aria-label="Close FluentFrame pane" title="Close pane">
            <span aria-hidden="true">×</span>
          </button>
        </div>
      </div>

      <div class="ff-actions">
        <button id="ff-generate" class="ff-command ff-primary" type="button" aria-label="Generate learning subtitles">
          <span class="ff-command-title">Generate subtitles</span>
        </button>
        <button id="ff-generation-options" type="button" aria-label="Generation options" title="Generation options" aria-expanded="false" aria-controls="ff-generation-choices">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <button id="ff-save-video" hidden class="ff-command" type="button" aria-label="Save to Library">
          <svg width="15" height="17" viewBox="0 0 16 18" aria-hidden="true"><path d="M3 2h10v14l-5-3.5L3 16z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg><span>Save to Library</span>
        </button>
        <button id="ff-enqueue" title="Queue subtitle generation" class="ff-command" type="button" aria-label="Add current video to FluentFrame queue">
          <svg width="19" height="19" viewBox="0 0 20 20" aria-hidden="true" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M3 5h13M3 10h6M3 15h5M15 10v7m-3.5-3.5h7"/></svg>
        </button>
      </div>
      <div id="ff-generation-choices" hidden>
        <button type="button" id="ff-regenerate">
          <strong>Regenerate subtitles</strong>
          <span>Keep the original captions and redo the translation and notes.</span>
        </button>
        <button type="button" id="ff-force">
          <strong>Force regeneration</strong>
          <span>Fetch captions again and refresh any enabled match lookup.</span>
        </button>
        <p>Both options may use model quota.</p>
      </div>
      <div id="ff-live-status" role="status" hidden></div>
      <div id="ff-running" hidden><span class="ff-setting-label">Running</span> · <strong id="ff-provider"></strong></div>
      <button type="button" id="ff-switch" hidden>Switch now</button>
      <button type="button" id="ff-stop" hidden>Stop generation</button>
      <div id="ff-status" role="status">Ready</div>
      <div id="ff-sports-source" hidden><a href="https://sportscore.com/" rel="dofollow noopener noreferrer" target="_blank" title="Sports data by SportScore">Powered by SportScore</a></div>
      <button type="button" id="ff-caption-fallback" hidden>Translate English CC with Chrome</button>
      <progress id="ff-completion" hidden aria-label="Generation progress"></progress>
      <div id="ff-progress" aria-live="off" hidden></div>

      <details id="ff-display">
        <summary>Display settings</summary>
        <button type="button" id="ff-reopen" hidden>Reload subtitles</button>
        <div class="ff-control-row">
          <button id="ff-toggle-overlay" class="ff-quiet-button" type="button" aria-pressed="false">
            <span class="ff-command-title">Subtitles</span>
            <span class="ff-command-meta">Visible</span>
          </button>

          <button id="ff-toggle-now" data-learning-only class="ff-quiet-button" type="button" aria-pressed="false">
            <span class="ff-command-title">Now pane</span>
            <span class="ff-command-meta">Visible</span>
          </button>

          <button id="ff-toggle-subtitle-language" class="ff-quiet-button" type="button" aria-pressed="false">
            <span class="ff-command-title">Subtitle text</span>
            <span class="ff-command-meta">Bilingual</span>
          </button>

          <label class="ff-language-row" data-learning-only>US pronunciation (IPA)<input type="checkbox" id="ff-ipa" checked></label>
          <label class="ff-language-row" data-learning-only>Fill missing IPA offline<input type="checkbox" id="ff-fill-ipa"></label>
          <label class="ff-language-row">Interface language<select aria-label="Interface language" id="ff-ui-language"><option value="en" lang="en">English</option><option value="zh-CN" lang="zh-CN">简体中文</option></select></label>
          <span class="ff-setting-label">Panel layout</span>
          <div class="ff-layout-switch" aria-label="Display style">
            <button type="button" data-layout-option="panel" aria-pressed="true">Panel</button>
            <button type="button" data-layout-option="toolbar" aria-pressed="false">Bar</button>
            <button type="button" data-layout-option="drawer" aria-pressed="false">Study</button>
          </div>

          <span class="ff-setting-label" data-learning-only>Now pane text size</span>
          <div class="ff-layout-switch" data-learning-only aria-label="Now pane text size">
            <button type="button" data-now-size="small" aria-pressed="false">Small</button>
            <button type="button" data-now-size="medium" aria-pressed="true">Medium</button>
            <button type="button" data-now-size="large" aria-pressed="false">Large</button>
          </div>
        </div>
      </details>
      <section id="ff-study">
        <section id="ff-filters" hidden>
          <label>Level<select id="ff-level" aria-label="Learning level">
            <option value="basic">Foundation</option>
            <option value="useful" selected>Standard</option>
            <option value="advanced">Advanced</option>
          </select></label>
          <label><input id="ff-hide-known" type="checkbox" />Hide known</label>
          <button id="ff-export-notes" type="button" disabled title="Download filtered phrases as Markdown">Export notes</button>
        </section>
        <nav class="ff-layout-switch" aria-label="Learning">
          <button type="button" aria-controls="ff-current-phrase" aria-pressed="true">Now</button>
          <button type="button" aria-controls="ff-phrase-list" aria-pressed="false">Phrases</button>
          <button type="button" aria-controls="ff-notes-list" aria-pressed="false">Notes</button>
        </nav>
        <div id="ff-current-phrase" aria-live="polite"></div>
        <div id="ff-phrase-list" hidden></div>
        <div id="ff-notes-list" aria-label="Personal Notes" aria-live="polite" hidden></div>
      </section>
    </aside>
  `;
  return root;
}

export function compactProgressMessage(message?: string): string | undefined {
  if (message?.startsWith("Generating learning subtitles... ETA about ")) {
    return message.replace("Generating learning subtitles... ", "");
  }
  if (message === "Generating learning subtitles... ETA after first run") {
    return "ETA after first successful run";
  }
  if (message?.startsWith("Learning subtitles ready in ")) {
    return message.replace("Learning subtitles ready in ", "Ready in ");
  }
  return undefined;
}
