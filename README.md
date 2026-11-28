# VeloViewer Explorer Tiles for RideWithGPS

A Chrome extension that overlays your [VeloViewer](https://veloviewer.com) explorer tiles on the [RideWithGPS](https://ridewithgps.com) route planner — the same visualization the official VeloViewer extension provides for Strava's route builder, ported to work with RideWithGPS.

This is an independent experimental project, *it is not created by or affiliated with RideWithGPS, VeloViewer or Strava*. Please do not contact any of these organisations about this project.

## Features

- **Visited-tile overlay** — zoom-14 slippy-map tiles you have ridden are shaded on the map.
- **Max square** — your largest explored square is outlined in blue.
- **Max clump / other clumps** — contiguous tile clusters are highlighted.
- **Grid lines** — tile boundaries are drawn at zoom ≥ 10.
- **New-tile detection** — tiles your planned route passes through that you haven't visited yet are highlighted in yellow.
- **Satellite-aware colors** — colors automatically adapt when a satellite/aerial basemap is active.
- **VeloViewer Explorer toggle** — use the switch immediately to the left of **Layers** in the map toolbar to show or hide the overlay.

## How It Works

### Architecture

The extension uses a **three-layer message relay** to work around two restrictions imposed by the VeloViewer API:

```
Page script (vv_rwgps.js)
    ↕  window.postMessage
Content script (inject.js)
    ↕  chrome.runtime.sendMessage
Background service worker (background.js)
    →  fetch() to veloviewer.com (no CORS)
```

1. **`vv_rwgps.js`** runs in the page context. It finds the MapLibre GL map instance by walking the React fiber tree from the `.maplibregl-map` DOM element, then requests tile data through the relay.
2. **`inject.js`** is a thin content script that bridges `window.postMessage` (page ↔ content script) and `chrome.runtime.sendMessage` (content script ↔ service worker).
3. **`background.js`** fetches `veloviewer.com/api/getExplorerTiles.php` directly (service workers are exempt from CORS). The API returns an HTML page containing `window.top.postMessage({...}, "https://www.strava.com")` — the service worker extracts the JSON payload from that script tag and returns it.

### Why the relay is needed

| Problem | Cause | Solution |
|---------|-------|----------|
| CORS on tile API | `Access-Control-Allow-Origin: https://www.strava.com` | Fetch from service worker (no CORS) |
| `postMessage` target origin | Response calls `postMessage(..., "https://www.strava.com")` — blocked when parent is ridewithgps.com | Don't use an iframe; fetch HTML and parse JSON server-side |
| CORS on config API | Same `strava.com`-only CORS header | Skipped entirely; hardcoded default color scheme |

### Map integration

RideWithGPS uses **MapLibre GL JS** (API-compatible with Mapbox GL). The map instance is accessed via:

```
document.querySelector('.maplibregl-map')
  → __reactFiber$... (React internal key)
  → fiber.return.return.return.memoizedProps.mapContext.mapInstance
```

Route geometry is stored in GeoJSON sources with UUID names. Route layers follow the pattern `{uuid}_1_paved`, `{uuid}_1_casing`, etc.

### Tile processing

Tile coordinates arrive as a polyline-encoded string (field `t`). After decoding:

1. **Lookup table** — `{ "x-y": tile }` for O(1) membership checks.
2. **Max square** — dynamic programming: each tile's `size` = 1 + min(right, below, diagonal).
3. **Clumps** — flood fill on interior tiles (tiles with all 4 neighbors present).
4. **New tiles** — the route's coordinates are converted to zoom-14 tile indices; any tile not in the lookup is marked new.

## Installation

1. Clone or download this repository.
2. Open `chrome://extensions` in Chrome/Chromium.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `veloviewer-rwgps-extension/` folder. If it is already installed, click **Reload** on the extension card.
5. Navigate to [ridewithgps.com/routes/new](https://ridewithgps.com/routes/new) or open an existing route for editing.

## First-time setup

On first load you will be prompted for:

1. **VeloViewer Athlete ID** — your numeric Strava athlete ID (visible in your VeloViewer URL).
2. **Explorer code** — found on your VeloViewer Summary page → "Exploration" section → "Copy code".

Both values are stored in `localStorage` and persist across sessions.

## Files

| File | Lines | Purpose |
|------|-------|---------|
| `manifest.json` | — | Chrome Manifest V3 extension definition |
| `background.js` | 48 | Service worker — fetches VeloViewer API, parses tile JSON from HTML response |
| `inject.js` | 26 | Content script — injects page script and relays messages between page ↔ service worker |
| `vv_rwgps.js` | 843 | Page script — map detection, tile decoding, UI toggle, MapLibre GL layer drawing |
| `icon*.png` | — | Extension icons (16×16, 48×48, 128×128) |

## Configuration

Default explorer colors (matching VeloViewer's standard scheme):

| Layer | Normal | Satellite |
|-------|--------|-----------|
| Visited tile fill | `rgba(255,0,0,0.10)` | `rgba(255,255,255,0.10)` |
| Visited tile stroke | `rgba(255,0,0,0.50)` | `rgba(255,255,255,0.50)` |
| Max square outline | `rgba(0,0,255,0.50)` | `rgba(255,255,255,0.50)` |
| Max clump fill | `rgba(0,0,255,0.15)` | `rgba(255,255,255,0.30)` |
| New tile fill | `rgba(234,255,0,0.44)` | `rgba(255,255,255,0.30)` |

Colors are hardcoded defaults because the VeloViewer config API (`getExplorerConfig.php`) has a CORS policy restricted to `strava.com`.

## Permissions

- **`https://veloviewer.com/*`** — needed for the service worker to fetch tile data.
- **`https://ridewithgps.com/*`** — content script injection target.

No other permissions are required. The extension does not read browsing history, cookies, or any data outside these two domains.

## Origin & credits

This extension is a clean-room port of the tile-overlay functionality from the [VeloViewer Strava Plugin](https://chromewebstore.google.com/detail/veloviewer/dhankgkmjogemfcoibgoaonciaogenbi) (v1.47) by VeloViewer. The tile math, polyline decoder, max-square DP, and flood-fill clump algorithms are reimplemented from the original `vv.js`. The map integration, message relay, and UI are written from scratch for RideWithGPS + MapLibre GL.
