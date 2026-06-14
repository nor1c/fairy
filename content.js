// Track the last right-clicked element so the service worker can read a
// descriptor of it when a Fairy context-menu item is clicked.
(() => {
  window.addEventListener('contextmenu', e => {
    window.__fairyLastEl = e.target;
  }, true);
})();
