const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const background = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
const sidebar = fs.readFileSync(path.join(__dirname, '..', 'sidebar.js'), 'utf8');

// These source-level checks protect extension-context boundaries that cannot be
// exercised without loading Chrome, while the pure URL rules have unit tests.
test('context actions are peeked then acknowledged through the serialized background queue', () => {
  assert.match(background, /function peekContextAction\(tabId\)/);
  assert.match(background, /function acknowledgeContextAction\(tabId, actionId\)/);
  assert.match(background, /updateContextQueue\(tabId/);
  assert.match(sidebar, /type: 'PEEK_CONTEXT_ACTION'/);
  assert.match(sidebar, /type: 'ACK_CONTEXT_ACTION'/);
  assert.doesNotMatch(background, /queue\.slice\(-20\)/);
  assert.doesNotMatch(sidebar, /DEQUEUE_CONTEXT_ACTION/);
  assert.doesNotMatch(sidebar, /chrome\.storage\.session\.(?:set|remove)\([^\n]*CONTEXT_PREFIX/);
});

test('page script checks the origin inside the injected function before eval', () => {
  assert.match(background, /if \(location\.origin !== origin\)/);
  assert.match(background, /args: \[code, expectedOrigin\]/);
});

test('same-tab URL changes refresh page context', () => {
  assert.match(sidebar, /const pageChanged = currentTabInfo\?\.url !== info\?\.url;/);
  assert.match(sidebar, /if \(pageChanged\) refreshPageContent\(tabId\);/);
});

test('side panels are explicitly opened and pinned to their tab', () => {
  assert.match(background, /const configure = chrome\.sidePanel\.setOptions\(\{ tabId, path: panelPath\(tabId\), enabled: true \}\);\s+const open = chrome\.sidePanel\.open\(\{ tabId \}\);/);
  assert.doesNotMatch(background, /await chrome\.sidePanel\.setOptions/);
  assert.match(background, /openPanelOnActionClick: false/);
  assert.match(background, /chrome\.action\.onClicked\.addListener/);
  assert.match(background, /senderTabId !== msg\.tabId/);
  assert.match(sidebar, /const panelTabId = Number\(new URLSearchParams\(location\.search\)\.get\('tabId'\)\)/);
  assert.match(sidebar, /if \(tabId !== panelTabId\) return;/);
  assert.doesNotMatch(sidebar, /GET_ACTIVE_TAB/);
});
