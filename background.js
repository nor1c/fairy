importScripts('skills.js');

(() => {
  const SESSION_KEY = 'fairy_active_tab';
  const SESSION_PREFIX = 'fairy_session_';
  const SKILL_PROMPTS_KEY = 'fairy_skill_prompts';
  const SKILL_MENU_PREFIX = 'fairy-skill-';
  const MAX_CONTENT = 8000;

  function buildMenus() {
    chrome.contextMenus.removeAll(() => {
      const parent = chrome.contextMenus.create({ id: 'fairy', title: 'Fairy', contexts: ['selection', 'link', 'page', 'editable', 'image'] });

      chrome.contextMenus.create({ id: 'fairy-selection-ask', parentId: parent, title: 'Ask about this', contexts: ['selection'] });
      chrome.contextMenus.create({ id: 'fairy-selection-summarize', parentId: parent, title: 'Summarize', contexts: ['selection'] });
      chrome.contextMenus.create({ id: 'fairy-selection-translate', parentId: parent, title: 'Translate', contexts: ['selection'] });
      chrome.contextMenus.create({ id: 'fairy-selection-explain', parentId: parent, title: 'Explain', contexts: ['selection'] });
      chrome.contextMenus.create({ id: 'fairy-selection-factcheck', parentId: parent, title: 'Fact-check', contexts: ['selection'] });

      chrome.contextMenus.create({ id: 'fairy-link-summarize', parentId: parent, title: 'Summarize linked page', contexts: ['link'] });
      chrome.contextMenus.create({ id: 'fairy-link-explain', parentId: parent, title: 'Explain linked page', contexts: ['link'] });

      chrome.contextMenus.create({ id: 'fairy-page-summarize', parentId: parent, title: 'Summarize this page', contexts: ['page'] });
      chrome.contextMenus.create({ id: 'fairy-page-explain', parentId: parent, title: 'Explain this page', contexts: ['page'] });

      // Inline editing in text fields (editable context).
      const editParent = chrome.contextMenus.create({ id: 'fairy-edit', parentId: parent, title: 'Edit with AI', contexts: ['editable'] });
      chrome.contextMenus.create({ id: 'fairy-edit-continue', parentId: editParent, title: 'Continue writing', contexts: ['editable'] });
      chrome.contextMenus.create({ id: 'fairy-edit-grammar', parentId: editParent, title: 'Fix grammar', contexts: ['editable'] });
      chrome.contextMenus.create({ id: 'fairy-edit-professional', parentId: editParent, title: 'Make professional', contexts: ['editable'] });
      chrome.contextMenus.create({ id: 'fairy-edit-translate', parentId: editParent, title: 'Translate to English', contexts: ['editable'] });
      chrome.contextMenus.create({ id: 'fairy-edit-shorten', parentId: editParent, title: 'Shorten', contexts: ['editable'] });

      // Ask about the right-clicked element (any context).
      chrome.contextMenus.create({ id: 'fairy-element-ask', parentId: parent, title: 'Ask about this element', contexts: ['all'] });

      // Image actions (image context).
      const imgParent = chrome.contextMenus.create({ id: 'fairy-image', parentId: parent, title: 'Image', contexts: ['image'] });
      chrome.contextMenus.create({ id: 'fairy-image-describe', parentId: imgParent, title: 'Describe image', contexts: ['image'] });
      chrome.contextMenus.create({ id: 'fairy-image-ocr', parentId: imgParent, title: 'Extract text (OCR)', contexts: ['image'] });
      chrome.contextMenus.create({ id: 'fairy-image-explain', parentId: imgParent, title: 'Explain chart/diagram', contexts: ['image'] });

      buildSkillMenus(parent);
    });
  }

  // Build a "Skills" submenu from built-in + custom skills, and persist an
  // id → prompt map so clicks resolve even after the worker restarts.
  function buildSkillMenus(parent) {
    chrome.storage.sync.get('fairy_skills').then(data => {
      const builtin = self.FAIRY_BUILTIN_SKILLS || [];
      const custom = data.fairy_skills || [];

      const groups = builtin.map(cat => ({ category: cat.category, items: cat.items }));
      if (custom.length) {
        const byCat = {};
        for (const s of custom) {
          const cat = s.category || 'Custom';
          (byCat[cat] = byCat[cat] || []).push(s);
        }
        for (const cat of Object.keys(byCat)) groups.push({ category: cat, items: byCat[cat] });
      }

      const promptMap = {};
      const skillsParent = chrome.contextMenus.create({
        id: 'fairy-skills', parentId: parent, title: 'Skills', contexts: ['selection', 'link', 'page']
      });

      for (const group of groups) {
        const catId = SKILL_MENU_PREFIX + 'cat-' + slug(group.category);
        chrome.contextMenus.create({
          id: catId, parentId: skillsParent, title: group.category, contexts: ['selection', 'link', 'page']
        });
        for (const skill of group.items) {
          const menuId = SKILL_MENU_PREFIX + (skill.id || slug(skill.label));
          promptMap[menuId] = skill.prompt;
          chrome.contextMenus.create({
            id: menuId, parentId: catId, title: skill.label, contexts: ['selection', 'link', 'page']
          });
        }
      }

      chrome.storage.session.set({ [SKILL_PROMPTS_KEY]: promptMap });
    });
  }

  function slug(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  // Open side panel per-tab on icon click + create context menus
  chrome.runtime.onInstalled.addListener(() => {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    buildMenus();
  });

  // Rebuild skill menus when custom skills change.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.fairy_skills) buildMenus();
  });

  // ── Track active tab ──

  async function setActiveTab(tabId) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) {
        await chrome.storage.session.set({ [SESSION_KEY]: { id: tabId, url: '', title: tab.title || '', favIconUrl: '' } });
        return;
      }
      await chrome.storage.session.set({
        [SESSION_KEY]: { id: tabId, url: tab.url, title: tab.title || '', favIconUrl: tab.favIconUrl || '' }
      });
    } catch { /* tab may have closed */ }
  }

  chrome.tabs.onActivated.addListener(info => setActiveTab(info.tabId));

  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.url || changeInfo.title || changeInfo.favIconUrl) {
      chrome.storage.session.get(SESSION_KEY).then(data => {
        if (data[SESSION_KEY]?.id === tabId) setActiveTab(tabId);
      });
    }
  });

  chrome.tabs.onRemoved.addListener(tabId => {
    chrome.storage.session.remove(SESSION_PREFIX + tabId);
  });

  // ── Extract page content ──

  async function getPageContent(tabId) {
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => ({
          url: location.href,
          title: document.title,
          text: document.body?.innerText?.slice(0, 8000) || ''
        })
      });
      return results?.[0]?.result || { url: '', title: '', text: '' };
    } catch (e) {
      return { url: '', title: '', text: '', error: e.message };
    }
  }

  // ── Execute JS on page ──

  async function executeOnPage(tabId, code) {
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        func: c => {
          try { return { result: eval(c) }; }
          catch (e) { return { error: e.message }; }
        },
        args: [code]
      });
      return results?.[0]?.result || { error: 'No result' };
    } catch (e) {
      return { error: e.message };
    }
  }

  // ── Inline editing: capture focused editable + selection ──

  async function captureEditable(tabId, frameId) {
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId, frameIds: frameId != null ? [frameId] : undefined },
        func: () => {
          const el = document.activeElement;
          if (!el) return { error: 'No active field' };
          document.querySelectorAll('[data-fairy-target]').forEach(n => n.removeAttribute('data-fairy-target'));
          el.setAttribute('data-fairy-target', '1');
          if (el.isContentEditable) {
            const sel = window.getSelection();
            const selText = sel ? sel.toString() : '';
            return { fieldText: el.innerText || '', selText, hasSelection: !!selText, editable: 'rich' };
          }
          const start = el.selectionStart, end = el.selectionEnd;
          const hasSelection = typeof start === 'number' && start !== end;
          return {
            fieldText: el.value || '',
            selText: hasSelection ? el.value.slice(start, end) : '',
            hasSelection,
            editable: 'input'
          };
        }
      });
      return results?.[0]?.result || { error: 'No result' };
    } catch (e) {
      return { error: e.message };
    }
  }

  // ── Inline editing: write text back into the tagged field ──

  async function writeBack(tabId, frameId, text, mode) {
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId, frameIds: frameId != null ? [frameId] : undefined },
        func: (t, m) => {
          const el = document.querySelector('[data-fairy-target]');
          if (!el) return { error: 'Target field not found' };
          el.focus();
          if (el.isContentEditable) {
            const sel = window.getSelection();
            if (m === 'replace' && sel && sel.rangeCount && !sel.isCollapsed) {
              const range = sel.getRangeAt(0);
              range.deleteContents();
              range.insertNode(document.createTextNode(t));
            } else if (m === 'append') {
              el.innerText = (el.innerText || '') + t;
            } else {
              el.innerText = t;
            }
          } else {
            const start = el.selectionStart, end = el.selectionEnd;
            const v = el.value || '';
            if (m === 'replace' && typeof start === 'number' && start !== end) {
              el.value = v.slice(0, start) + t + v.slice(end);
            } else if (m === 'append') {
              el.value = v + t;
            } else {
              el.value = t;
            }
          }
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          el.removeAttribute('data-fairy-target');
          return { ok: true };
        },
        args: [text, mode]
      });
      return results?.[0]?.result || { error: 'No result' };
    } catch (e) {
      return { error: e.message };
    }
  }

  // ── Capture descriptor of the right-clicked element ──

  async function captureElement(tabId, frameId) {
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId, frameIds: frameId != null ? [frameId] : undefined },
        func: () => {
          const el = window.__fairyLastEl;
          if (!el || !el.tagName) return { error: 'No element captured' };
          const attrs = {};
          for (const a of el.attributes || []) {
            if (a.name === 'class' || a.name === 'id' || a.name === 'role' || a.name.startsWith('aria-') || a.name === 'href' || a.name === 'type' || a.name === 'name') {
              attrs[a.name] = a.value;
            }
          }
          let html = '';
          try { html = el.outerHTML.slice(0, 1500); } catch { /* noop */ }
          return {
            tag: el.tagName.toLowerCase(),
            text: (el.innerText || el.textContent || '').trim().slice(0, 500),
            attrs,
            html
          };
        }
      });
      return results?.[0]?.result || { error: 'No result' };
    } catch (e) {
      return { error: e.message };
    }
  }

  // ── Message handler ──

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'GET_PAGE_CONTENT') {
      getPageContent(msg.tabId).then(sendResponse);
      return true; // async
    }
    if (msg.type === 'EXECUTE_SCRIPT') {
      executeOnPage(msg.tabId, msg.code).then(sendResponse);
      return true; // async
    }
    if (msg.type === 'WRITEBACK') {
      writeBack(msg.tabId, msg.frameId, msg.text, msg.mode).then(sendResponse);
      return true; // async
    }
    if (msg.type === 'GET_ACTIVE_TAB') {
      chrome.storage.session.get(SESSION_KEY).then(sendResponse);
      return true; // async
    }
    return false;
  });

  // ── Context menu click handler ──

  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    const menuId = info.menuItemId;
    if (typeof menuId !== 'string' || !menuId.startsWith('fairy')) return;
    if (!tab?.id) return;
    if (menuId === 'fairy' || menuId === 'fairy-skills' || menuId.startsWith(SKILL_MENU_PREFIX + 'cat-')) return;

    // Open the side panel FIRST, synchronously, while the user gesture is still
    // valid. Any `await` before this call consumes the gesture and makes
    // sidePanel.open() reject intermittently.
    chrome.sidePanel.setOptions({ tabId: tab.id, enabled: true });
    chrome.sidePanel.open({ tabId: tab.id }).catch(e => {
      console.error('[Fairy] Failed to open side panel:', e);
    });

    let skillPrompt = '';
    if (menuId.startsWith(SKILL_MENU_PREFIX)) {
      const data = await chrome.storage.session.get(SKILL_PROMPTS_KEY);
      skillPrompt = data[SKILL_PROMPTS_KEY]?.[menuId] || '';
      if (!skillPrompt) return;
    }

    const action = {
      type: menuId,
      skillPrompt,
      selectedText: info.selectionText || '',
      linkUrl: info.linkUrl || '',
      srcUrl: info.srcUrl || '',
      pageUrl: tab.url || '',
      pageTitle: tab.title || '',
      tabId: tab.id,
      frameId: info.frameId
    };

    if (menuId.startsWith('fairy-edit-')) {
      action.field = await captureEditable(tab.id, info.frameId);
    } else if (menuId === 'fairy-element-ask') {
      action.element = await captureElement(tab.id, info.frameId);
    }

    chrome.storage.session.set({ fairy_context_action: action });
  });

  // ── Ensure session data for current tab on startup ──
  chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
    if (tabs[0]) setActiveTab(tabs[0].id);
  });
})();
