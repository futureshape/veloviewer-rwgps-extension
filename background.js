// Background service worker for VeloViewer RWGPS Plugin.
// Fetches VeloViewer API endpoints on behalf of the content script,
// bypassing CORS restrictions (service workers are not subject to CORS).

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (msg.type === 'vv_fetchTiles') {
    var url = 'https://veloviewer.com/api/getExplorerTiles.php?id=' +
              msg.athleteId + '&vvext=' + msg.code;

    fetch(url)
      .then(function (r) { return r.text(); })
      .then(function (html) {
        // The response is an HTML page with a script that calls:
        //   window.top.postMessage({...}, "https://www.strava.com");
        // We need to extract the JSON payload from that postMessage call.
        var match = html.match(/window\.top\.postMessage\((\{.*?\})\s*,/s);
        if (match) {
          try {
            var data = JSON.parse(match[1]);
            sendResponse({ ok: true, data: data });
          } catch (e) {
            // The payload might contain special chars — try a more lenient parse
            // by extracting everything between the first { and the last }
            try {
              var start = html.indexOf('postMessage(') + 'postMessage('.length;
              var depth = 0, end = start;
              for (var i = start; i < html.length; i++) {
                if (html[i] === '{') depth++;
                if (html[i] === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
              }
              var payload = html.substring(start, end);
              var data = JSON.parse(payload);
              sendResponse({ ok: true, data: data });
            } catch (e2) {
              sendResponse({ ok: false, error: 'Failed to parse tile data: ' + e2.message });
            }
          }
        } else {
          sendResponse({ ok: false, error: 'No postMessage payload found in response', html: html.substring(0, 500) });
        }
      })
      .catch(function (err) {
        sendResponse({ ok: false, error: 'Fetch failed: ' + err.message });
      });

    return true; // keep the message channel open for async sendResponse
  }
});
