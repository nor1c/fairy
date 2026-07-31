async function openSidePanel(tabId) {
  try {
    await chrome.sidePanel.setOptions({ tabId, enabled: true });
    await chrome.sidePanel.open({ tabId });
  } catch (e) {
    console.error('[Fairy offscreen] Failed to open side panel:', e);
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes.fairy_context_action) {
    const action = changes.fairy_context_action.newValue;
    if (action?.tabId) openSidePanel(action.tabId);
  }
});

// Handle race: action stored before listener registered
chrome.storage.session.get('fairy_context_action').then(data => {
  if (data.fairy_context_action?.tabId) openSidePanel(data.fairy_context_action.tabId);
});
