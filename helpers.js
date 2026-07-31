(() => {
  function parseAllowedEndpoint(value) {
    let url;
    try {
      url = new URL(String(value || '').trim());
    } catch {
      return null;
    }
    const hostname = url.hostname.toLowerCase();
    const loopbackV4 = /^127(?:\.\d{1,3}){3}$/.test(hostname) && hostname.split('.').every(part => Number(part) <= 255);
    const loopback = hostname === 'localhost' || hostname === '::1' || hostname === '[::1]' || loopbackV4;
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return null;
    if (url.username || url.password) return null;
    url.hash = '';
    return url;
  }

  function normalizeEndpoint(value) {
    const url = parseAllowedEndpoint(value);
    if (!url) return null;
    return url.href.replace(/\/$/, '');
  }

  function safePageOrigin(value) {
    try {
      const url = new URL(value);
      return (url.protocol === 'http:' || url.protocol === 'https:') ? url.origin : null;
    } catch {
      return null;
    }
  }

  const api = { parseAllowedEndpoint, normalizeEndpoint, safePageOrigin };
  const scope = typeof self !== 'undefined' ? self : globalThis;
  scope.FAIRY_HELPERS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
