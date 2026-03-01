// =============================================================================
// VeloViewer Explorer Tiles for RideWithGPS Route Planner
// =============================================================================
// This script is injected into the page context. It:
//   1. Waits for the MapLibre GL map to be ready on /routes/new or /routes/NNNN/edit
//   2. Extracts the map instance via the React fiber tree
//   3. Fetches the user's VeloViewer explorer tile data
//   4. Draws tile overlays (visited tiles, max square, max clump, grid, new tiles)
//   5. Adds a toggle in the Layers panel
// =============================================================================

(function () {
  'use strict';

  // ---- Only run on route planner pages ----
  if (!location.pathname.match(/\/routes\/(new|[0-9]+\/edit)/)) return;

  // ---- State ----
  var vv_map = null;               // MapLibre GL map instance
  var vv_allTiles = null;           // { "x-y": {x, y, size, clumped, clump} }
  var vv_maxClump = {};             // tiles in the largest clump
  var vv_explorerTiles = null;      // decoded tile data from VeloViewer
  var vv_newTiles = {};             // tiles the planned route would add
  var vv_explorerChecked = false;   // toggle state
  var vv_explorerConfig = null;     // color config from VeloViewer
  var vv_explorerTileLineData = []; // grid line data
  var vv_checkTiles = [];           // cache for tile bounds
  var vv_clumps = [];
  var vv_drawInterval = null;
  var vv_athleteId = null;

  // Try to restore toggle state from localStorage
  try {
    vv_explorerChecked = localStorage.getItem('vv_rwgps_explorerChecked') === '1';
  } catch (e) {}

  // ---- Tile math (zoom-14 slippy tiles) ----
  function tile2long(x, z) {
    return (x / Math.pow(2, z) * 360 - 180);
  }
  function tile2lat(y, z) {
    var n = Math.PI - 2 * Math.PI * y / Math.pow(2, z);
    return (180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))));
  }
  function long2tile(lon, z) {
    return Math.floor((lon + 180) / 360 * Math.pow(2, z));
  }
  function lat2tile(lat, z) {
    return Math.floor((1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * Math.pow(2, z));
  }

  function getTileLL(x, y) {
    var key = x + '-' + y;
    if (!vv_checkTiles[key]) {
      var z = 14;
      vv_checkTiles[key] = {
        x: x, y: y,
        top: tile2lat(y, z), left: tile2long(x, z),
        bottom: tile2lat(y + 1, z), right: tile2long(x + 1, z)
      };
    }
    return vv_checkTiles[key];
  }

  // ---- Polyline-style decoder (same as VeloViewer) ----
  function decompressN(encoded, precision, items) {
    precision = Math.pow(10, -precision);
    var len = encoded.length, index = 0, oldVal = [], array = [];
    for (var i = 0; i < items; i++) oldVal.push(0);
    while (index < len) {
      for (var i = 0; i < items; i++) {
        var b, shift = 0, result = 0;
        do {
          b = encoded.charCodeAt(index++) - 63;
          result |= (b & 0x1f) << shift;
          shift += 5;
        } while (b >= 0x20);
        var dif = ((result & 1) ? ~(result >> 1) : (result >> 1));
        oldVal[i] += dif;
        array.push(oldVal[i] * precision);
      }
    }
    return array;
  }

  // ---- Hex color with embedded alpha to rgba ----
  function hexToRgba(hex) {
    var a = 1;
    if (hex.length === 9) {
      a = parseInt(hex.substr(1, 2), 16) / 255;
      hex = '#' + hex.substr(3);
    }
    var c = hex.substring(1).split('');
    if (c.length === 3) c = [c[0], c[0], c[1], c[1], c[2], c[2]];
    c = '0x' + c.join('');
    return 'rgba(' + [(c >> 16) & 255, (c >> 8) & 255, c & 255].join(',') + ',' + a + ')';
  }

  // ---- Simple MD5 (for source dedup, same as original) ----
  function MD5(d){var r=M(V(Y(X(d),8*d.length)));return r.toLowerCase()}
  function M(d){for(var _,m="0123456789ABCDEF",f="",r=0;r<d.length;r++)_=d.charCodeAt(r),f+=m.charAt(_>>>4&15)+m.charAt(15&_);return f}
  function X(d){for(var _=Array(d.length>>2),m=0;m<_.length;m++)_[m]=0;for(m=0;m<8*d.length;m+=8)_[m>>5]|=(255&d.charCodeAt(m/8))<<m%32;return _}
  function V(d){for(var _="",m=0;m<32*d.length;m+=8)_+=String.fromCharCode(d[m>>5]>>>m%32&255);return _}
  function Y(d,_){d[_>>5]|=128<<_%32;d[14+(_+64>>>9<<4)]=_;for(var m=1732584193,f=-271733879,r=-1732584194,i=271733878,n=0;n<d.length;n+=16){var h=m,t=f,g=r,e=i;f=md5ii(f=md5ii(f=md5ii(f=md5ii(f=md5hh(f=md5hh(f=md5hh(f=md5hh(f=md5gg(f=md5gg(f=md5gg(f=md5gg(f=md5ff(f=md5ff(f=md5ff(f=md5ff(f,r=md5ff(r,i=md5ff(i,m=md5ff(m,f,r,i,d[n+0],7,-680876936),f,r,d[n+1],12,-389564586),m,f,d[n+2],17,606105819),i,m,d[n+3],22,-1044525330),r=md5ff(r,i=md5ff(i,m=md5ff(m,f,r,i,d[n+4],7,-176418897),f,r,d[n+5],12,1200080426),m,f,d[n+6],17,-1473231341),i,m,d[n+7],22,-45705983),r=md5ff(r,i=md5ff(i,m=md5ff(m,f,r,i,d[n+8],7,1770035416),f,r,d[n+9],12,-1958414417),m,f,d[n+10],17,-42063),i,m,d[n+11],22,-1990404162),r=md5ff(r,i=md5ff(i,m=md5ff(m,f,r,i,d[n+12],7,1804603682),f,r,d[n+13],12,-40341101),m,f,d[n+14],17,-1502002290),i,m,d[n+15],22,1236535329),r=md5gg(r,i=md5gg(i,m=md5gg(m,f,r,i,d[n+1],5,-165796510),f,r,d[n+6],9,-1069501632),m,f,d[n+11],14,643717713),i,m,d[n+0],20,-373897302),r=md5gg(r,i=md5gg(i,m=md5gg(m,f,r,i,d[n+5],5,-701558691),f,r,d[n+10],9,38016083),m,f,d[n+15],14,-660478335),i,m,d[n+4],20,-405537848),r=md5gg(r,i=md5gg(i,m=md5gg(m,f,r,i,d[n+9],5,568446438),f,r,d[n+14],9,-1019803690),m,f,d[n+3],14,-187363961),i,m,d[n+8],20,1163531501),r=md5gg(r,i=md5gg(i,m=md5gg(m,f,r,i,d[n+13],5,-1444681467),f,r,d[n+2],9,-51403784),m,f,d[n+7],14,1735328473),i,m,d[n+12],20,-1926607734),r=md5hh(r,i=md5hh(i,m=md5hh(m,f,r,i,d[n+5],4,-378558),f,r,d[n+8],11,-2022574463),m,f,d[n+11],16,1839030562),i,m,d[n+14],23,-35309556),r=md5hh(r,i=md5hh(i,m=md5hh(m,f,r,i,d[n+1],4,-1530992060),f,r,d[n+4],11,1272893353),m,f,d[n+7],16,-155497632),i,m,d[n+10],23,-1094730640),r=md5hh(r,i=md5hh(i,m=md5hh(m,f,r,i,d[n+13],4,681279174),f,r,d[n+0],11,-358537222),m,f,d[n+3],16,-722521979),i,m,d[n+6],23,76029189),r=md5hh(r,i=md5hh(i,m=md5hh(m,f,r,i,d[n+9],4,-640364487),f,r,d[n+12],11,-421815835),m,f,d[n+15],16,530742520),i,m,d[n+2],23,-995338651),r=md5ii(r,i=md5ii(i,m=md5ii(m,f,r,i,d[n+0],6,-198630844),f,r,d[n+7],10,1126891415),m,f,d[n+14],15,-1416354905),i,m,d[n+5],21,-57434055),r=md5ii(r,i=md5ii(i,m=md5ii(m,f,r,i,d[n+12],6,1700485571),f,r,d[n+3],10,-1894986606),m,f,d[n+10],15,-1051523),i,m,d[n+1],21,-2054922799),r=md5ii(r,i=md5ii(i,m=md5ii(m,f,r,i,d[n+8],6,1873313359),f,r,d[n+15],10,-30611744),m,f,d[n+6],15,-1560198380),i,m,d[n+13],21,1309151649),r=md5ii(r,i=md5ii(i,m=md5ii(m,f,r,i,d[n+4],6,-145523070),f,r,d[n+11],10,-1120210379),m,f,d[n+2],15,718787259),i,m,d[n+9],21,-343485551),m=safeAdd(m,h),f=safeAdd(f,t),r=safeAdd(r,g),i=safeAdd(i,e)}return Array(m,f,r,i)}
  function md5cmn(d,_,m,f,r,i){return safeAdd(bitRol(safeAdd(safeAdd(_,d),safeAdd(f,i)),r),m)}
  function md5ff(d,_,m,f,r,i,n){return md5cmn(_&m|~_&f,d,_,r,i,n)}
  function md5gg(d,_,m,f,r,i,n){return md5cmn(_&f|m&~f,d,_,r,i,n)}
  function md5hh(d,_,m,f,r,i,n){return md5cmn(_^m^f,d,_,r,i,n)}
  function md5ii(d,_,m,f,r,i,n){return md5cmn(m^(_|~f),d,_,r,i,n)}
  function safeAdd(d,_){var m=(65535&d)+(65535&_);return(d>>16)+(_>>16)+(m>>16)<<16|65535&m}
  function bitRol(d,_){return d<<_|d>>>32-_}

  // ---- Number.between helper ----
  Number.prototype.between = Number.prototype.between || function (a, b) {
    var min = Math.min(a, b), max = Math.max(a, b);
    return this >= min && this <= max;
  };

  // ---- Helper: replace a layer's source without blinking ----
  function setLayerSource(layerId, source) {
    var oldLayers = vv_map.getStyle().layers;
    var idx = oldLayers.findIndex(function (l) { return l.id === layerId; });
    if (idx < 0) return;
    var def = JSON.parse(JSON.stringify(oldLayers[idx]));
    var before = oldLayers[idx + 1] ? oldLayers[idx + 1].id : undefined;
    def.source = source;
    vv_map.removeLayer(layerId);
    vv_map.addLayer(def, before);
  }

  // =========================================================================
  // 1. Wait for the MapLibre map instance
  // =========================================================================
  function waitForMap() {
    var mapEl = document.querySelector('.maplibregl-map');
    if (!mapEl) { setTimeout(waitForMap, 300); return; }

    var reactKey = Object.keys(mapEl).find(function (k) { return k.startsWith('__reactFiber'); });
    if (!reactKey) { setTimeout(waitForMap, 300); return; }

    try {
      var fiber = mapEl[reactKey];
      // Walk up the fiber tree to find mapContext
      for (var d = 0; d < 20; d++) {
        if (!fiber) break;
        var props = fiber.memoizedProps || {};
        if (props.mapContext && props.mapContext.mapInstance) {
          vv_map = props.mapContext.mapInstance;
          break;
        }
        fiber = fiber.return;
      }
    } catch (e) {}

    if (!vv_map || typeof vv_map.getZoom !== 'function') {
      setTimeout(waitForMap, 300);
      return;
    }

    console.info('[VV-RWGPS] Map instance found, zoom=' + vv_map.getZoom());
    try { init(); } catch (e) { console.error('[VV-RWGPS] init() error:', e); }
  }

  // =========================================================================
  // 2. Initialization: fetch config + tiles, set up UI
  // =========================================================================
  function init() {
    // --- Get VeloViewer athlete ID (prompt or localStorage) ---
    vv_athleteId = localStorage.getItem('vv_rwgps_athleteId');
    if (!vv_athleteId) {
      vv_athleteId = prompt(
        'VeloViewer RWGPS Plugin: Enter your VeloViewer (Strava) athlete ID.\n' +
        'You can find it on your VeloViewer summary page URL (e.g. veloviewer.com/athletes/12345).',
        ''
      );
      if (vv_athleteId) localStorage.setItem('vv_rwgps_athleteId', vv_athleteId);
    }
    if (!vv_athleteId) {
      console.warn('[VV-RWGPS] No athlete ID provided, aborting.');
      return;
    }

    // --- Use default explorer config (colors) ---
    // Skipping veloviewer.com/api/getExplorerConfig.php to avoid CORS issues
    // (that endpoint only allows origin https://www.strava.com).
    // The defaults below match VeloViewer's standard color scheme.
    vv_explorerConfig = {};
    applyConfigDefaults();
    console.info('[VV-RWGPS] Config defaults applied. Athlete ID:', vv_athleteId);

    // --- Fetch explorer tile data via iframe + postMessage ---
    var code = localStorage.getItem('vv_ext_' + vv_athleteId);
    if (!code) {
      code = prompt(
        'VeloViewer RWGPS Plugin: Paste your VeloViewer Explorer code.\n' +
        'Find it on your VeloViewer Summary page → "Exploration" section → "Copy code".',
        ''
      );
      if (code) localStorage.setItem('vv_ext_' + vv_athleteId, code);
    }
    if (!code) {
      console.warn('[VV-RWGPS] No explorer code provided.');
      addTogglePlaceholder('VeloViewer: explorer code required');
      return;
    }

    // Listen for tile data response relayed via content script
    window.addEventListener('message', function (e) {
      if (e.data && e.data.type === 'vv_tileResponse') {
        console.info('[VV-RWGPS] Tile response received from background worker');
        onTileResponse(e.data.response);
      }
    });
    console.info('[VV-RWGPS] Explorer code found, requesting tiles via background worker...');
    addTogglePlaceholder('Loading VeloViewer tiles…');
    setTimeout(function () { loadExplorerData(); }, 500);

    // --- Register grid-line regeneration on move ---
    vv_map.on('moveend', function () {
      if (vv_explorerChecked) generateTileLines();
    });
  }

  function applyConfigDefaults() {
    var c = vv_explorerConfig;
    c.explorerTileStroke        = c.explorerTileStroke        || '#7FFF0000';
    c.explorerTileFill          = c.explorerTileFill          || '#19FF0000';
    c.explorerMaxSquareStroke   = c.explorerMaxSquareStroke   || '#7F0000FF';
    c.explorerMaxClumpFill      = c.explorerMaxClumpFill      || '#260000FF';
    c.explorerNewTileFill       = c.explorerNewTileFill       || '#70eaff00';
    c.explorerTileStrokeSat     = c.explorerTileStrokeSat     || '#7FFFFFFF';
    c.explorerTileFillSat       = c.explorerTileFillSat       || '#19FFFFFF';
    c.explorerMaxSquareStrokeSat= c.explorerMaxSquareStrokeSat|| '#7FFFFFFF';
    c.explorerMaxClumpFillSat   = c.explorerMaxClumpFillSat   || '#4CFFFFFF';
    c.explorerNewTileFillSat    = c.explorerNewTileFillSat    || '#4CFFFFFF';
  }

  function fetchJSON(url, cb) {
    var xhr = new XMLHttpRequest();
    xhr.onreadystatechange = function () {
      if (xhr.readyState === 4 && xhr.status === 200) {
        try { cb(JSON.parse(xhr.responseText)); } catch (e) { cb({}); }
      }
    };
    xhr.open('GET', url, true);
    xhr.send();
  }

  function loadExplorerData() {
    // Send a message to the content script, which relays to the background
    // service worker. The service worker fetches the VeloViewer page directly
    // (no CORS) and extracts the tile data from the postMessage payload.
    var code = localStorage.getItem('vv_ext_' + vv_athleteId);
    console.info('[VV-RWGPS] Requesting tiles for athlete', vv_athleteId);
    window.postMessage({
      type: 'vv_fetchTiles',
      athleteId: vv_athleteId,
      code: code
    }, '*');
  }

  // =========================================================================
  // 3. Receive tile data from background service worker (via content script relay)
  // =========================================================================
  function onTileResponse(resp) {
    if (!resp || !resp.ok) {
      console.error('[VV-RWGPS] Tile fetch failed:', resp ? resp.error : 'no response');
      if (resp && resp.html) console.error('[VV-RWGPS] Response HTML:', resp.html);
      addTogglePlaceholder('VeloViewer: tile load failed');
      return;
    }

    var result = resp.data;
    console.info('[VV-RWGPS] Tile data received, keys:', Object.keys(result));

    if (result.error) {
      alert('VeloViewer: ' + (result.error === 'Not authenticated'
        ? 'Invalid or expired explorer code. Please update it on your VeloViewer Summary page.'
        : result.error));
      addTogglePlaceholder('VeloViewer: auth error');
      return;
    }

    // Decode compressed tile coordinates
    try {
    vv_explorerTiles = result;
    console.info('[VV-RWGPS] Decoding tile data, t length:', (result.t || '').length);
    var a = decompressN(vv_explorerTiles.t, 0, 2);
    vv_explorerTiles.decoded = [];
    for (var i = 0; i < a.length; i += 2) {
      vv_explorerTiles.decoded.push({ x: a[i], y: a[i + 1] });
    }

    // Build lookup
    vv_allTiles = {};
    vv_explorerTiles.decoded.forEach(function (d) {
      vv_allTiles[d.x + '-' + d.y] = d;
    });

    // Compute max square (DP)
    var tl = Object.values(vv_allTiles);
    tl.sort(function (a, b) { return a.x === b.x ? b.y - a.y : b.x - a.x; });
    for (var i = 0; i < tl.length; i++) {
      var t = tl[i];
      var below  = vv_allTiles[(t.x)     + '-' + (t.y + 1)];
      var right  = vv_allTiles[(t.x + 1) + '-' + (t.y)];
      var diag   = vv_allTiles[(t.x + 1) + '-' + (t.y + 1)];
      t.size = 1 + Math.min(
        below ? below.size : 0,
        right ? right.size : 0,
        diag  ? diag.size  : 0
      );
    }
    tl.sort(function (a, b) { return b.size - a.size; });
    var maxSize = tl.length > 0 ? tl[0].size : 0;
    vv_explorerTiles.em = tl.filter(function (d) { return d.size === maxSize; });

    // Compute clumps (flood fill)
    for (var k in vv_allTiles) {
      var t = vv_allTiles[k];
      delete t.clump;
      t.clumped = (
        !!vv_allTiles[(t.x - 1) + '-' + t.y] &&
        !!vv_allTiles[(t.x + 1) + '-' + t.y] &&
        !!vv_allTiles[t.x + '-' + (t.y - 1)] &&
        !!vv_allTiles[t.x + '-' + (t.y + 1)]
      );
    }
    vv_clumps = [];
    Object.values(vv_allTiles).filter(function (d) { return d.clumped; }).forEach(function (d) {
      if (typeof d.clump !== 'undefined') return;
      var group = {};
      vv_clumps.push(group);
      d.clump = vv_clumps.length;
      group[d.x + '-' + d.y] = 1;
      floodFill([d.x + '-' + d.y], group);
    });
    vv_clumps.sort(function (a, b) { return Object.keys(b).length - Object.keys(a).length; });
    vv_maxClump = vv_clumps.length > 0 ? vv_clumps[0] : {};

    console.info('[VV-RWGPS] Tile processing done:', Object.keys(vv_allTiles).length, 'tiles,', 'maxSquare:', vv_explorerTiles.em.length > 0 ? vv_explorerTiles.em[0].size : 0, ', clumps:', vv_clumps.length);
    if (vv_explorerConfig) {
      console.info('[VV-RWGPS] Calling showToggleAndDraw, explorerChecked:', vv_explorerChecked);
      showToggleAndDraw();
    } else {
      console.warn('[VV-RWGPS] No explorerConfig, skipping draw');
    }
    } catch (tileErr) {
      console.error('[VV-RWGPS] CRASH during tile processing:', tileErr);
    }
  }

  function floodFill(queue, group) {
    while (queue.length > 0) {
      var next = [];
      for (var i = 0; i < queue.length; i++) {
        var t = vv_allTiles[queue[i]];
        if (!t) continue;
        var neighbors = [
          (t.x - 1) + '-' + t.y,
          (t.x + 1) + '-' + t.y,
          t.x + '-' + (t.y - 1),
          t.x + '-' + (t.y + 1)
        ];
        for (var j = 0; j < neighbors.length; j++) {
          var n = vv_allTiles[neighbors[j]];
          if (n && n.clumped && typeof n.clump === 'undefined') {
            n.clump = vv_clumps.length;
            group[neighbors[j]] = 1;
            next.push(neighbors[j]);
          }
        }
      }
      queue = next;
    }
  }

  // =========================================================================
  // 4. UI — inject a toggle into the RWGPS Layers panel
  // =========================================================================
  var toggleInjected = false;

  function addTogglePlaceholder(text) {
    removeOldToggle();
    injectToggleItem(text, false, true);
  }

  function removeOldToggle() {
    var old = document.getElementById('vv-rwgps-layer-item');
    if (old) old.remove();
    var floating = document.getElementById('vv-rwgps-floating');
    if (floating) floating.remove();
    toggleInjected = false;
  }

  function showToggleAndDraw() {
    console.info('[VV-RWGPS] showToggleAndDraw called');
    removeOldToggle();
    injectToggleItem('VeloViewer Explorer', true, false);
    toggleInjected = true;
    if (vv_explorerChecked) {
      console.info('[VV-RWGPS] Starting draw loop (toggle was ON)');
      startDrawLoop();
    } else {
      console.info('[VV-RWGPS] Toggle is OFF — click the VeloViewer toggle to show tiles');
    }
  }

  // Injects a list-item into the Layers dropdown that mimics the native RWGPS style.
  // We watch for the Layers list to appear (it may be closed) using a MutationObserver.
  function injectToggleItem(label, interactive, isPlaceholder) {
    // We need to inject into the <ul> inside the Layers dropdown.
    // Because the dropdown may not be open, we use an interval + observer approach.
    var injected = false;

    function tryInject() {
      if (injected) return true;

      // Find the Layers button
      var layersBtn = findLayersButton();
      if (!layersBtn) return false;

      // The <ul> list is a sibling or child near the button
      var panel = layersBtn.closest('div') || layersBtn.parentElement;
      if (!panel) return false;
      var list = panel.querySelector('ul');

      // If the list isn't visible yet, we inject a persistent container next to
      // the map controls instead (always visible).
      if (!list) {
        injectFloatingToggle(label, interactive, isPlaceholder);
        injected = true;
        return true;
      }

      // Create a list item matching RWGPS style
      var li = document.createElement('li');
      li.id = 'vv-rwgps-layer-item';
      li.style.cssText = 'padding: 8px 12px;';

      if (isPlaceholder) {
        li.innerHTML = '<span style="font-size:13px;color:#888;">' + label + '</span>';
      } else {
        li.innerHTML =
          '<div style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;" id="vv-rwgps-toggle-row">' +
            '<div style="display:flex;align-items:center;gap:8px;">' +
              '<svg fill="#ff032e" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 95 95" width="20" height="20">' +
                '<g transform="matrix(1.25,0,0,-1.25,0,106.3)">' +
                  '<g transform="translate(6.8,78.1)"><path d="M0,0 27.3,-53.9 54.6,0 38.4,0 27.3,-21.7 16.3,0Z" style="fill:#393532"/></g>' +
                  '<g transform="translate(23,78.1)"><path d="M0,0 27.3,-53.9 54.6,0 38.3,0 27.3,-21.7 16.3,0Z" style="fill:#ff032e"/></g>' +
                '</g>' +
              '</svg>' +
              '<span style="font-size:13px;font-weight:500;">' + label + '</span>' +
            '</div>' +
            '<div id="vv-rwgps-switch" role="switch" aria-checked="' + (vv_explorerChecked ? 'true' : 'false') + '" ' +
              'style="width:36px;height:20px;border-radius:10px;background:' + (vv_explorerChecked ? '#ff032e' : '#ccc') + ';position:relative;cursor:pointer;transition:background 0.2s;">' +
              '<div style="width:16px;height:16px;border-radius:50%;background:#fff;position:absolute;top:2px;' +
                (vv_explorerChecked ? 'left:18px' : 'left:2px') + ';transition:left 0.2s;box-shadow:0 1px 3px rgba(0,0,0,0.3);"></div>' +
            '</div>' +
          '</div>';
      }

      list.appendChild(li);

      if (interactive) {
        var row = document.getElementById('vv-rwgps-toggle-row');
        if (row) row.addEventListener('click', toggleExplorer);
      }

      injected = true;
      return true;
    }

    // Try immediately, then poll (the Layers panel may open/close)
    if (!tryInject()) {
      var attempts = 0;
      var iv = setInterval(function () {
        if (tryInject() || ++attempts > 200) clearInterval(iv);
      }, 500);
    }
  }

  // Floating toggle shown next to map controls (always visible regardless of
  // whether Layers panel is open)
  function injectFloatingToggle(label, interactive, isPlaceholder) {
    if (document.getElementById('vv-rwgps-floating')) return;
    var container = document.createElement('div');
    container.id = 'vv-rwgps-floating';
    container.style.cssText =
      'position:absolute;top:50px;right:10px;z-index:100;background:rgba(255,255,255,0.95);' +
      'border-radius:8px;padding:6px 12px;box-shadow:0 2px 6px rgba(0,0,0,0.15);' +
      'display:flex;align-items:center;gap:8px;font-family:system-ui,sans-serif;font-size:13px;cursor:pointer;';

    if (isPlaceholder) {
      container.innerHTML = '<span style="color:#888;">' + label + '</span>';
    } else {
      container.innerHTML =
        '<svg fill="#ff032e" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 95 95" width="18" height="18">' +
          '<g transform="matrix(1.25,0,0,-1.25,0,106.3)">' +
            '<g transform="translate(6.8,78.1)"><path d="M0,0 27.3,-53.9 54.6,0 38.4,0 27.3,-21.7 16.3,0Z" style="fill:#393532"/></g>' +
            '<g transform="translate(23,78.1)"><path d="M0,0 27.3,-53.9 54.6,0 38.3,0 27.3,-21.7 16.3,0Z" style="fill:#ff032e"/></g>' +
          '</g>' +
        '</svg>' +
        '<span>' + label + '</span>' +
        '<div id="vv-rwgps-switch" role="switch" aria-checked="' + (vv_explorerChecked ? 'true' : 'false') + '" ' +
          'style="width:36px;height:20px;border-radius:10px;background:' + (vv_explorerChecked ? '#ff032e' : '#ccc') + ';position:relative;transition:background 0.2s;">' +
          '<div style="width:16px;height:16px;border-radius:50%;background:#fff;position:absolute;top:2px;' +
            (vv_explorerChecked ? 'left:18px' : 'left:2px') + ';transition:left 0.2s;box-shadow:0 1px 3px rgba(0,0,0,0.3);"></div>' +
        '</div>';
    }

    // Place it above the map — the .maplibregl-map container has overflow:hidden
    // so we go up to its parent which holds the map + controls.
    var mapContainer = document.querySelector('.maplibregl-map');
    var target = (mapContainer && mapContainer.parentElement) ? mapContainer.parentElement : document.body;
    target.style.position = 'relative';
    target.appendChild(container);
    console.info('[VV-RWGPS] Floating toggle injected into', target.tagName + '.' + target.className);

    if (interactive) {
      container.addEventListener('click', toggleExplorer);
    }
  }

  function findLayersButton() {
    // The Layers button contains text "Layers"
    var buttons = document.querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) {
      if (buttons[i].textContent.trim() === 'Layers') return buttons[i];
    }
    return null;
  }

  function toggleExplorer(e) {
    e.preventDefault();
    e.stopPropagation();
    vv_explorerChecked = !vv_explorerChecked;
    try { localStorage.setItem('vv_rwgps_explorerChecked', vv_explorerChecked ? '1' : '0'); } catch (e) {}
    updateSwitchUI();
    if (vv_explorerChecked) {
      startDrawLoop();
    } else {
      hideAllLayers();
    }
  }

  function updateSwitchUI() {
    var sw = document.getElementById('vv-rwgps-switch');
    if (!sw) return;
    sw.setAttribute('aria-checked', vv_explorerChecked ? 'true' : 'false');
    sw.style.background = vv_explorerChecked ? '#ff032e' : '#ccc';
    var knob = sw.firstElementChild;
    if (knob) knob.style.left = vv_explorerChecked ? '18px' : '2px';
  }

  // =========================================================================
  // 5. Drawing layers on the MapLibre map
  // =========================================================================
  var VV_LAYERS = [
    'vvExplorerTickedTiles',
    'vvExplorerClumpTiles',
    'vvExplorerMaxClumpTiles',
    'vvExplorerMaxSquareTiles',
    'vvExplorerTileLines',
    'vvExplorerNewTiles'
  ];

  function hideAllLayers() {
    VV_LAYERS.forEach(function (name) {
      if (vv_map.getLayer(name + 'Layer')) {
        vv_map.setLayoutProperty(name + 'Layer', 'visibility', 'none');
      }
    });
  }

  function showAllLayers() {
    VV_LAYERS.forEach(function (name) {
      if (vv_map.getLayer(name + 'Layer')) {
        vv_map.setLayoutProperty(name + 'Layer', 'visibility', 'visible');
      }
    });
  }

  function startDrawLoop() {
    if (vv_drawInterval) return; // already running
    drawTilesOnce(); // immediate first draw
    vv_drawInterval = setInterval(function () {
      if (vv_explorerChecked) {
        drawTilesOnce();
      }
    }, 500);
  }

  function drawTilesOnce() {
    if (!vv_explorerChecked || !vv_allTiles || !vv_explorerConfig) return;

    // Grid lines
    if (vv_explorerTileLineData.length === 0) generateTileLines();

    // Detect route source and compute new tiles
    var routeCoords = getRouteCoordinates();
    computeNewTiles(routeCoords);

    // Draw all layers
    var c = vv_explorerConfig;
    drawPolygons('vvExplorerTickedTiles',
      Object.values(vv_allTiles).filter(function (d) { return !d.clumped; }),
      1, 'fill', c.explorerTileFill, c.explorerTileFillSat);

    drawPolygons('vvExplorerClumpTiles',
      Object.values(vv_allTiles).filter(function (d) { return d.clumped && vv_maxClump[d.x + '-' + d.y]; }),
      1, 'fill', c.explorerMaxClumpFill, c.explorerMaxClumpFillSat);

    drawPolygons('vvExplorerMaxClumpTiles',
      Object.values(vv_allTiles).filter(function (d) { return d.clumped && !vv_maxClump[d.x + '-' + d.y]; }),
      1, 'fill', c.explorerMaxClumpFill, c.explorerMaxClumpFillSat);

    drawPolygons('vvExplorerTileLines',
      vv_explorerTileLineData,
      0, 'line', c.explorerTileStroke, c.explorerTileStrokeSat);

    if (vv_explorerTiles.em && vv_explorerTiles.em.length > 0) {
      drawPolygons('vvExplorerMaxSquareTiles',
        vv_explorerTiles.em,
        vv_explorerTiles.em[0].size, 'line',
        c.explorerMaxSquareStroke, c.explorerMaxSquareStrokeSat);
    }

    drawPolygons('vvExplorerNewTiles',
      Object.values(vv_newTiles),
      1, 'fill', c.explorerNewTileFill, c.explorerNewTileFillSat);
  }

  // ---- Generate grid lines for the current viewport ----
  function generateTileLines() {
    vv_explorerTileLineData = [];
    if (vv_map.getZoom() < 10) return;
    var bounds = vv_map.getBounds();
    var nw = bounds.getNorthWest();
    var se = bounds.getSouthEast();
    var nwx = long2tile(nw.lng, 14), nwy = lat2tile(nw.lat, 14);
    var sex = long2tile(se.lng, 14), sey = lat2tile(se.lat, 14);

    for (var x = nwx - 2; x < sex + 2; x++) {
      vv_explorerTileLineData.push([{ x: x, y: nwy - 2 }, { x: x, y: sey + 2 }]);
    }
    for (var y = nwy - 2; y < sey + 2; y++) {
      vv_explorerTileLineData.push([{ x: nwx - 2, y: y }, { x: sex + 2, y: y }]);
    }
  }

  // ---- Find the route GeoJSON source and extract coordinates ----
  function getRouteCoordinates() {
    var style = vv_map.getStyle();
    // Look for layers with UUID source and _paved suffix (RWGPS route pattern)
    var routeLayers = style.layers.filter(function (l) {
      return l.source && /^[0-9a-f]{8}-/.test(l.source) && /_paved$/.test(l.id);
    });

    var allCoords = [];
    var seenSources = {};
    routeLayers.forEach(function (l) {
      if (seenSources[l.source]) return;
      seenSources[l.source] = true;
      var src = vv_map.getSource(l.source);
      if (!src || !src._data || !src._data.features) return;
      src._data.features.forEach(function (f) {
        if (f.geometry && f.geometry.coordinates) {
          allCoords.push(f.geometry.coordinates); // array of [lng, lat]
        }
      });
    });
    return allCoords;
  }

  // ---- Compute which tiles a route passes through that aren't yet visited ----
  function computeNewTiles(coordArrays) {
    vv_newTiles = {};
    for (var h = 0; h < coordArrays.length; h++) {
      var coords = coordArrays[h];
      var prevTile = { x: -1, y: -1 };
      for (var i = 0; i < coords.length; i++) {
        var lng = coords[i][0], lat = coords[i][1];
        var tx = long2tile(lng, 14), ty = lat2tile(lat, 14);
        var key = tx + '-' + ty;
        if (!vv_allTiles[key]) {
          vv_newTiles[key] = { x: tx, y: ty };
        }
        // Handle diagonal tile crossings
        if (i > 0 && tx !== prevTile.x && ty !== prevTile.y) {
          fillDiagonalTiles(prevTile, { x: tx, y: ty, lng: lng, lat: lat },
            { lng: coords[i - 1][0], lat: coords[i - 1][1] });
        }
        prevTile = { x: tx, y: ty, lng: lng, lat: lat };
      }
    }
  }

  function fillDiagonalTiles(prev, curr, prevLL) {
    var m = (curr.lat - prevLL.lat) / (curr.lng - prevLL.lng);
    var lngFromLat = function (y) { return (y - prevLL.lat) / m + prevLL.lng; };
    var latFromLng = function (x) { return m * (x - prevLL.lng) + prevLL.lat; };

    for (var jy = Math.min(curr.y, prev.y); jy <= Math.max(curr.y, prev.y); jy++) {
      for (var jx = Math.min(curr.x, prev.x); jx <= Math.max(curr.x, prev.x); jx++) {
        if ((jx === curr.x && jy === curr.y) || (jx === prev.x && jy === prev.y)) {
          var key = jx + '-' + jy;
          if (!vv_allTiles[key]) vv_newTiles[key] = { x: jx, y: jy };
        } else {
          var t = getTileLL(jx, jy);
          var lngTop    = lngFromLat(t.top),    lngBot    = lngFromLat(t.bottom);
          var latLeft   = latFromLng(t.left),    latRight  = latFromLng(t.right);
          var lngTopB   = lngTop.between(t.left, t.right);
          var lngBotB   = lngBot.between(t.left, t.right);
          var latLeftB  = latLeft.between(t.top, t.bottom);
          var latRightB = latRight.between(t.top, t.bottom);
          if (lngTopB + lngBotB + latLeftB + latRightB > 1) {
            var key = jx + '-' + jy;
            if (!vv_allTiles[key]) vv_newTiles[key] = { x: jx, y: jy };
          }
        }
      }
    }
  }

  // ---- Draw GeoJSON polygons/lines onto the map ----
  function drawPolygons(name, data, size, type, normConfig, satConfig) {
    if (!vv_explorerChecked) return;

    var md5 = MD5(JSON.stringify(data));
    var sourceName = name + 'Source_' + md5;

    if (!vv_map.getSource(sourceName)) {
      var features = data.map(function (d) {
        if (name === 'vvExplorerTileLines') {
          // Line: two-point polygon edge
          return {
            type: 'Feature',
            properties: { id: 'vv' },
            geometry: {
              type: 'Polygon',
              coordinates: [d.map(function (e) {
                return [tile2long(e.x, 14), tile2lat(e.y, 14)];
              })]
            }
          };
        } else {
          return {
            type: 'Feature',
            properties: { id: 'vv' },
            geometry: {
              type: 'Polygon',
              coordinates: [[
                [tile2long(d.x, 14),        tile2lat(d.y, 14)],
                [tile2long(d.x + size, 14), tile2lat(d.y, 14)],
                [tile2long(d.x + size, 14), tile2lat(d.y + size, 14)],
                [tile2long(d.x, 14),        tile2lat(d.y + size, 14)],
                [tile2long(d.x, 14),        tile2lat(d.y, 14)]
              ]]
            }
          };
        }
      });

      vv_map.addSource(sourceName, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: features }
      });
    }

    // Parse color configs: first 2 hex chars = opacity, rest = color
    var normFill = normConfig.replace(/#../, '#');
    var normOpacity = parseInt(normConfig.slice(1, 3), 16) / 256;
    var satFill = satConfig.replace(/#../, '#');
    var satOpacity = parseInt(satConfig.slice(1, 3), 16) / 256;

    var layerId = name + 'Layer';
    var layer = vv_map.getLayer(layerId);

    if (layer) {
      // Update source if data changed
      if (vv_map.getLayer(layerId).source !== sourceName) {
        setLayerSource(layerId, sourceName);
      }
    } else {
      var paint = {};
      if (type === 'fill') {
        paint = {
          'fill-color': normFill,
          'fill-opacity': normOpacity / (name === 'vvExplorerMaxClumpTiles' ? 2 : 1)
        };
      } else {
        paint = {
          'line-color': normFill,
          'line-opacity': normOpacity,
          'line-width': name === 'vvExplorerTileLines' ? 0.5 : 1.5
        };
      }

      // Insert before the first label layer so tiles appear under labels
      var beforeLayer = findFirstLabelLayer();
      vv_map.addLayer({
        id: layerId,
        type: type,
        source: sourceName,
        paint: paint,
        filter: ['==', '$type', 'Polygon']
      }, beforeLayer);
    }

    // Adapt colors for satellite/dark basemap
    var isSat = detectSatelliteBasemap();
    vv_map.setPaintProperty(layerId, type + '-color', isSat ? satFill : normFill);
    vv_map.setPaintProperty(layerId, type + '-opacity', isSat ? satOpacity : normOpacity);
  }

  function findFirstLabelLayer() {
    var layers = vv_map.getStyle().layers;
    for (var i = 0; i < layers.length; i++) {
      if (layers[i].id.startsWith('label_')) return layers[i].id;
    }
    return undefined; // add on top
  }

  function detectSatelliteBasemap() {
    // Check if there's a satellite/aerial layer or dark background
    if (vv_map.getLayer('satellite')) return true;
    var bg = vv_map.getLayer('background');
    if (bg) {
      try {
        var bgColor = bg.paint.get('background-color');
        if (bgColor && bgColor.b < 0.5) return true;
      } catch (e) {}
    }
    return false;
  }

  // =========================================================================
  // 6. Start
  // =========================================================================
  setTimeout(waitForMap, 500);

})();
