// Content script: injects vv_rwgps.js into the page context and relays
// messages between the page and the background service worker.

// 1. Inject the main script into the page context
var s = document.createElement('script');
s.src = (typeof browser !== 'undefined' ? browser : chrome).runtime.getURL('vv_rwgps.js');
(document.head || document.documentElement).appendChild(s);
s.onload = function () {
  s.parentNode.removeChild(s);
};

// 2. Listen for requests from the page script (via custom events)
//    and forward them to the background service worker.
window.addEventListener('message', function (e) {
  if (e.source !== window) return;
  if (e.data && e.data.type === 'vv_fetchTiles') {
    chrome.runtime.sendMessage(
      { type: 'vv_fetchTiles', athleteId: e.data.athleteId, code: e.data.code },
      function (response) {
        // Post the response back to the page script
        window.postMessage({ type: 'vv_tileResponse', response: response }, '*');
      }
    );
  }
});

