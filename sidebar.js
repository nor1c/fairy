(() => {
  const STORAGE_KEY = 'fairy_config';
  const TAB_INFO_PREFIX = 'fairy_tab_';
  const SESSION_PREFIX = 'fairy_session_';
  const CONTEXT_PREFIX = 'fairy_context_actions_';
  const SKILLS_KEY = 'fairy_skills';
  const SYSTEM_PROMPT = 'You are a helpful AI assistant. Be concise and clear. When you include code, use fenced code blocks with language tags. You can interact with the current page by writing JavaScript code blocks — the user can run them directly on the page.';

  const SHORTCUTS = [
    { label: 'Summarize', prompt: 'Summarize this page concisely.' },
    { label: 'Translate', prompt: 'Translate this page to English.' },
    { label: 'Explain', prompt: 'Explain the key concepts on this page in simple terms.' },
    { label: 'TL;DR', prompt: 'Give me a TL;DR of this page.' },
  ];

  const CONTEXT_PROMPTS = {
    'fairy-selection-ask':       text => `Answer this question or explain the following:\n\n"${text}"`,
    'fairy-selection-summarize': text => `Summarize the following text concisely:\n\n"${text}"`,
    'fairy-selection-translate': text => `Translate the following text to English:\n\n"${text}"`,
    'fairy-selection-explain':   text => `Explain the following in simple terms:\n\n"${text}"`,
    'fairy-selection-factcheck':    text => `Fact-check the following claims. For each claim, assess credibility, identify potential misinformation, and provide counter-evidence or corrections:\n\n"${text}"`,
    'fairy-link-summarize':         url  => `Summarize the content of this page: ${url}\n\nFetch and analyze the page, then provide a concise summary.`,
    'fairy-link-explain':        url  => `Explain the key concepts on this page: ${url}\n\nFetch and analyze the page, then break down the main ideas.`,
    'fairy-page-summarize':      ()   => `Summarize this page concisely.`,
    'fairy-page-explain':        ()   => `Explain the key concepts on this page in simple terms.`,
  };

  const EDIT_PROMPTS = {
    'fairy-edit-continue':     text => `Continue writing the following text naturally. Output only the continuation, no preamble:\n\n"${text}"`,
    'fairy-edit-grammar':      text => `Fix the grammar, spelling, and punctuation of the following text. Output only the corrected text, nothing else:\n\n"${text}"`,
    'fairy-edit-professional': text => `Rewrite the following text in a professional, polished tone. Output only the rewritten text, nothing else:\n\n"${text}"`,
    'fairy-edit-translate':    text => `Translate the following text to English. Output only the translation, nothing else:\n\n"${text}"`,
    'fairy-edit-shorten':      text => `Shorten the following text while keeping its meaning. Output only the shortened text, nothing else:\n\n"${text}"`,
  };

  const IMAGE_PROMPTS = {
    'fairy-image-describe': 'Describe this image in detail.',
    'fairy-image-ocr':      'Extract all text visible in this image. Output only the extracted text.',
    'fairy-image-explain':  'Explain what this chart, diagram, or image shows.',
  };

  const ADVANCED_SKILLS = self.FAIRY_BUILTIN_SKILLS || [];

  // Flat registry of every skill (built-in + custom), used for /slash commands.
  // Sorted longest-label-first so multi-word names match greedily.
  let skillRegistry = [];

  function refreshSkillRegistry() {
    const flat = [];
    for (const cat of ADVANCED_SKILLS) {
      for (const skill of cat.items) flat.push({ label: skill.label, prompt: skill.prompt });
    }
    chrome.storage.sync.get(SKILLS_KEY).then(data => {
      for (const skill of data[SKILLS_KEY] || []) {
        if (skill?.label && skill?.prompt) flat.push({ label: skill.label, prompt: skill.prompt });
      }
      flat.sort((a, b) => b.label.length - a.label.length);
      skillRegistry = flat;
    });
  }

  // Parse "/skill name some argument" → { prompt, arg, label } or null.
  function matchSlashSkill(input) {
    const text = input.trim();
    if (!text.startsWith('/')) return null;
    const body = text.slice(1);
    const lower = body.toLowerCase();
    for (const skill of skillRegistry) {
      const name = skill.label.toLowerCase();
      if (lower === name) return { prompt: skill.prompt, arg: '', label: skill.label };
      if (lower.startsWith(name + ' ')) {
        return { prompt: skill.prompt, arg: body.slice(name.length).trim(), label: skill.label };
      }
    }
    return null;
  }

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
  const $slashMenu = $('slash-menu');

  const $sessionBtn = $('session-btn');
  const $sessionPanel = $('session-panel');
  const $sessionList = $('session-list');
  const $newSessionBtn = $('new-session-btn');

  const panelTabId = Number(new URLSearchParams(location.search).get('tabId'));
  let config = null;
  let currentTabId = Number.isInteger(panelTabId) && panelTabId > 0 ? panelTabId : null;
  let currentTabInfo = null;
  let sessions = new Map(); // tabId -> { chatHistory, pageContext }
  let activeRequest = null;
  const consumingContextTabs = new Set();
  let injectEnabled = true;
  let slashMenuOpen = false;
  let slashMenuItems = [];
  let slashMenuIndex = 0;
  let lastSlashQuery = null;

  // ── Config ──

  async function loadConfig() {
    const [syncData, localData] = await Promise.all([
      chrome.storage.sync.get(STORAGE_KEY),
      chrome.storage.local.get(STORAGE_KEY)
    ]);
    const synced = syncData[STORAGE_KEY] || null;
    const localKey = localData[STORAGE_KEY]?.apiKey || '';
    const migratedKey = localKey || synced?.apiKey || '';
    if (synced?.apiKey !== undefined) {
      const { apiKey, ...nonSecret } = synced;
      await Promise.all([
        chrome.storage.sync.set({ [STORAGE_KEY]: nonSecret }),
        chrome.storage.local.set({ [STORAGE_KEY]: { apiKey: migratedKey } })
      ]);
      config = { ...nonSecret, apiKey: migratedKey };
    } else {
      config = synced ? { ...synced, apiKey: migratedKey } : null;
    }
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
    if (!Number.isInteger(panelTabId) || panelTabId <= 0) {
      addMessage('error', 'This panel is not attached to a tab. Close it and open Fairy from the toolbar.');
      return;
    }
    const data = await chrome.runtime.sendMessage({ type: 'GET_PANEL_TAB', tabId: panelTabId });
    if (data?.tab) switchToTab(panelTabId, data.tab);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && Number.isInteger(panelTabId) && panelTabId > 0 && changes[TAB_INFO_PREFIX + panelTabId]) {
      const tab = changes[TAB_INFO_PREFIX + panelTabId].newValue;
      if (tab) switchToTab(panelTabId, tab);
    }
    if (area === 'sync' && changes[SKILLS_KEY]) {
      refreshSkillRegistry();
      if (!$skillsPanel.classList.contains('hidden')) renderSkillsPanel();
      if (slashMenuOpen) updateSlashMenu();
    }
  });

  function switchToTab(tabId, info) {
    if (tabId !== panelTabId) return;
    if (currentTabId === tabId && currentTabInfo) {
      const pageChanged = currentTabInfo?.url !== info?.url;
      currentTabInfo = info;
      updateTabBar(info);
      if (pageChanged) refreshPageContent(tabId);
      return;
    }
    if (currentTabId != null) saveSession(currentTabId);
    currentTabId = tabId;
    currentTabInfo = info;
    loadSession(tabId);
    updateTabBar(info);
    refreshPageContent(tabId);
    consumeContextActions(tabId);
    updateShortcutState();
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
    if (currentTabId === tabId && sessions.get(tabId) === s && content && !content.error) {
      s.pageContext = content;
      currentTabInfo = { ...currentTabInfo, url: content.url, title: content.title };
      updateTabBar(currentTabInfo);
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
      } else if (Array.isArray(msg.content)) {
        const t = msg.content.find(p => p.type === 'text')?.text || '';
        div.textContent = `${t}\n[image]`;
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
    $sessionList.replaceChildren();
    for (const [tabId, s] of sessions) {
      if (s.chatHistory.length === 0) continue;
      const firstContent = s.chatHistory.find(message => message.role === 'user')?.content;
      const previewText = Array.isArray(firstContent) ? (firstContent.find(part => part.type === 'text')?.text || '[image]') : firstContent;
      const item = document.createElement('div');
      item.className = 'session-item';
      item.dataset.tabId = tabId;
      const preview = document.createElement('span');
      preview.className = 'session-preview';
      preview.textContent = previewText?.slice(0, 60) || 'Empty session';
      const remove = document.createElement('button');
      remove.className = 'session-delete';
      remove.dataset.tabid = tabId;
      remove.title = 'Delete';
      remove.setAttribute('aria-label', 'Delete session');
      remove.textContent = '×';
      item.append(preview, remove);
      $sessionList.appendChild(item);
    }
    if (!$sessionList.children.length) {
      const empty = document.createElement('div');
      empty.className = 'session-empty';
      empty.textContent = 'No saved sessions';
      $sessionList.appendChild(empty);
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
      $sessionPanel.classList.add('hidden');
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
      const targetTabId = currentTabId;
      const expectedOrigin = self.FAIRY_HELPERS.safePageOrigin(currentTabInfo?.url);
      if (!code || !targetTabId || !expectedOrigin) return;
      if (!confirm(`Run this AI-generated JavaScript on ${expectedOrigin}? It can read and change this page.`)) return;
      runBtn.disabled = true;
      runBtn.textContent = 'Running...';
      try {
        const resp = await chrome.runtime.sendMessage({ type: 'EXECUTE_SCRIPT', tabId: targetTabId, expectedOrigin, code });
        const resultDiv = addMessage('assistant', '');
        if (resp?.error) {
          resultDiv.className = 'message error';
          resultDiv.textContent = `Error: ${resp.error}`;
        } else {
          const out = typeof resp?.result === 'object' ? JSON.stringify(resp.result, null, 2) : String(resp?.result ?? 'undefined');
          resultDiv.className = 'message assistant';
          renderAssistantContent(resultDiv, `\`\`\`\n${out}\n\`\`\``);
        }
        const s = getOrCreateSession(targetTabId);
        s.chatHistory.push({ role: 'assistant', content: resp?.error ? `Error: ${resp.error}` : `Result: ${JSON.stringify(resp?.result)}` });
        saveSession(targetTabId);
      } catch (err) {
        addMessage('error', `Execution failed: ${err.message}`);
      } finally {
        runBtn.disabled = false;
        runBtn.textContent = 'Run on page';
      }
    }
  });

  // ── Inline-edit insert bar ──

  function renderInsertBar(afterDiv, text, defaultMode, frameId, targetTabId) {
    const bar = document.createElement('div');
    bar.className = 'insert-bar';
    const replaceBtn = document.createElement('button');
    replaceBtn.className = 'insert-btn';
    replaceBtn.textContent = defaultMode === 'replace' ? 'Insert (replace selection)' : 'Insert (replace field)';
    const appendBtn = document.createElement('button');
    appendBtn.className = 'insert-btn secondary';
    appendBtn.textContent = 'Append';
    bar.appendChild(replaceBtn);
    bar.appendChild(appendBtn);
    afterDiv.appendChild(bar);
    scrollToBottom();

    const doInsert = async (mode, btn) => {
      if (!targetTabId || currentTabId !== targetTabId) {
        btn.textContent = 'Switch back to the source tab';
        btn.classList.add('insert-error');
        return;
      }
      bar.querySelectorAll('button').forEach(b => b.disabled = true);
      btn.textContent = 'Inserting...';
      try {
        const resp = await chrome.runtime.sendMessage({ type: 'WRITEBACK', tabId: targetTabId, frameId, text, mode });
        if (resp?.error) {
          btn.textContent = `Error: ${resp.error}`;
          btn.classList.add('insert-error');
        } else {
          bar.innerHTML = '<span class="insert-done">Inserted into page</span>';
        }
      } catch (err) {
        btn.textContent = `Error: ${err.message}`;
        btn.classList.add('insert-error');
      }
    };

    replaceBtn.addEventListener('click', () => doInsert(defaultMode, replaceBtn));
    appendBtn.addEventListener('click', () => doInsert('append', appendBtn));
  }

  // ── Send message ──

  function buildMessages(tabId) {
    const s = getOrCreateSession(tabId);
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

  async function sendMessage(userText, opts = {}) {
    if (activeRequest || !userText.trim() || !config || !currentTabId) return;
    const request = { id: crypto.randomUUID(), tabId: currentTabId, session: getOrCreateSession(currentTabId), controller: new AbortController() };
    activeRequest = request;
    $sendBtn.disabled = true;
    updateShortcutState();

    const s = request.session;
    const userEntry = opts.imageUrl
      ? { role: 'user', content: [{ type: 'text', text: userText }, { type: 'image_url', image_url: { url: opts.imageUrl } }] }
      : { role: 'user', content: userText };
    s.chatHistory.push(userEntry);
    addMessage('user', opts.imageUrl ? `${userText}\n[image]` : userText);

    const messages = buildMessages(request.tabId);
    const assistantDiv = addMessage('assistant', '');
    assistantDiv.classList.add('streaming');

    let fullContent = '';

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (config.apiKey) headers['Authorization'] = `Bearer ${config.apiKey}`;

      const endpoint = self.FAIRY_HELPERS.normalizeEndpoint(config.hostUrl);
      if (!endpoint) throw new Error('Use HTTPS, or HTTP only for localhost/loopback');
      const response = await fetch(`${endpoint}/v1/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model: config.model, messages, stream: true }),
        signal: request.controller.signal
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
              if (activeRequest === request && currentTabId === request.tabId && sessions.get(request.tabId) === request.session) {
                assistantDiv.innerHTML = '';
                renderAssistantContent(assistantDiv, fullContent);
                scrollToBottom();
              }
            }
          } catch { /* skip malformed */ }
        }
      }

      if (sessions.get(request.tabId) !== request.session) return;
      s.chatHistory.push({ role: 'assistant', content: fullContent });
      saveSession(request.tabId);
      if (currentTabId === request.tabId && opts.editMode && fullContent.trim()) {
        renderInsertBar(assistantDiv, fullContent.trim(), opts.editMode, opts.frameId, request.tabId);
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        assistantDiv.className = 'message error';
        assistantDiv.textContent = `Error: ${err.message}`;
      }
    } finally {
      assistantDiv.classList.remove('streaming');
      if (activeRequest === request) activeRequest = null;
      $sendBtn.disabled = Boolean(activeRequest);
      updateShortcutState();
      if (currentTabId === request.tabId) {
        $userInput.focus();
        consumeContextActions(request.tabId);
      }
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
        if (activeRequest) return;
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
            if (activeRequest) return;
            closeSkillsPanel();
            $userInput.value = '/' + skill.label + ' ';
            autoResize();
            $userInput.focus();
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
              if (activeRequest) return;
              closeSkillsPanel();
              $userInput.value = '/' + skill.label + ' ';
              autoResize();
              $userInput.focus();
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
      btn.disabled = Boolean(activeRequest);
    }
    for (const btn of skillsBtns) {
      btn.disabled = Boolean(activeRequest);
    }
  }

  $skillsOverlay.addEventListener('click', closeSkillsPanel);

  // ── Slash skill menu ──

  function getSlashQuery() {
    const v = $userInput.value;
    if (!v.startsWith('/')) return null;
    const after = v.slice(1);
    if (/[\s\n\t]/.test(after)) return null;
    return after.toLowerCase();
  }

  function computeSlashItems(query) {
    const out = [];
    for (const skill of skillRegistry) {
      const lower = skill.label.toLowerCase();
      let rank;
      if (query === '') rank = 1;
      else if (lower.startsWith(query)) rank = 0;
      else if (lower.includes(query)) rank = 1;
      else continue;
      out.push({ label: skill.label, prompt: skill.prompt, rank });
    }
    out.sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label));
    return out.slice(0, 50);
  }

  function openSlashMenu() {
    slashMenuOpen = true;
    $slashMenu.classList.remove('hidden');
  }

  function closeSlashMenu() {
    slashMenuOpen = false;
    $slashMenu.classList.add('hidden');
    $slashMenu.innerHTML = '';
    slashMenuItems = [];
    slashMenuIndex = 0;
    lastSlashQuery = null;
    $userInput.removeAttribute('aria-activedescendant');
  }

  function renderSlashMenu() {
    $slashMenu.innerHTML = '';
    slashMenuItems.forEach((item, i) => {
      const row = document.createElement('div');
      row.className = 'slash-item' + (i === slashMenuIndex ? ' active' : '');
      row.setAttribute('role', 'option');
      row.id = 'slash-item-' + i;
      row.dataset.index = String(i);
      row.setAttribute('aria-selected', i === slashMenuIndex ? 'true' : 'false');
      const label = document.createElement('span');
      label.className = 'slash-item-label';
      label.textContent = item.label;
      row.appendChild(label);
      const hintText = (item.prompt || '').replace(/\s+/g, ' ').trim();
      if (hintText) {
        const hint = document.createElement('span');
        hint.className = 'slash-item-hint';
        hint.textContent = hintText.length > 60 ? hintText.slice(0, 60) + '…' : hintText;
        row.appendChild(hint);
      }
      $slashMenu.appendChild(row);
    });
    const active = $slashMenu.children[slashMenuIndex];
    if (active) {
      $userInput.setAttribute('aria-activedescendant', active.id);
      active.scrollIntoView({ block: 'nearest' });
    }
  }

  function updateSlashMenu() {
    const q = getSlashQuery();
    if (q === null) { closeSlashMenu(); return; }
    const items = computeSlashItems(q);
    if (items.length === 0) { closeSlashMenu(); return; }
    if (q !== lastSlashQuery) slashMenuIndex = 0;
    lastSlashQuery = q;
    slashMenuItems = items;
    if (slashMenuIndex >= items.length) slashMenuIndex = 0;
    openSlashMenu();
    renderSlashMenu();
  }

  function moveSlashSelection(delta) {
    const n = slashMenuItems.length;
    if (n === 0) return;
    slashMenuIndex = (slashMenuIndex + delta + n) % n;
    renderSlashMenu();
  }

  function commitSlashMenu(idx) {
    const item = slashMenuItems[idx];
    if (!slashMenuOpen || !item) return;
    $userInput.value = '/' + item.label + ' ';
    closeSlashMenu();
    autoResize();
    $userInput.focus();
    const end = $userInput.value.length;
    $userInput.selectionStart = $userInput.selectionEnd = end;
  }

  $slashMenu.addEventListener('mousedown', e => {
    const row = e.target.closest('.slash-item');
    if (!row) return;
    e.preventDefault();
    commitSlashMenu(Number(row.dataset.index));
  });

  document.addEventListener('mousedown', e => {
    if (!slashMenuOpen) return;
    if ($slashMenu.contains(e.target) || e.target === $userInput) return;
    closeSlashMenu();
  });

  // ── Input handling ──

  function handleSend() {
    closeSlashMenu();
    const text = $userInput.value;
    if (!text.trim() || activeRequest) return;
    $userInput.value = '';
    autoResize();
    const match = matchSlashSkill(text);
    if (match) {
      sendMessage(match.arg ? `${match.prompt}\n\n"${match.arg}"` : match.prompt);
      return;
    }
    sendMessage(text);
  }

  $sendBtn.addEventListener('click', handleSend);
  $userInput.addEventListener('keydown', e => {
    if (slashMenuOpen) {
      if (e.key === 'ArrowDown') { e.preventDefault(); moveSlashSelection(1);  return; }
      if (e.key === 'ArrowUp')   { e.preventDefault(); moveSlashSelection(-1); return; }
      if (e.key === 'Enter')     { e.preventDefault(); commitSlashMenu(slashMenuIndex); return; }
      if (e.key === 'Tab')       { e.preventDefault(); commitSlashMenu(slashMenuIndex); return; }
      if (e.key === 'Escape')    { e.preventDefault(); closeSlashMenu(); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  });

  function autoResize() {
    $userInput.style.height = 'auto';
    $userInput.style.height = Math.min($userInput.scrollHeight, 120) + 'px';
  }
  $userInput.addEventListener('input', () => { autoResize(); updateSlashMenu(); });

  // ── Context menu action handler ──

  async function handleContextMenuAction(action) {
    if (action.type.startsWith('fairy-skill-')) {
      if (!action.skillPrompt) return;
      if (action.selectedText) {
        sendMessage(`${action.skillPrompt}\n\n"${action.selectedText}"`);
      } else {
        if (currentTabId) await refreshPageContent(currentTabId);
        sendMessage(action.skillPrompt);
      }
      return;
    }

    if (action.type.startsWith('fairy-edit-')) {
      const field = action.field || {};
      if (field.error) { addMessage('error', `Edit failed: ${field.error}`); return; }
      const builder = EDIT_PROMPTS[action.type];
      if (!builder) return;
      const source = field.hasSelection ? field.selText : (field.fieldText || '');
      if (!source.trim() && action.type !== 'fairy-edit-continue') {
        addMessage('error', 'The field is empty.');
        return;
      }
      const mode = field.hasSelection ? 'replace' : (action.type === 'fairy-edit-continue' ? 'append' : 'whole');
      sendMessage(builder(source), { editMode: mode, frameId: action.frameId });
      return;
    }

    if (action.type === 'fairy-element-ask') {
      const el = action.element || {};
      if (el.error) { addMessage('error', `Could not read element: ${el.error}`); return; }
      const attrStr = Object.entries(el.attrs || {}).map(([k, v]) => `${k}="${v}"`).join(' ');
      const desc = `I right-clicked this element on the page. Explain what it is and what it does.\n\nTag: <${el.tag}${attrStr ? ' ' + attrStr : ''}>\nVisible text: ${el.text || '(none)'}\nHTML:\n${el.html || ''}`;
      sendMessage(desc);
      return;
    }

    if (action.type.startsWith('fairy-image-')) {
      const prompt = IMAGE_PROMPTS[action.type];
      if (!prompt || !action.srcUrl) return;
      sendMessage(prompt, { imageUrl: action.srcUrl });
      return;
    }

    const builder = CONTEXT_PROMPTS[action.type];
    if (!builder) return;

    let prompt;
    if (action.type.startsWith('fairy-selection-')) {
      if (!action.selectedText) return;
      prompt = builder(action.selectedText);
    } else if (action.type.startsWith('fairy-link-')) {
      if (!action.linkUrl) return;
      prompt = builder(action.linkUrl);
    } else if (action.type.startsWith('fairy-page-')) {
      if (currentTabId) await refreshPageContent(currentTabId);
      prompt = builder();
    }

    if (prompt) sendMessage(prompt);
  }

  async function consumeContextActions(tabId) {
    if (!tabId || tabId !== currentTabId || activeRequest || consumingContextTabs.has(tabId)) return;
    consumingContextTabs.add(tabId);
    try {
      while (tabId === currentTabId && !activeRequest) {
        const response = await chrome.runtime.sendMessage({ type: 'PEEK_CONTEXT_ACTION', tabId });
        const action = response?.action;
        if (!action || action.tabId !== tabId || tabId !== currentTabId) break;
        await handleContextMenuAction(action);
        await chrome.runtime.sendMessage({ type: 'ACK_CONTEXT_ACTION', tabId, actionId: action.id });
      }
    } finally {
      consumingContextTabs.delete(tabId);
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && currentTabId && changes[CONTEXT_PREFIX + currentTabId]?.newValue) {
      consumeContextActions(currentTabId);
    }
  });

  // ── Init ──

  loadConfig().then(async () => {
    renderShortcuts();
    refreshSkillRegistry();
    await initTab();
    await consumeContextActions(currentTabId);
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if ((area === 'sync' || area === 'local') && changes[STORAGE_KEY]) loadConfig();
  });
})();
