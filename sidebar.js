(() => {
  const STORAGE_KEY = 'fairy_config';
  const SESSION_KEY = 'fairy_active_tab';
  const SESSION_PREFIX = 'fairy_session_';
  const SKILLS_KEY = 'fairy_skills';
  const SYSTEM_PROMPT = 'You are a helpful AI assistant. Be concise and clear. When you include code, use fenced code blocks with language tags. You can interact with the current page by writing JavaScript code blocks — the user can run them directly on the page.';

  const SHORTCUTS = [
    { label: 'Summarize', prompt: 'Summarize this page concisely.' },
    { label: 'Translate', prompt: 'Translate this page to English.' },
    { label: 'Explain', prompt: 'Explain the key concepts on this page in simple terms.' },
    { label: 'TL;DR', prompt: 'Give me a TL;DR of this page.' },
  ];

  const ADVANCED_SKILLS = [
    {
      category: 'Comprehension',
      items: [
        { label: 'Break it down', prompt: 'Break down the foundational concepts on this page step-by-step, using examples to build understanding.' },
        { label: 'Explain simply', prompt: 'Simplify the complex text on this page using analogies suited for a kindergarten level.' },
        { label: 'Explain slang or jargon', prompt: 'Decode any informal terms, slang, or jargon on this page. Explain their origins, advise on usage, and suggest alternatives.' },
      ]
    },
    {
      category: 'Analysis',
      items: [
        { label: 'Quotes', prompt: 'Highlight notable statements from this page and explain why each one matters.' },
        { label: 'Action items', prompt: 'Scan this page for tasks and generate a list of actions, owners, and status.' },
        { label: 'Opposing view', prompt: 'Note the valid points of the argument on this page and build a respectful counter-argument.' },
        { label: 'Summarize as Table', prompt: 'Extract recurring data from this page to create a clean and organized tabular format.' },
        { label: 'Build timeline', prompt: 'Identify dates on this page and build a chronological sequence of events.' },
        { label: 'Check reading level', prompt: 'Estimate the grade level of the content on this page to help determine the intended audience.' },
        { label: "What's in this?", prompt: 'Create an infographic-style breakdown for the recipe or product described on this page.' },
      ]
    },
    {
      category: 'Writing',
      items: [
        { label: 'Executive summary', prompt: 'Condense this page by front-loading results and cutting content for a scannable overview.' },
        { label: 'Rewrite friendly', prompt: 'Rewrite the text on this page with a friendly tone. Soften language with transitions and turn commands into polite requests.' },
        { label: 'Shorten text', prompt: 'Cut the word count of this page by half, removing filler and redundancy while keeping the meaning.' },
        { label: 'Correct grammar', prompt: 'Fix grammar, spelling, and punctuation on this page while keeping the original tone and voice.' },
        { label: 'Suggest replies', prompt: 'Analyze the tone of this page and offer three replies: a quick note, a full answer, and a diplomatic response.' },
      ]
    }
  ];

  const $ = id => document.getElementById(id);
  const $messages = $('messages');
  const $chatContainer = $('chat-container');
  const $userInput = $('user-input');
  const $sendBtn = $('send-btn');
  const $configNotice = $('config-notice');
  const $openSettings = $('open-settings');
  const $settingsBtn = $('settings-btn');
  const $tabBar = $('tab-bar');
  const $tabFavicon = $('tab-favicon');
  const $tabTitle = $('tab-title');
  const $refreshContentBtn = $('refresh-content-btn');

  const $sessionBtn = $('session-btn');
  const $sessionPanel = $('session-panel');
  const $sessionList = $('session-list');
  const $newSessionBtn = $('new-session-btn');

  let config = null;
  let currentTabId = null;
  let currentTabInfo = null;
  let sessions = new Map(); // tabId -> { chatHistory, pageContext }
  let isStreaming = false;
  let abortController = null;
  let injectEnabled = true;

  // ── Config ──

  async function loadConfig() {
    const data = await chrome.storage.sync.get(STORAGE_KEY);
    config = data[STORAGE_KEY] || null;
    const ok = config && config.hostUrl && config.model;
    $configNotice.classList.toggle('hidden', ok);
    $('input-area').classList.toggle('hidden', !ok);
    $shortcutBar.classList.toggle('hidden', !ok);
    if (ok) $userInput.focus();
  }

  $openSettings?.addEventListener('click', e => { e.preventDefault(); chrome.runtime.openOptionsPage(); });
  $settingsBtn?.addEventListener('click', () => chrome.runtime.openOptionsPage());

  // ── Tab tracking ──

  async function initTab() {
    const data = await chrome.runtime.sendMessage({ type: 'GET_ACTIVE_TAB' });
    const tab = data[SESSION_KEY];
    if (tab?.id) switchToTab(tab.id, tab);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes[SESSION_KEY]) {
      const tab = changes[SESSION_KEY].newValue;
      if (tab?.id && tab.id !== currentTabId) switchToTab(tab.id, tab);
    }
  });

  function switchToTab(tabId, info) {
    if (currentTabId === tabId) return;
    if (currentTabId != null) saveSession(currentTabId);
    currentTabId = tabId;
    currentTabInfo = info;
    loadSession(tabId);
    updateTabBar(info);
    refreshPageContent(tabId);
  }

  function updateTabBar(info) {
    if (!info?.url) {
      $tabBar.classList.add('hidden');
      return;
    }
    $tabBar.classList.remove('hidden');
    if (info.favIconUrl) {
      $tabFavicon.src = info.favIconUrl;
      $tabFavicon.style.display = '';
    } else {
      $tabFavicon.style.display = 'none';
    }
    $tabTitle.textContent = info.title || info.url;
  }

  async function refreshPageContent(tabId) {
    if (!tabId) return;
    const s = sessions.get(tabId);
    if (!s) return;
    const content = await chrome.runtime.sendMessage({ type: 'GET_PAGE_CONTENT', tabId });
    if (content && !content.error) {
      s.pageContext = content;
    }
  }

  $refreshContentBtn.addEventListener('click', () => {
    if (currentTabId) refreshPageContent(currentTabId);
  });

  // ── Session management ──

  function getOrCreateSession(tabId) {
    if (!sessions.has(tabId)) {
      sessions.set(tabId, { chatHistory: [], pageContext: null });
    }
    return sessions.get(tabId);
  }

  function saveSession(tabId) {
    const s = sessions.get(tabId);
    if (s) {
      chrome.storage.session.set({ [SESSION_PREFIX + tabId]: s.chatHistory });
    }
  }

  async function loadSession(tabId) {
    const s = getOrCreateSession(tabId);
    if (s.chatHistory.length === 0) {
      const data = await chrome.storage.session.get(SESSION_PREFIX + tabId);
      const saved = data[SESSION_PREFIX + tabId];
      if (saved?.length) s.chatHistory = saved;
    }
    renderSession();
    $sessionPanel.classList.add('hidden');
  }

  function renderSession() {
    $messages.innerHTML = '';
    const s = sessions.get(currentTabId);
    if (!s) return;
    for (const msg of s.chatHistory) {
      if (msg.role === 'system') continue;
      const div = addMessage(msg.role, '');
      if (msg.role === 'assistant') {
        renderAssistantContent(div, msg.content);
      } else {
        div.textContent = msg.content;
      }
    }
    scrollToBottom();
  }

  // ── Session panel ──

  $sessionBtn.addEventListener('click', () => {
    const isOpen = !$sessionPanel.classList.contains('hidden');
    if (isOpen) {
      $sessionPanel.classList.add('hidden');
      return;
    }
    renderSessionPanel();
    $sessionPanel.classList.remove('hidden');
  });

  function renderSessionPanel() {
    $sessionList.innerHTML = '';
    for (const [tabId, s] of sessions) {
      if (s.chatHistory.length === 0) continue;
      const userMsgs = s.chatHistory.filter(m => m.role === 'user');
      const preview = userMsgs[0]?.content?.slice(0, 60) || 'Empty session';
      const div = document.createElement('div');
      div.className = 'session-item';
      div.dataset.tabId = tabId;
      div.innerHTML = `<span class="session-preview">${esc(preview)}</span><button class="session-delete" data-tabid="${tabId}" title="Delete">&times;</button>`;
      $sessionList.appendChild(div);
    }
    if ($sessionList.children.length === 0) {
      $sessionList.innerHTML = '<div class="session-empty">No saved sessions</div>';
    }
  }

  $sessionList.addEventListener('click', e => {
    const del = e.target.closest('.session-delete');
    if (del) {
      const tabId = parseInt(del.dataset.tabid);
      sessions.delete(tabId);
      chrome.storage.session.remove(SESSION_PREFIX + tabId);
      renderSessionPanel();
      return;
    }
    const item = e.target.closest('.session-item');
    if (item) {
      const tabId = parseInt(item.dataset.tabId);
      switchToTab(tabId, currentTabInfo);
    }
  });

  $newSessionBtn.addEventListener('click', () => {
    if (!currentTabId) return;
    saveSession(currentTabId);
    sessions.set(currentTabId, { chatHistory: [], pageContext: null });
    chrome.storage.session.remove(SESSION_PREFIX + currentTabId);
    $messages.innerHTML = '';
    $sessionPanel.classList.add('hidden');
  });

  // ── Rendering ──

  function addMessage(role, content) {
    const div = document.createElement('div');
    div.className = `message ${role}`;
    div.textContent = content;
    $messages.appendChild(div);
    scrollToBottom();
    return div;
  }

  function scrollToBottom() {
    $chatContainer.scrollTop = $chatContainer.scrollHeight;
  }

  function esc(str) {
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  function renderInlineMarkdown(text) {
    const escaped = esc(text);
    return escaped
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/__(.+?)__/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/_(.+?)_/g, '<em>$1</em>')
      .replace(/`(.+?)`/g, '<code class="inline-code">$1</code>')
      .replace(/~~(.+?)~~/g, '<del>$1</del>')
      .replace(/\n/g, '<br>');
  }

  function parseMarkdownTable(text) {
    const lines = text.trim().split('\n');
    if (lines.length < 2) return null;
    const headerCells = lines[0].split('|').map(c => c.trim()).filter(c => c !== '');
    if (headerCells.length === 0) return null;
    const separatorLine = lines[1];
    if (!/^\|?[\s\-:|]+\|?$/.test(separatorLine)) return null;
    const dataRows = lines.slice(2).filter(line => line.trim() !== '');
    const parsedRows = dataRows.map(row =>
      row.split('|').map(c => c.trim()).filter((c, i, arr) => !(i === 0 && c === '') && !(i === arr.length - 1 && c === ''))
    );
    let html = '<div class="md-table-wrap">';
    html += '<div class="md-table-actions"><button class="md-table-export" data-format="csv">CSV</button><button class="md-table-export" data-format="xlsx">XLSX</button></div>';
    html += '<table class="md-table"><thead><tr>';
    for (const cell of headerCells) {
      html += `<th>${renderInlineMarkdown(cell)}</th>`;
    }
    html += '</tr></thead><tbody>';
    for (const cells of parsedRows) {
      html += '<tr>';
      for (const cell of cells) {
        html += `<td>${renderInlineMarkdown(cell)}</td>`;
      }
      html += '</tr>';
    }
    html += '</tbody></table></div>';
    return html;
  }

  function exportTableToCSV(table) {
    const rows = [];
    for (const tr of table.querySelectorAll('tr')) {
      const cells = [];
      for (const cell of tr.querySelectorAll('th, td')) {
        let val = cell.textContent.replace(/"/g, '""');
        if (val.includes(',') || val.includes('"') || val.includes('\n')) val = `"${val}"`;
        cells.push(val);
      }
      rows.push(cells.join(','));
    }
    return rows.join('\n');
  }

  function exportTableToXLSX(table) {
    const header = '<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>';
    const ns = '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Sheet1"><Table>';
    let rows = '';
    for (const tr of table.querySelectorAll('tr')) {
      rows += '<Row>';
      for (const cell of tr.querySelectorAll('th, td')) {
        const tag = cell.tagName === 'TH' ? 'Cell ss:StyleID="header"' : 'Cell';
        rows += `<${tag}><Data ss:Type="String">${cell.textContent.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</Data></${tag}>`;
      }
      rows += '</Row>';
    }
    return header + ns + rows + '</Table></Worksheet></Workbook>';
  }

  document.addEventListener('click', e => {
    const btn = e.target.closest('.md-table-export');
    if (!btn) return;
    const wrap = btn.closest('.md-table-wrap');
    const table = wrap?.querySelector('.md-table');
    if (!table) return;
    const format = btn.dataset.format;
    let content, mime, ext;
    if (format === 'csv') {
      content = exportTableToCSV(table);
      mime = 'text/csv;charset=utf-8;';
      ext = 'csv';
    } else {
      content = exportTableToXLSX(table);
      mime = 'application/vnd.ms-excel';
      ext = 'xls';
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `table_export.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  });

  function renderAssistantContent(div, text) {
    div.innerHTML = '';
    const parts = text.split(/(```[\s\S]*?```)/g);
    for (const part of parts) {
      if (part.startsWith('```')) {
        const match = part.match(/^```(\w*)\n([\s\S]*?)```$/);
        if (match) {
          const lang = match[1] || 'text';
          const code = match[2];
          const block = document.createElement('div');
          block.className = 'code-block';
          const header = document.createElement('div');
          header.className = 'code-header';
          header.innerHTML = `<span class="code-lang">${esc(lang)}</span><button class="copy-btn" title="Copy">Copy</button>`;
          if (injectEnabled && (lang === 'js' || lang === 'javascript')) {
            const runBtn = document.createElement('button');
            runBtn.className = 'run-btn';
            runBtn.textContent = 'Run on page';
            runBtn.dataset.code = code;
            header.appendChild(runBtn);
          }
          block.appendChild(header);
          const pre = document.createElement('pre');
          const codeEl = document.createElement('code');
          codeEl.textContent = code;
          pre.appendChild(codeEl);
          block.appendChild(pre);
          div.appendChild(block);
        } else {
          div.innerHTML += renderInlineMarkdown(part);
        }
      } else if (part.trim()) {
        const tableMatch = part.match(/(?:^|\n)(\|.+\|(?:\n\|.+\|)+)/);
        if (tableMatch) {
          const beforeTable = part.slice(0, tableMatch.index);
          const tableStr = tableMatch[1];
          const afterTable = part.slice(tableMatch.index + tableMatch[0].length);
          if (beforeTable.trim()) {
            const span = document.createElement('span');
            span.innerHTML = renderInlineMarkdown(beforeTable);
            div.appendChild(span);
          }
          const tableHtml = parseMarkdownTable(tableStr);
          if (tableHtml) {
            div.innerHTML += tableHtml;
          }
          if (afterTable.trim()) {
            const span = document.createElement('span');
            span.innerHTML = renderInlineMarkdown(afterTable);
            div.appendChild(span);
          }
        } else {
          const span = document.createElement('span');
          span.innerHTML = renderInlineMarkdown(part);
          div.appendChild(span);
        }
      }
    }
  }

  // Code block actions
  document.addEventListener('click', async e => {
    const copyBtn = e.target.closest('.copy-btn');
    if (copyBtn) {
      const code = copyBtn.closest('.code-block')?.querySelector('code')?.textContent;
      if (code) {
        await navigator.clipboard.writeText(code);
        copyBtn.textContent = 'Copied!';
        setTimeout(() => copyBtn.textContent = 'Copy', 1500);
      }
      return;
    }
    const runBtn = e.target.closest('.run-btn');
    if (runBtn) {
      const code = runBtn.dataset.code;
      if (!code || !currentTabId) return;
      runBtn.disabled = true;
      runBtn.textContent = 'Running...';
      try {
        const resp = await chrome.runtime.sendMessage({ type: 'EXECUTE_SCRIPT', tabId: currentTabId, code });
        const resultDiv = addMessage('assistant', '');
        if (resp?.error) {
          resultDiv.className = 'message error';
          resultDiv.textContent = `Error: ${resp.error}`;
        } else {
          const out = typeof resp?.result === 'object' ? JSON.stringify(resp.result, null, 2) : String(resp?.result ?? 'undefined');
          resultDiv.className = 'message assistant';
          renderAssistantContent(resultDiv, `\`\`\`\n${out}\n\`\`\``);
        }
        const s = getOrCreateSession(currentTabId);
        s.chatHistory.push({ role: 'assistant', content: resp?.error ? `Error: ${resp.error}` : `Result: ${JSON.stringify(resp?.result)}` });
      } catch (err) {
        addMessage('error', `Execution failed: ${err.message}`);
      } finally {
        runBtn.disabled = false;
        runBtn.textContent = 'Run on page';
      }
    }
  });

  // ── Send message ──

  function buildMessages() {
    const s = getOrCreateSession(currentTabId);
    const sysParts = [SYSTEM_PROMPT];
    if (config?.instruction) {
      sysParts.push(`Additional instructions: ${config.instruction}`);
    }
    if (s.pageContext) {
      const { url, title, text } = s.pageContext;
      sysParts.push(`Current page URL: ${url}\nCurrent page title: ${title}\nPage content:\n${text}`);
    }
    return [
      { role: 'system', content: sysParts.join('\n\n') },
      ...s.chatHistory.filter(m => m.role !== 'system')
    ];
  }

  async function sendMessage(userText) {
    if (isStreaming || !userText.trim() || !config) return;
    isStreaming = true;
    $sendBtn.disabled = true;
    updateShortcutState();

    const s = getOrCreateSession(currentTabId);
    s.chatHistory.push({ role: 'user', content: userText });
    addMessage('user', userText);

    const messages = buildMessages();
    const assistantDiv = addMessage('assistant', '');
    assistantDiv.classList.add('streaming');

    abortController = new AbortController();
    let fullContent = '';

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (config.apiKey) headers['Authorization'] = `Bearer ${config.apiKey}`;

      const response = await fetch(`${config.hostUrl}/v1/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model: config.model, messages, stream: true }),
        signal: abortController.signal
      });

      if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed?.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (payload === '[DONE]') continue;
          try {
            const delta = JSON.parse(payload).choices?.[0]?.delta?.content;
            if (delta) {
              fullContent += delta;
              assistantDiv.innerHTML = '';
              renderAssistantContent(assistantDiv, fullContent);
              scrollToBottom();
            }
          } catch { /* skip malformed */ }
        }
      }

      s.chatHistory.push({ role: 'assistant', content: fullContent });
      saveSession(currentTabId);
    } catch (err) {
      if (err.name !== 'AbortError') {
        assistantDiv.className = 'message error';
        assistantDiv.textContent = `Error: ${err.message}`;
      }
    } finally {
      assistantDiv.classList.remove('streaming');
      isStreaming = false;
      $sendBtn.disabled = false;
      abortController = null;
      updateShortcutState();
      $userInput.focus();
    }
  }

  // ── Shortcut bar ──

  const $shortcutBar = $('shortcut-bar');
  const $skillsPanel = $('skills-panel');
  const $skillsOverlay = $('skills-overlay');
  let shortcutBtns = [];
  let skillsBtns = [];

  function renderShortcuts() {
    $shortcutBar.innerHTML = '';
    shortcutBtns = [];
    for (const sc of SHORTCUTS) {
      const btn = document.createElement('button');
      btn.className = 'shortcut-btn';
      btn.textContent = sc.label;
      btn.addEventListener('click', () => {
        if (isStreaming) return;
        sendMessage(sc.prompt);
      });
      shortcutBtns.push(btn);
      $shortcutBar.appendChild(btn);
    }

    const sep = document.createElement('span');
    sep.className = 'shortcut-sep';
    $shortcutBar.appendChild(sep);

    const skillsBtn = document.createElement('button');
    skillsBtn.className = 'shortcut-btn skills-toggle';
    skillsBtn.textContent = '✦ Skills';
    skillsBtn.addEventListener('click', toggleSkillsPanel);
    shortcutBtns.push(skillsBtn);
    $shortcutBar.appendChild(skillsBtn);

    $shortcutBar.classList.toggle('hidden', !config);
  }

  function toggleSkillsPanel() {
    const isOpen = !$skillsPanel.classList.contains('hidden');
    if (isOpen) {
      closeSkillsPanel();
    } else {
      openSkillsPanel();
    }
  }

  function openSkillsPanel() {
    renderSkillsPanel();
    $skillsOverlay.classList.remove('hidden');
    $skillsPanel.classList.remove('hidden');
    requestAnimationFrame(() => {
      $skillsOverlay.classList.add('visible');
      $skillsPanel.classList.add('visible');
    });
  }

  function closeSkillsPanel() {
    $skillsOverlay.classList.remove('visible');
    $skillsPanel.classList.remove('visible');
    setTimeout(() => {
      $skillsOverlay.classList.add('hidden');
      $skillsPanel.classList.add('hidden');
    }, 200);
  }

  function renderSkillsPanel() {
    $skillsPanel.innerHTML = '';

    const header = document.createElement('div');
    header.className = 'skills-header';
    header.innerHTML = '<span>✦ Advanced Skills</span><button class="skills-close">&times;</button>';
    header.querySelector('.skills-close').addEventListener('click', closeSkillsPanel);
    $skillsPanel.appendChild(header);

    skillsBtns = [];

    // Load custom skills from storage and merge
    chrome.storage.sync.get(SKILLS_KEY).then(data => {
      const customSkills = data[SKILLS_KEY] || [];

      // Group custom skills by category
      const customByCategory = {};
      for (const skill of customSkills) {
        const cat = skill.category || 'Custom';
        if (!customByCategory[cat]) customByCategory[cat] = [];
        customByCategory[cat].push(skill);
      }

      // Render built-in skills
      for (const cat of ADVANCED_SKILLS) {
        const catEl = document.createElement('div');
        catEl.className = 'skills-category';
        const catLabel = document.createElement('div');
        catLabel.className = 'skills-cat-label';
        catLabel.textContent = cat.category;
        catEl.appendChild(catLabel);

        const grid = document.createElement('div');
        grid.className = 'skills-grid';

        for (const skill of cat.items) {
          const btn = document.createElement('button');
          btn.className = 'skills-item-btn';
          btn.textContent = skill.label;
          btn.addEventListener('click', () => {
            if (isStreaming) return;
            closeSkillsPanel();
            sendMessage(skill.prompt);
          });
          skillsBtns.push(btn);
          grid.appendChild(btn);
        }

        catEl.appendChild(grid);
        $skillsPanel.appendChild(catEl);
      }

      // Render custom skills
      const customCategories = Object.keys(customByCategory);
      if (customCategories.length > 0) {
        for (const catName of customCategories) {
          const catEl = document.createElement('div');
          catEl.className = 'skills-category';
          const catLabel = document.createElement('div');
          catLabel.className = 'skills-cat-label';
          catLabel.textContent = catName;
          catEl.appendChild(catLabel);

          const grid = document.createElement('div');
          grid.className = 'skills-grid';

          for (const skill of customByCategory[catName]) {
            const btn = document.createElement('button');
            btn.className = 'skills-item-btn';
            btn.textContent = skill.label;
            btn.addEventListener('click', () => {
              if (isStreaming) return;
              closeSkillsPanel();
              sendMessage(skill.prompt);
            });
            skillsBtns.push(btn);
            grid.appendChild(btn);
          }

          catEl.appendChild(grid);
          $skillsPanel.appendChild(catEl);
        }
      }
    });
  }

  function updateShortcutState() {
    for (const btn of shortcutBtns) {
      btn.disabled = isStreaming;
    }
    for (const btn of skillsBtns) {
      btn.disabled = isStreaming;
    }
  }

  $skillsOverlay.addEventListener('click', closeSkillsPanel);

  // ── Input handling ──

  function handleSend() {
    const text = $userInput.value;
    if (!text.trim() || isStreaming) return;
    $userInput.value = '';
    autoResize();
    sendMessage(text);
  }

  $sendBtn.addEventListener('click', handleSend);
  $userInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  });

  function autoResize() {
    $userInput.style.height = 'auto';
    $userInput.style.height = Math.min($userInput.scrollHeight, 120) + 'px';
  }
  $userInput.addEventListener('input', autoResize);

  // ── Init ──

  loadConfig().then(() => { renderShortcuts(); initTab(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes[STORAGE_KEY]) loadConfig();
  });
})();
