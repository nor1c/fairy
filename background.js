(() => {
  const SESSION_KEY = 'fairy_active_tab';
  const SESSION_PREFIX = 'fairy_session_';
  const MAX_CONTENT = 8000;

  // Open side panel per-tab on icon click
  chrome.runtime.onInstalled.addListener(() => {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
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
    if (msg.type === 'GET_ACTIVE_TAB') {
      chrome.storage.session.get(SESSION_KEY).then(sendResponse);
      return true; // async
    }
    return false;
  });

  // ── Ensure session data for current tab on startup ──
  chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
    if (tabs[0]) setActiveTab(tabs[0].id);
  });
})();
