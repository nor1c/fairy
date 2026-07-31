const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeEndpoint, safePageOrigin } = require('../helpers.js');

test('allows HTTPS and explicit loopback HTTP', () => {
  assert.equal(normalizeEndpoint('https://api.example.com/'), 'https://api.example.com');
  assert.equal(normalizeEndpoint('http://localhost:20128/'), 'http://localhost:20128');
  assert.equal(normalizeEndpoint('http://127.2.3.4:80'), 'http://127.2.3.4');
  assert.equal(normalizeEndpoint('http://[::1]:8080/'), 'http://[::1]:8080');
});

test('rejects insecure remote, privileged, credentialed and malformed endpoints', () => {
  for (const value of ['http://example.com', 'chrome://settings', 'https://u:p@example.com', 'not a url']) assert.equal(normalizeEndpoint(value), null);
});

test('returns only web page origins', () => {
  assert.equal(safePageOrigin('https://example.com/path'), 'https://example.com');
  assert.equal(safePageOrigin('chrome://settings'), null);
});
