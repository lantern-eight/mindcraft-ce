// SPDX-License-Identifier: CC0-1.0
// A page to look round one route in: a single HTML file with everything inside it (the land as a picture and
// as heights, the trips, three.js for the 3D view), so it opens from disk in any browser and can be passed
// on as it is. What the page does is in viewer_client.js, which goes in as it is; this file gathers the data.
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { landCanvas } from './draw.js';
import { NO_DATA } from './land.js';
import { SERIES, MAX_SERIES, STATUS, SURFACE, PANEL, GRID, TEXT, TEXT_DIM } from './theme.js';
import { tripName } from './trips.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

/** Most points the 3D land is made of: more is slow to turn in a browser. */
const MOST_POINTS = 160000;
/** Most bytes of photos put in a page; past it, photos are named but not shown. */
const MOST_PHOTO_BYTES = 8 * 1024 * 1024;

/** The heights the 3D land is made of: the water's top where there is water, else the ground, every `step` blocks. */
function heightsFor3d(land) {
    const step = Math.max(1, Math.ceil(Math.sqrt(land.width * land.height / MOST_POINTS)));
    const width = Math.ceil(land.width / step), height = Math.ceil(land.height / step);
    const out = new Int16Array(width * height);
    let lowest = Infinity;
    for (let z = 0; z < height; z++) for (let x = 0; x < width; x++) {
        const v = land.noLeaves[Math.min(land.height - 1, z * step) * land.width + Math.min(land.width - 1, x * step)];
        out[z * width + x] = v;
        if (v !== NO_DATA) lowest = Math.min(lowest, v);
    }
    // Land never made sits at the lowest height there is, so it reads as a flat floor, not a cliff.
    for (let i = 0; i < out.length; i++) if (out[i] === NO_DATA) out[i] = Number.isFinite(lowest) ? lowest : 0;
    return { step, width, height, data: Buffer.from(out.buffer).toString('base64') };
}

/** An event's record, trimmed to what a reader looks at, for the page's details box. */
function detailOf(event) {
    const { way, ...rest } = event.detail ?? {};
    const json = JSON.stringify(rest);
    return json.length > 4000 ? `${json.slice(0, 4000)}…` : rest;
}

/**
 * The page for one route.
 * @returns {Promise<string>} the HTML
 */
