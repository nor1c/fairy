importScripts('skills.js', 'helpers.js');

(() => {
  const TAB_INFO_PREFIX = 'fairy_tab_';
  const SESSION_PREFIX = 'fairy_session_';
  const CONTEXT_PREFIX = 'fairy_context_actions_';
  const SKILL_PROMPTS_KEY = 'fairy_skill_prompts';
  const SKILL_MENU_PREFIX = 'fairy-skill-';
  let menuBuild = Promise.resolve();
  let menuBuildRequested = false;
  const contextWrites = new Map();

  function createMenu(options) {
    return new Promise(resolve => chrome.contextMenus.create(options, () => {
      void chrome.runtime.lastError;
      resolve();
    }));
  }

  function removeAllMenus() {
    return new Promise(resolve => chrome.contextMenus.removeAll(resolve));
  }

  function uniqueId(prefix, value, used) {
    const base = `${prefix}-${String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item'}`;
    let id = base;
    let suffix = 2;
    while (used.has(id)) id = `${base}-${suffix++}`;
    used.add(id);
    return id;
  }

  async function performMenuBuild() {
    const data = await chrome.storage.sync.get('fairy_skills');
    const custom = Array.isArray(data.fairy_skills) ? data.fairy_skills : [];
    await removeAllMenus();
    const used = new Set();
    const add = async options => {
      used.add(String(options.id));
      await createMenu(options);
    };
    await add({ id: 'fairy', title: 'Fairy', contexts: ['selection', 'link', 'page', 'editable', 'image'] });
    const simple = [
      ['fairy-selection-ask', 'Ask about this', ['selection']], ['fairy-selection-summarize', 'Summarize', ['selection']],
      ['fairy-selection-translate', 'Translate', ['selection']], ['fairy-selection-explain', 'Explain', ['selection']],
      ['fairy-selection-factcheck', 'Fact-check', ['selection']], ['fairy-link-summarize', 'Summarize linked page', ['link']],
      ['fairy-link-explain', 'Explain linked page', ['link']], ['fairy-page-summarize', 'Summarize this page', ['page']],
      ['fairy-page-explain', 'Explain this page', ['page']], ['fairy-element-ask', 'Ask about this element', ['all']]
    ];
    for (const [id, title, contexts] of simple) await add({ id, parentId: 'fairy', title, contexts });
    await add({ id: 'fairy-edit', parentId: 'fairy', title: 'Edit with AI', contexts: ['editable'] });
    for (const [id, title] of [['continue', 'Continue writing'], ['grammar', 'Fix grammar'], ['professional', 'Make professional'], ['translate', 'Translate to English'], ['shorten', 'Shorten']]) {
      await add({ id: `fairy-edit-${id}`, parentId: 'fairy-edit', title, contexts: ['editable'] });
    }
    await add({ id: 'fairy-image', parentId: 'fairy', title: 'Image', contexts: ['image'] });
    for (const [id, title] of [['describe', 'Describe image'], ['ocr', 'Extract text (OCR)'], ['explain', 'Explain chart/diagram']]) {
      await add({ id: `fairy-image-${id}`, parentId: 'fairy-image', title, contexts: ['image'] });
    }
    await add({ id: 'fairy-skills', parentId: 'fairy', title: 'Skills', contexts: ['selection', 'link', 'page'] });

    const groups = (self.FAIRY_BUILTIN_SKILLS || []).map(group => ({ category: group.category, items: group.items }));
    const customGroups = new Map();
    for (const skill of custom) {
      if (!skill?.label || !skill?.prompt) continue;
      const category = skill.category || 'Custom';
      if (!customGroups.has(category)) customGroups.set(category, []);
      customGroups.get(category).push(skill);
    }
    for (const [category, items] of customGroups) groups.push({ category, items });
    const promptMap = {};
    for (const group of groups) {
      const categoryId = uniqueId(`${SKILL_MENU_PREFIX}cat`, group.category, used);
      await add({ id: categoryId, parentId: 'fairy-skills', title: String(group.category), contexts: ['selection', 'link', 'page'] });
      for (const skill of group.items) {
        const menuId = uniqueId(SKILL_MENU_PREFIX.slice(0, -1), skill.id || skill.label, used);
        promptMap[menuId] = skill.prompt;
        await add({ id: menuId, parentId: categoryId, title: String(skill.label), contexts: ['selection', 'link', 'page'] });
      }
    }
    await chrome.storage.session.set({ [SKILL_PROMPTS_KEY]: promptMap });
  }

  function requestMenuBuild() {
    menuBuildRequested = true;
    menuBuild = menuBuild.then(async () => {
      while (menuBuildRequested) {
        menuBuildRequested = false;
        await performMenuBuild();
      }
    }).catch(error => console.error('[Fairy] Context menu rebuild failed:', error));
    return menuBuild;
  }

  function panelPath(tabId) {
    return `sidebar.html?tabId=${tabId}`;
  }

  function panelSenderTabId(senderUrl) {
    try {
      const url = new URL(senderUrl);
      if (url.origin !== location.origin || url.pathname !== '/sidebar.html') return null;
      const tabId = Number(url.searchParams.get('tabId'));
      return Number.isInteger(tabId) && tabId > 0 ? tabId : null;
    } catch {
      return null;
    }
  }

  async function setTabInfo(tabId) {
    try {
      const tab = await chrome.tabs.get(tabId);
      const origin = self.FAIRY_HELPERS.safePageOrigin(tab.url);
      const info = { id: tabId, url: origin ? tab.url : '', title: tab.title || '', favIconUrl: origin ? (tab.favIconUrl || '') : '' };
      await chrome.storage.session.set({ [TAB_INFO_PREFIX + tabId]: info });
      return info;
    } catch {
      return null;
    }
  }

  function openPanelForTab(tabId) {
    // Both calls must start in the user-gesture turn. Awaiting setOptions first
    // causes Chrome to reject open() after the toolbar/context-menu gesture expires.
    const configure = chrome.sidePanel.setOptions({ tabId, path: panelPath(tabId), enabled: true });
    const open = chrome.sidePanel.open({ tabId });
    setTabInfo(tabId);
    Promise.all([configure, open]).catch(error => {
      console.error('[Fairy] Failed to open side panel:', error);
    });
  }

  async function getPageContent(tabId) {
    try {
      const results = await chrome.scripting.executeScript({ target: { tabId }, func: () => ({
        url: location.href, title: document.title, text: document.body?.innerText?.slice(0, 8000) || ''
      }) });
      return results?.[0]?.result || { error: 'No page content' };
    } catch (error) { return { error: error.message }; }
  }

  async function validatePageTarget(tabId, expectedOrigin) {
    if (!Number.isInteger(tabId) || !expectedOrigin) throw new Error('Invalid page target');
    const tab = await chrome.tabs.get(tabId);
    const actualOrigin = self.FAIRY_HELPERS.safePageOrigin(tab.url);
    if (!actualOrigin || actualOrigin !== expectedOrigin) throw new Error('The target page changed or is not an HTTP(S) page');
    return tab;
  }

  async function executeOnPage(tabId, code, expectedOrigin) {
    try {
      await validatePageTarget(tabId, expectedOrigin);
      if (typeof code !== 'string' || !code.trim() || code.length > 50000) throw new Error('Invalid script');
      const results = await chrome.scripting.executeScript({ target: { tabId }, func: (source, origin) => {
        if (location.origin !== origin) return { error: 'The target page changed before execution' };
        try { return { result: (0, eval)(source) }; } catch (error) { return { error: error.message }; }
      }, args: [code, expectedOrigin] });
      return results?.[0]?.result || { error: 'No result' };
    } catch (error) { return { error: error.message }; }
  }

  async function captureEditable(tabId, frameId) {
    try {
      const results = await chrome.scripting.executeScript({ target: { tabId, frameIds: frameId != null ? [frameId] : undefined }, func: () => {
        const el = document.activeElement;
        if (!el || !(el.isContentEditable || 'value' in el)) return { error: 'No active field' };
        document.querySelectorAll('[data-fairy-target]').forEach(node => node.removeAttribute('data-fairy-target'));
        el.setAttribute('data-fairy-target', '1');
        if (el.isContentEditable) {
          const text = window.getSelection()?.toString() || '';
          return { fieldText: el.innerText || '', selText: text, hasSelection: Boolean(text), editable: 'rich' };
        }
        const start = el.selectionStart, end = el.selectionEnd;
        const hasSelection = typeof start === 'number' && start !== end;
        return { fieldText: el.value || '', selText: hasSelection ? el.value.slice(start, end) : '', hasSelection, editable: 'input' };
      } });
      return results?.[0]?.result || { error: 'No result' };
    } catch (error) { return { error: error.message }; }
  }

  async function writeBack(tabId, frameId, text, mode) {
    try {
      const results = await chrome.scripting.executeScript({ target: { tabId, frameIds: frameId != null ? [frameId] : undefined }, func: (value, writeMode) => {
        const el = document.querySelector('[data-fairy-target]');
        if (!el) return { error: 'Target field not found' };
        el.focus();
        if (el.isContentEditable) {
          if (writeMode === 'append') el.innerText = (el.innerText || '') + value;
          else el.innerText = value;
        } else {
          const start = el.selectionStart, end = el.selectionEnd, old = el.value || '';
          if (writeMode === 'replace' && typeof start === 'number' && start !== end) el.value = old.slice(0, start) + value + old.slice(end);
          else if (writeMode === 'append') el.value = old + value;
          else el.value = value;
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.removeAttribute('data-fairy-target');
        return { ok: true };
      }, args: [text, mode] });
      return results?.[0]?.result || { error: 'No result' };
    } catch (error) { return { error: error.message }; }
  }

  async function captureElement(tabId, frameId) {
    try {
      const results = await chrome.scripting.executeScript({ target: { tabId, frameIds: frameId != null ? [frameId] : undefined }, func: () => {
        const el = window.__fairyLastEl;
        if (!el?.tagName) return { error: 'No element captured' };
        const attrs = {};
        for (const attr of el.attributes || []) if (['class', 'id', 'role', 'href', 'type', 'name'].includes(attr.name) || attr.name.startsWith('aria-')) attrs[attr.name] = attr.value;
        return { tag: el.tagName.toLowerCase(), text: (el.innerText || el.textContent || '').trim().slice(0, 500), attrs, html: el.outerHTML.slice(0, 1500) };
      } });
      return results?.[0]?.result || { error: 'No result' };
    } catch (error) { return { error: error.message }; }
  }

  function updateContextQueue(tabId, updater) {
    const key = CONTEXT_PREFIX + tabId;
    const prior = contextWrites.get(key) || Promise.resolve();
    const write = prior.then(async () => {
      const data = await chrome.storage.session.get(key);
      const queue = Array.isArray(data[key]) ? data[key] : [];
      const { nextQueue, result } = updater(queue);
      if (nextQueue.length) await chrome.storage.session.set({ [key]: nextQueue });
      else await chrome.storage.session.remove(key);
      return result;
    }).finally(() => {
      if (contextWrites.get(key) === write) contextWrites.delete(key);
    });
    contextWrites.set(key, write);
    return write;
  }

  function enqueueContextAction(action) {
    return updateContextQueue(action.tabId, queue => ({ nextQueue: [...queue, action], result: null }));
  }

  function peekContextAction(tabId) {
    const key = CONTEXT_PREFIX + tabId;
    const prior = contextWrites.get(key) || Promise.resolve();
    return prior.then(async () => {
      const data = await chrome.storage.session.get(key);
      const queue = Array.isArray(data[key]) ? data[key] : [];
      return queue[0] || null;
    });
  }

  function acknowledgeContextAction(tabId, actionId) {
    return updateContextQueue(tabId, queue => ({
      nextQueue: queue[0]?.id === actionId ? queue.slice(1) : queue,
      result: queue[0]?.id === actionId
    }));
  }

  chrome.runtime.onInstalled.addListener(() => {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
    chrome.sidePanel.setOptions({ enabled: false });
    requestMenuBuild();
  });
  chrome.runtime.onStartup.addListener(() => {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
    chrome.sidePanel.setOptions({ enabled: false });
    requestMenuBuild();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.fairy_skills) requestMenuBuild();
  });
  chrome.action.onClicked.addListener(tab => {
    if (tab.id) openPanelForTab(tab.id);
  });
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (!changeInfo.url && !changeInfo.title && !changeInfo.favIconUrl) return;
    chrome.sidePanel.getOptions({ tabId }).then(options => {
      if (options.enabled) setTabInfo(tabId);
    });
  });
  chrome.tabs.onRemoved.addListener(tabId => chrome.storage.session.remove([
    SESSION_PREFIX + tabId,
    CONTEXT_PREFIX + tabId,
    TAB_INFO_PREFIX + tabId
  ]));

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return false;
    const senderTabId = panelSenderTabId(sender.url);
    if (msg.type === 'GET_PAGE_CONTENT') {
      if (senderTabId !== msg.tabId) { sendResponse({ error: 'Page content is only available for this panel tab' }); return false; }
      getPageContent(msg.tabId).then(sendResponse);
      return true;
    }
    if (msg.type === 'EXECUTE_SCRIPT') {
      if (senderTabId !== msg.tabId) { sendResponse({ error: 'Script execution is only available for this panel tab' }); return false; }
      executeOnPage(msg.tabId, msg.code, msg.expectedOrigin).then(sendResponse);
      return true;
    }
    if (msg.type === 'WRITEBACK') {
      if (senderTabId !== msg.tabId) { sendResponse({ error: 'Writeback is only available for this panel tab' }); return false; }
      writeBack(msg.tabId, msg.frameId, msg.text, msg.mode).then(sendResponse);
      return true;
    }
    if (msg.type === 'PEEK_CONTEXT_ACTION' || msg.type === 'ACK_CONTEXT_ACTION') {
      if (senderTabId !== msg.tabId || !Number.isInteger(msg.tabId)) {
        sendResponse({ error: 'Invalid context-action consumer' });
        return false;
      }
      if (msg.type === 'PEEK_CONTEXT_ACTION') {
        peekContextAction(msg.tabId).then(action => sendResponse({ action }));
      } else {
        acknowledgeContextAction(msg.tabId, msg.actionId).then(acknowledged => sendResponse({ acknowledged }));
      }
      return true;
    }
    if (msg.type === 'GET_PANEL_TAB') {
      if (senderTabId !== msg.tabId) { sendResponse({ error: 'Invalid panel tab' }); return false; }
      setTabInfo(msg.tabId).then(tab => sendResponse({ tab }));
      return true;
    }
    return false;
  });

  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    const menuId = info.menuItemId;
    if (typeof menuId !== 'string' || !menuId.startsWith('fairy') || !tab?.id) return;
    if (['fairy', 'fairy-skills', 'fairy-edit', 'fairy-image'].includes(menuId) || menuId.startsWith(`${SKILL_MENU_PREFIX}cat-`)) return;
    openPanelForTab(tab.id);
    let skillPrompt = '';
    if (menuId.startsWith(SKILL_MENU_PREFIX)) {
      const data = await chrome.storage.session.get(SKILL_PROMPTS_KEY);
      skillPrompt = data[SKILL_PROMPTS_KEY]?.[menuId] || '';
      if (!skillPrompt) return;
    }
    const action = { id: crypto.randomUUID(), type: menuId, skillPrompt, selectedText: info.selectionText || '', linkUrl: info.linkUrl || '', srcUrl: info.srcUrl || '', pageUrl: tab.url || '', pageTitle: tab.title || '', tabId: tab.id, frameId: info.frameId, createdAt: Date.now() };
    if (menuId.startsWith('fairy-edit-')) action.field = await captureEditable(tab.id, info.frameId);
    else if (menuId === 'fairy-element-ask') action.element = await captureElement(tab.id, info.frameId);
    await enqueueContextAction(action);
  });
})();