export async function viewerPage({ land, box, route, groups, title, note = '' }) {
    let photoBytes = 0;
    const photoOf = file => {
        if (!file || !existsSync(file)) return null;
        const bytes = readFileSync(file);
        if (photoBytes + bytes.length > MOST_PHOTO_BYTES) return null;
        photoBytes += bytes.length;
        return `data:image/jpeg;base64,${bytes.toString('base64')}`;
    };
    const sets = groups.map((group, i) => ({ key: group.key, colour: SERIES[i % MAX_SERIES], count: group.trips.length }));
    const trips = groups.flatMap((group, i) => group.trips.map(trip => ({
        id: trip.id, name: tripName(trip), set: i, leg: trip.leg, arrived: Boolean(trip.arrived), seconds: trip.seconds ?? trip.path.at(-1).t,
        left: trip.left ?? null, walked: trip.walked ?? null, climb: trip.climb ?? null, deaths: trip.deaths ?? 0, dug: trip.dug ?? null,
        path: trip.path.map(p => [p.t, Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10, Math.round(p.z * 10) / 10, p.doing || '']),
        events: trip.events.map(event => ({ kind: event.kind, t: event.t, x: event.x, y: event.y ?? null, z: event.z, detail: detailOf(event),
            photo: event.kind === 'photo' ? photoOf(event.detail.file) : null,
            box: event.kind === 'dither' ? event.detail.box ?? null : null, from: event.kind === 'fall' ? event.detail.from ?? null : null })),
    })));
    const data = {
        title, note, route: { name: route.name, from: route.from, to: route.to },
        box, land: { width: land.width, height: land.height, image: landCanvas(land).toDataURL('image/png'), heights: heightsFor3d(land) },
        sets, trips, colours: { STATUS, SURFACE, PANEL, GRID, TEXT, TEXT_DIM },
    };
    // `<` written as an escape, so nothing in the data can end the script it sits in.
    const json = JSON.stringify(data).replace(/</g, '\\u003c');
    const three = readFileSync(require.resolve('three/build/three.min.js'), 'utf8');
    const orbit = readFileSync(require.resolve('three/examples/js/controls/OrbitControls.js'), 'utf8');
    const client = readFileSync(path.join(here, 'viewer_client.js'), 'utf8');
    const escape = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<style>
:root { color-scheme: dark; --surface: ${SURFACE}; --panel: ${PANEL}; --grid: ${GRID}; --text: ${TEXT}; --dim: ${TEXT_DIM}; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--surface); color: var(--text); font: 13px system-ui, sans-serif; }
header { padding: 12px 16px 4px; }
h1 { font-size: 18px; margin: 0 0 2px; font-weight: 600; }
.note { color: var(--dim); }
.controls { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; padding: 8px 16px; border-bottom: 1px solid var(--grid); }
.controls label { display: inline-flex; gap: 6px; align-items: center; cursor: pointer; }
button, select { background: var(--panel); color: var(--text); border: 1px solid var(--grid); border-radius: 6px; padding: 4px 10px; font: inherit; cursor: pointer; }
button[aria-pressed="true"] { border-color: var(--text); }
input[type=range] { accent-color: #84b9f3; }
.swatch { display: inline-block; width: 18px; height: 4px; border-radius: 2px; }
main { display: flex; height: calc(100vh - 118px); min-height: 480px; }
#stage { position: relative; flex: 1; overflow: hidden; }
#map, #three { position: absolute; inset: 0; width: 100%; height: 100%; }
#three { display: none; }
#tip { position: absolute; pointer-events: none; background: rgba(25,25,25,0.94); border: 1px solid var(--grid); border-radius: 6px; padding: 6px 8px; max-width: 360px; display: none; white-space: pre-wrap; }
#where { position: absolute; left: 8px; bottom: 8px; color: var(--dim); background: rgba(25,25,25,0.8); padding: 2px 6px; border-radius: 4px; }
aside { width: 360px; border-left: 1px solid var(--grid); overflow: auto; padding: 8px 12px; }
aside h2 { font-size: 13px; margin: 12px 0 6px; color: var(--dim); font-weight: 600; text-transform: uppercase; letter-spacing: .04em; }
.trip { display: flex; gap: 6px; align-items: center; padding: 2px 0; }
.trip span.result { margin-left: auto; color: var(--dim); }
.trip.missed span.result { color: ${STATUS.serious}; }
#details pre { white-space: pre-wrap; word-break: break-word; color: var(--dim); font-size: 12px; }
#details img { width: 100%; border-radius: 4px; }
table { border-collapse: collapse; margin: 16px; }
th, td { padding: 4px 10px; border-bottom: 1px solid var(--grid); text-align: right; }
th:first-child, td:first-child { text-align: left; }
details.table { padding: 0 16px 16px; }
.controls .three-only { display: none; }
body.three .controls .three-only { display: inline-flex; }
</style></head>
<body>
<header><h1>${escape(title)}</h1><div class="note">${escape(note)}</div></header>
<div class="controls">
  <span><button id="view-map" aria-pressed="true">Map</button> <button id="view-3d" aria-pressed="false">3D</button></span>
  <span id="sets"></span>
  <label>Legs <select id="legs"><option value="both">there and back</option><option value="there">there</option><option value="back">back</option></select></label>
  <label><input type="checkbox" id="show-events" checked> events</label>
  <span><button id="play">Play</button>
    <input type="range" id="time" min="0" max="1" step="1" value="0" aria-label="time"> <span id="time-label">0 s</span>
    <select id="speed" aria-label="speed"><option value="10">10x</option><option value="30" selected>30x</option><option value="60">60x</option><option value="120">120x</option></select></span>
  <label class="three-only">height x <input type="range" id="exaggerate" min="1" max="4" step="0.25" value="1"></label>
  <label class="three-only">land <input type="range" id="opacity" min="0.15" max="1" step="0.05" value="1"></label>
</div>
<main>
  <div id="stage"><canvas id="map"></canvas><div id="three"></div><div id="tip"></div><div id="where"></div></div>
  <aside><h2>Trips</h2><div id="trip-list"></div><h2>Details</h2><div id="details"><p class="note">Click a marker or a trip's line for its record.</p></div><h2>Key</h2><div id="key"></div></aside>
</main>
<details class="table"><summary>The trips as a table</summary><table id="table"></table></details>
<script type="application/json" id="data">${json}</script>
<script>${three}</script>
<script>/* three.js examples/js/controls/OrbitControls.js: Copyright 2010-2021 Three.js Authors, SPDX-License-Identifier: MIT */
${orbit}</script>
<script>${client}</script>
</body></html>
`;
}
