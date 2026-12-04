// SPDX-License-Identifier: CC0-1.0
// The route map pictures, drawn with node-canvas (Mindcraft-CE's own dependency, for its vision camera). Each
// function draws one picture and returns its canvas; the caller writes it as PNG, or as SVG when it asked for
// one (the land then goes in as a picture inside the SVG, and the trips as lines).
//
//   routeMap     every trip of a route over the land, with what happened on the way
//   profile      height along the route's straight line, over the ground there, one panel each way
//   heat         where time went, over all the trips of a set
//   difference   where time went more or less than in another round
//   timeline     every trip as a bar over its time: how fast it went, and when it stalled, fell or died
//   closeUp      one event, a few blocks round it, with the route it was planned and what it believed
import { createCanvas } from 'canvas';
import { SURFACE, PANEL, GRID, TEXT, TEXT_DIM, SERIES, MAX_SERIES, STATUS, SEQUENTIAL, DIVERGING, along as colourAlong, blockColour, rgb } from './theme.js';
import { shadeLand, groundAlong, cropLand } from './terrain.js';
import { along, timeSpent, smooth, tripName, snapshotNear, planAt } from './trips.js';

const FONT = 'sans-serif';
const TITLE = 40, KEY_ROW = 22;

/** A canvas of the kind asked for: raster, or SVG. */
export function makeCanvas(width, height, svg = false) {
    return createCanvas(Math.ceil(width), Math.ceil(height), svg ? 'svg' : undefined);
}

/** The land as a canvas a pixel a block (always raster: it is a picture inside an SVG too). */
export function landCanvas(land, style = 'colour') {
    const canvas = createCanvas(land.width, land.height);
    const g = canvas.getContext('2d');
    const image = g.createImageData(land.width, land.height);
    image.data.set(shadeLand(land, style));
    g.putImageData(image, 0, 0);
    return canvas;
}

/** How many pixels a block, so that a picture's longer side is near `target` pixels. */
export function scaleFor(box, target = 1400, most = 8) {
    const side = Math.max(box.x1 - box.x0 + 1, box.z1 - box.z0 + 1);
    return Math.max(1, Math.min(most, Math.floor(target / side)));
}

function text(g, words, x, y, { size = 12, colour = TEXT, weight = '', align = 'left', base = 'alphabetic' } = {}) {
    g.font = `${weight} ${size}px ${FONT}`.trim();
    g.fillStyle = colour; g.textAlign = align; g.textBaseline = base;
    g.fillText(words, x, y);
    return g.measureText(words).width;
}

/** Lines of text cut to a width, for the side panel of a close-up. */
function wrap(g, words, width, size = 12) {
    g.font = `${size}px ${FONT}`;
    const lines = [];
    let line = '';
    for (const word of String(words).split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (g.measureText(next).width > width && line) { lines.push(line); line = word; } else line = next;
    }
    if (line) lines.push(line);
    return lines;
}

// ---- Markers: told apart by shape, then colour; each is in the key. ----

const MARKERS = {
    stall: { label: 'stall (stood still 30 s+)', draw: (g, x, y) => { ring(g, x, y, 5, STATUS.warning); } },
    dither: { label: 'dither (moved, got no nearer)', draw: (g, x, y) => { diamond(g, x, y, 6, STATUS.warning); } },
    fall: { label: 'long fall (5 blocks+)', draw: (g, x, y) => { triangle(g, x, y, 6, STATUS.serious); } },
    death: { label: 'death', draw: (g, x, y) => { cross(g, x, y, 6, STATUS.critical); } },
    short: { label: 'ended short of the target', draw: (g, x, y) => { square(g, x, y, 5, TEXT); } },
    refused: { label: 'block refused', draw: (g, x, y) => { plus(g, x, y, 4, STATUS.serious); } },
    stretch: { label: 'stretch toward the goal ended', draw: (g, x, y) => { tick(g, x, y, 4, TEXT_DIM); } },
    snapshot: { label: 'blocks round the bot kept (replay)', draw: (g, x, y) => { ring(g, x, y, 4, TEXT, true); } },
};
const ON_MAPS = ['stall', 'dither', 'fall', 'death', 'short', 'snapshot'];

function halo(g, path, width) { g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = width + 2; path(); g.stroke(); }
function ring(g, x, y, r, colour, hollow = false) {
    g.beginPath(); g.arc(x, y, r + 1.5, 0, Math.PI * 2); g.fillStyle = 'rgba(0,0,0,0.75)'; g.fill();
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
    if (hollow) { g.strokeStyle = colour; g.lineWidth = 2; g.stroke(); g.beginPath(); g.arc(x, y, 1.5, 0, Math.PI * 2); g.fillStyle = colour; g.fill(); } else { g.fillStyle = colour; g.fill(); }
}
function diamond(g, x, y, r, colour) {
    const path = () => { g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); };
    halo(g, path, 1); path(); g.fillStyle = colour; g.fill();
}
function triangle(g, x, y, r, colour) {
    const path = () => { g.beginPath(); g.moveTo(x, y + r); g.lineTo(x - r, y - r * 0.8); g.lineTo(x + r, y - r * 0.8); g.closePath(); };
    halo(g, path, 1); path(); g.fillStyle = colour; g.fill();
}
function cross(g, x, y, r, colour) {
    const path = () => { g.beginPath(); g.moveTo(x - r, y - r); g.lineTo(x + r, y + r); g.moveTo(x + r, y - r); g.lineTo(x - r, y + r); };
    halo(g, path, 3); path(); g.strokeStyle = colour; g.lineWidth = 3; g.stroke();
}
function square(g, x, y, r, colour) {
    g.fillStyle = 'rgba(0,0,0,0.75)'; g.fillRect(x - r - 1.5, y - r - 1.5, 2 * r + 3, 2 * r + 3);
    g.strokeStyle = colour; g.lineWidth = 2; g.strokeRect(x - r, y - r, 2 * r, 2 * r);
}
function plus(g, x, y, r, colour) {
    const path = () => { g.beginPath(); g.moveTo(x - r, y); g.lineTo(x + r, y); g.moveTo(x, y - r); g.lineTo(x, y + r); };
    halo(g, path, 2); path(); g.strokeStyle = colour; g.lineWidth = 2; g.stroke();
}
function tick(g, x, y, r, colour) {
    g.beginPath(); g.moveTo(x, y - r); g.lineTo(x, y + r); g.strokeStyle = colour; g.lineWidth = 2; g.stroke();
}
function endpoint(g, x, y, letter) {
    g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.fillStyle = TEXT; g.fill();
    g.strokeStyle = SURFACE; g.lineWidth = 2; g.stroke();
    text(g, letter, x, y + 0.5, { size: 11, colour: SURFACE, weight: 'bold', align: 'center', base: 'middle' });
}

/** The key of event markers, in a row, wrapping at the width. Returns the height used. */
function markerKey(g, x, y, width, kinds) {
    let cx = x, cy = y;
    for (const kind of kinds) {
        const w = 22 + (g.measureText(MARKERS[kind].label).width || MARKERS[kind].label.length * 6.5) + 18;
        if (cx + w > x + width && cx > x) { cx = x; cy += KEY_ROW; }
        MARKERS[kind].draw(g, cx + 7, cy);
        text(g, MARKERS[kind].label, cx + 20, cy + 4, { colour: TEXT_DIM });
        cx += w;
    }
    return cy - y + KEY_ROW;
}

/** A set's line in a key: its colour, its name, and how its trips went. */
function setSummary(group) {
    const there = group.trips.filter(trip => trip.leg === 'there');
    const arrived = group.trips.filter(trip => trip.arrived);
    const times = group.trips.map(trip => trip.seconds).sort((a, b) => a - b);
    const middle = times.length ? times[Math.floor(times.length / 2)] : null;
    return `${group.key}: ${arrived.length}/${group.trips.length} trips arrived (${there.length} there), middle ${middle ?? '-'} s`;
}

function drawTrip(g, trip, project, colour, { width = 1.8, alpha = 0.9, dashed = trip.leg === 'back' } = {}) {
    const points = trip.path;
    if (points.length < 2) return;
    const path = () => {
        g.beginPath();
        points.forEach((p, i) => { const [x, y] = project(p.x, p.z); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    };
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.setLineDash([]);
    g.globalAlpha = alpha * 0.8; halo(g, path, width);
    g.globalAlpha = alpha; g.setLineDash(dashed ? [7, 4] : []);
    path(); g.strokeStyle = colour; g.lineWidth = width; g.stroke();
    g.setLineDash([]); g.globalAlpha = 1;
}

function drawEvents(g, trips, project, kinds = ON_MAPS) {
    for (const trip of trips) {
        for (const event of trip.events) {
            if (!kinds.includes(event.kind)) continue;
            if (event.kind === 'dither' && event.detail.box) {
                const { x, z } = event.detail.box;
                const [ax, ay] = project(x[0], z[0]), [bx, by] = project(x[1] + 1, z[1] + 1);
                g.setLineDash([4, 3]); g.strokeStyle = STATUS.warning; g.lineWidth = 1.2; g.strokeRect(ax, ay, bx - ax, by - ay); g.setLineDash([]);
            }
            if (event.kind === 'fall' && event.detail.from) {
                const [ax, ay] = project(event.detail.from[0], event.detail.from[2]), [bx, by] = project(event.x, event.z);
                g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.strokeStyle = STATUS.serious; g.lineWidth = 1.5; g.stroke();
            }
            const [x, y] = project(event.x, event.z);
            MARKERS[event.kind].draw(g, x, y);
        }
    }
}

/**
 * Every trip of a route over the land. Up to three sets of trips share one map, each in its own colour; more
 * are drawn a panel each, side by side, so no two sets ever share a colour.
 * @param {object} o
 * @param {object} o.land - readLand() of the box
 * @param {object} o.box
 * @param {object} o.route - from routing_meter.js's ROUTES
 * @param {Array<{key, trips}>} o.groups
 * @param {string} o.title
 * @param {string} [o.note] - a line under the title (missing land, rounds drawn)
 */
export function routeMap({ land, box, route, groups, title, note = '', svg = false, scale = null }) {
    const s = scale ?? scaleFor(box);
    const mapW = land.width * s, mapH = land.height * s;
    const panels = groups.length <= MAX_SERIES ? [groups] : groups.map(group => [group]);
    const gap = 16, width = Math.max(960, panels.length * mapW + (panels.length - 1) * gap + 32);
    const keyH = 30 + groups.length * KEY_ROW + 3 * KEY_ROW;
    const canvas = makeCanvas(width, TITLE + 18 + mapH + keyH + (panels.length > 1 ? 22 : 0), svg);
    const g = canvas.getContext('2d');
    g.fillStyle = SURFACE; g.fillRect(0, 0, canvas.width, canvas.height);
    text(g, title, 16, 28, { size: 20, weight: '600' });
    if (note) text(g, note, 16, TITLE + 10, { colour: TEXT_DIM });
    const terrain = landCanvas(land);
    const top = TITLE + 18 + (panels.length > 1 ? 22 : 0);
    panels.forEach((panel, p) => {
        const left = 16 + p * (mapW + gap);
        g.imageSmoothingEnabled = false;
        g.drawImage(terrain, left, top, mapW, mapH);
        g.imageSmoothingEnabled = true;
        g.save(); g.beginPath(); g.rect(left, top, mapW, mapH); g.clip();
        const project = (x, z) => [left + (x - box.x0 + 0.5) * s, top + (z - box.z0 + 0.5) * s];
        // The straight line, faint, and the ends.
        const [ax, ay] = project(route.from[0], route.from[2]), [bx, by] = project(route.to[0], route.to[2]);
        g.setLineDash([2, 5]); g.strokeStyle = 'rgba(239,239,239,0.55)'; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); g.setLineDash([]);
        panel.forEach(group => {
            const colour = panels.length > 1 ? SERIES[0] : SERIES[groups.indexOf(group)];
            for (const trip of group.trips) drawTrip(g, trip, project, colour);
        });
        for (const group of panel) drawEvents(g, group.trips, project);
        endpoint(g, ax, ay, 'S'); endpoint(g, bx, by, 'T');
        g.restore();
        if (panels.length > 1) text(g, panel[0].key, left, top - 8, { weight: '600' });
    });
    // The key: each set's colour and how it went, the line styles, and the markers.
    let y = top + mapH + 24;
    groups.forEach((group, i) => {
        const colour = panels.length > 1 ? SERIES[0] : SERIES[i];
        g.fillStyle = colour; g.fillRect(16, y - 9, 22, 4);
        text(g, setSummary(group), 46, y - 3);
        y += KEY_ROW;
    });
    g.strokeStyle = TEXT_DIM; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(16, y - 7); g.lineTo(38, y - 7); g.stroke();
    text(g, 'there', 46, y - 3, { colour: TEXT_DIM });
    g.setLineDash([7, 4]); g.beginPath(); g.moveTo(96, y - 7); g.lineTo(118, y - 7); g.stroke(); g.setLineDash([]);
    text(g, 'back', 126, y - 3, { colour: TEXT_DIM });
    text(g, `S start, T target, dotted the straight line · ${s} px a block · north up`, 180, y - 3, { colour: TEXT_DIM });
    y += KEY_ROW;
    markerKey(g, 16, y - 7, width - 32, ON_MAPS);
    return canvas;
}

/**
 * Height along the route's straight line: the ground there in grey (water in blue), and every trip over it by
 * how far along the line it had come. One panel for the way there, one for the way back.
 */
export function profile({ land, route, groups, title, svg = false }) {
    const legs = ['there', 'back'].filter(leg => groups.some(group => group.trips.some(trip => trip.leg === leg)));
    const width = 1280, panelH = 300, left = 56, right = 16;
    const keyH = 30 + groups.length * KEY_ROW + 2 * KEY_ROW;
    const canvas = makeCanvas(width, TITLE + 36 + legs.length * (panelH + 30) + keyH, svg);
    const g = canvas.getContext('2d');
    g.fillStyle = SURFACE; g.fillRect(0, 0, canvas.width, canvas.height);
    text(g, title, 16, 28, { size: 20, weight: '600' });
    const ground = groundAlong(land, route, 40);
    const all = groups.flatMap(group => group.trips);
    let lo = Infinity, hi = -Infinity, a0 = -40, a1 = along(route, route.to[0], route.to[2]).length + 40;
    for (const sample of ground) if (sample.ground !== null) { lo = Math.min(lo, sample.ground); hi = Math.max(hi, sample.water ?? sample.ground); }
    for (const trip of all) for (const p of trip.path) {
        lo = Math.min(lo, p.y); hi = Math.max(hi, p.y);
        const d = along(route, p.x, p.z).along; a0 = Math.min(a0, d); a1 = Math.max(a1, d);
    }
    lo = Math.floor((lo - 6) / 10) * 10; hi = Math.ceil((hi + 6) / 10) * 10;
    legs.forEach((leg, n) => {
        const top = TITLE + 16 + n * (panelH + 30) + 20;
        const X = d => left + (d - a0) / (a1 - a0) * (width - left - right);
        const Y = y => top + (1 - (y - lo) / (hi - lo)) * panelH;
        g.fillStyle = PANEL; g.fillRect(left, top, width - left - right, panelH);
        text(g, leg === 'there' ? 'The way there (left to right)' : 'The way back (right to left)', left, top - 8, { weight: '600' });
        // Grid: every 10 blocks up, every 100 along.
        g.strokeStyle = GRID; g.lineWidth = 1;
        for (let y = lo; y <= hi; y += 10) {
            g.beginPath(); g.moveTo(left, Y(y)); g.lineTo(width - right, Y(y)); g.stroke();
            if ((y / 10) % (hi - lo > 120 ? 2 : 1) === 0) text(g, String(y), left - 6, Y(y) + 4, { size: 10, colour: TEXT_DIM, align: 'right' });
        }
        for (let d = Math.ceil(a0 / 100) * 100; d <= a1; d += 100) text(g, String(d), X(d), top + panelH + 14, { size: 10, colour: TEXT_DIM, align: 'center' });
        // The ground along the line, and water over it.
        g.beginPath(); g.moveTo(X(ground[0].along), top + panelH);
        for (const sample of ground) g.lineTo(X(sample.along), Y(sample.ground ?? lo));
        g.lineTo(X(ground.at(-1).along), top + panelH); g.closePath(); g.fillStyle = '#3d3d3d'; g.fill();
        g.fillStyle = 'rgba(51,140,237,0.45)';
        for (const sample of ground) if (sample.water !== null) g.fillRect(X(sample.along) - 0.5, Y(sample.water), Math.max(1, X(1) - X(0)) + 0.5, Y(sample.ground) - Y(sample.water));
        g.save(); g.beginPath(); g.rect(left, top, width - left - right, panelH); g.clip();
        groups.forEach((group, i) => {
            const colour = SERIES[i % MAX_SERIES];
            for (const trip of group.trips.filter(t => t.leg === leg)) {
                const path = () => { g.beginPath(); trip.path.forEach((p, k) => { const x = X(along(route, p.x, p.z).along), y = Y(p.y); if (k) g.lineTo(x, y); else g.moveTo(x, y); }); };
                g.globalAlpha = 0.6; halo(g, path, 1.4); g.globalAlpha = 0.85; path(); g.strokeStyle = colour; g.lineWidth = 1.4; g.stroke(); g.globalAlpha = 1;
                for (const event of trip.events) {
                    if (!ON_MAPS.includes(event.kind) || event.kind === 'dither') continue;
                    MARKERS[event.kind].draw(g, X(along(route, event.x, event.z).along), Y(event.y ?? lo));
                }
            }
        });
        g.restore();
    });
    let y = TITLE + 16 + legs.length * (panelH + 30) + 34;
    text(g, 'Across: blocks along the straight line from the start. Up: height (feet). Grey: the ground on the line itself; blue: water.', 16, y, { colour: TEXT_DIM });
    y += KEY_ROW + 4;
    groups.forEach((group, i) => { g.fillStyle = SERIES[i % MAX_SERIES]; g.fillRect(16, y - 9, 22, 4); text(g, setSummary(group), 46, y - 3); y += KEY_ROW; });
    markerKey(g, 16, y - 7, width - 32, ['stall', 'fall', 'death', 'short']);
    return canvas;
}

/** The colour bar for a scale, with its words at each end and the middle. */
function colourBar(g, x, y, width, colourAt, labels) {
    for (let i = 0; i < width; i++) { const [r, gg, b] = colourAt(i / (width - 1)); g.fillStyle = `rgb(${r},${gg},${b})`; g.fillRect(x + i, y, 1, 10); }
    labels.forEach(([f, words]) => text(g, words, x + f * width, y + 24, { size: 11, colour: TEXT_DIM, align: f === 0 ? 'left' : f === 1 ? 'right' : 'center' }));
}

function heatPixels(values, max, colours, signed = false) {
    const out = new Uint8ClampedArray(values.length * 4);
    const scale = v => Math.log1p(v) / Math.log1p(max);
    for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (!signed) {
            const f = scale(v);
            if (f < 0.04) continue;
            out.set([...colourAlong(colours, f), Math.round(Math.min(0.92, 0.25 + f) * 255)], i * 4);
        } else {
            const f = scale(Math.abs(v));
            if (f < 0.06) continue;
            out.set([...colourAlong(v < 0 ? colours.less : colours.more, 0.15 + 0.85 * f), Math.round(Math.min(0.92, 0.2 + f) * 255)], i * 4);
        }
    }
    return out;
}

function gridCanvas(pixels, width, height) {
    const canvas = createCanvas(width, height), g = canvas.getContext('2d');
    const image = g.createImageData(width, height); image.data.set(pixels); g.putImageData(image, 0, 0);
    return canvas;
}

/**
 * Where time went, over every trip of each set: seconds a trip spent in each patch of land, on a scale that
 * fades the little and makes the most of the rest (a log scale), shared by every panel so they compare.
 */
export function heat({ land, box, route, groups, title, svg = false, scale = null }) {
    const s = scale ?? scaleFor(box);
    const mapW = land.width * s, mapH = land.height * s, gap = 16;
    const grids = groups.map(group => {
        const spent = timeSpent(group.trips, box, 2);
        const perTrip = smooth(spent.seconds.map(v => v / Math.max(1, group.trips.length)), spent.width, spent.height, 2);
        return { ...spent, perTrip };
    });
    const max = Math.max(0.01, ...grids.map(grid => grid.perTrip.reduce((m, v) => Math.max(m, v), 0)));
    const width = Math.max(960, groups.length * mapW + (groups.length - 1) * gap + 32);
    const canvas = makeCanvas(width, TITLE + 40 + mapH + 84, svg);
    const g = canvas.getContext('2d');
    g.fillStyle = SURFACE; g.fillRect(0, 0, canvas.width, canvas.height);
    text(g, title, 16, 28, { size: 20, weight: '600' });
    const terrain = landCanvas(land, 'grey');
    const top = TITLE + 30;
    grids.forEach((grid, i) => {
        const left = 16 + i * (mapW + gap);
        text(g, `${groups[i].key} (${groups[i].trips.length} trips)`, left, top - 8, { weight: '600' });
        g.imageSmoothingEnabled = false; g.drawImage(terrain, left, top, mapW, mapH);
        g.imageSmoothingEnabled = true;
        g.drawImage(gridCanvas(heatPixels(grid.perTrip, max, SEQUENTIAL), grid.width, grid.height), left, top, grid.width * grid.cell * s, grid.height * grid.cell * s);
        const project = (x, z) => [left + (x - box.x0 + 0.5) * s, top + (z - box.z0 + 0.5) * s];
        endpoint(g, ...project(route.from[0], route.from[2]), 'S'); endpoint(g, ...project(route.to[0], route.to[2]), 'T');
    });
    colourBar(g, 16, top + mapH + 18, 260, f => colourAlong(SEQUENTIAL, f),
        [[0, 'little'], [0.5, `${(Math.expm1(Math.log1p(max) / 2)).toFixed(1)} s`], [1, `${max.toFixed(1)} s`]]);
    text(g, 'seconds a trip spent in each 2 x 2 blocks, on a log scale', 16, top + mapH + 62, { colour: TEXT_DIM });
    return canvas;
}

/**
 * Where time went more (red) or less (blue) than in another round: seconds a trip in each patch, this round
 * less the other, so rounds of different sizes compare.
 */
export function difference({ land, box, route, now, before, title, svg = false, scale = null }) {
    const s = scale ?? scaleFor(box);
    const mapW = land.width * s, mapH = land.height * s;
    const perTrip = trips => {
        const spent = timeSpent(trips, box, 2);
        return { ...spent, perTrip: smooth(spent.seconds.map(v => v / Math.max(1, trips.length)), spent.width, spent.height, 2) };
    };
    const a = perTrip(before.trips), b = perTrip(now.trips);
    const change = b.perTrip.map((v, i) => v - a.perTrip[i]);
    const max = Math.max(0.01, change.reduce((most, v) => Math.max(most, Math.abs(v)), 0));
    const width = Math.max(960, mapW + 32);
    const canvas = makeCanvas(width, TITLE + 40 + mapH + 84, svg);
    const g = canvas.getContext('2d');
    g.fillStyle = SURFACE; g.fillRect(0, 0, canvas.width, canvas.height);
    text(g, title, 16, 28, { size: 20, weight: '600' });
    const top = TITLE + 30;
    text(g, `${now.key} (${now.trips.length} trips) against ${before.key} (${before.trips.length} trips)`, 16, top - 8, { weight: '600' });
    g.imageSmoothingEnabled = false; g.drawImage(landCanvas(land, 'grey'), 16, top, mapW, mapH); g.imageSmoothingEnabled = true;
    g.drawImage(gridCanvas(heatPixels(change, max, DIVERGING, true), b.width, b.height), 16, top, b.width * b.cell * s, b.height * b.cell * s);
    const project = (x, z) => [16 + (x - box.x0 + 0.5) * s, top + (z - box.z0 + 0.5) * s];
    endpoint(g, ...project(route.from[0], route.from[2]), 'S'); endpoint(g, ...project(route.to[0], route.to[2]), 'T');
    const both = f => (f < 0.5 ? colourAlong(DIVERGING.less, 1 - f * 2) : colourAlong(DIVERGING.more, (f - 0.5) * 2));
    colourBar(g, 16, top + mapH + 18, 320, both, [[0, `${max.toFixed(1)} s less`], [0.5, 'the same'], [1, `${max.toFixed(1)} s more`]]);
    text(g, 'seconds a trip in each 2 x 2 blocks, this round less the other, on a log scale', 16, top + mapH + 62, { colour: TEXT_DIM });
    return canvas;
}

/**
 * Every trip as a bar over its time, grouped by route: dark where it stood still, light where it went fast,
 * a white strip over the bar while a mode (unstuck, self-preservation...) had the bot, and its events.
 */
export function timeline({ groups, title, svg = false }) {
    const trips = groups.flatMap((group, i) => group.trips.map(trip => ({ trip, colour: SERIES[i % MAX_SERIES], set: group.key })));
    // By route, then the way there before the way back, then set, then run.
    const legRank = leg => (leg === 'there' ? 0 : 1);
    const setRank = key => groups.findIndex(group => group.key === key);
    trips.sort((a, b) => a.trip.route.localeCompare(b.trip.route) || legRank(a.trip.leg) - legRank(b.trip.leg)
        || setRank(a.set) - setRank(b.set) || (a.trip.run ?? 0) - (b.trip.run ?? 0));
    const label = 300, right = 70, row = 20, width = 1480;
    const longest = Math.max(60, ...trips.map(({ trip }) => trip.seconds ?? trip.path.at(-1).t));
    const heads = new Set(trips.map(({ trip }) => trip.route)).size;
    const height = TITLE + 40 + trips.length * row + heads * 20 + 4 * KEY_ROW + 40;
    const canvas = makeCanvas(width, height, svg);
    const g = canvas.getContext('2d');
    g.fillStyle = SURFACE; g.fillRect(0, 0, width, height);
    text(g, title, 16, 28, { size: 20, weight: '600' });
    const X = t => label + t / longest * (width - label - right);
    let y = TITLE + 30;
    for (let t = 0; t <= longest; t += longest > 1200 ? 300 : longest > 300 ? 60 : 30) {
        g.strokeStyle = GRID; g.lineWidth = 1; g.beginPath(); g.moveTo(X(t), y); g.lineTo(X(t), height - 4 * KEY_ROW - 30); g.stroke();
        text(g, `${t >= 60 ? `${Math.round(t / 60)} min` : `${t} s`}`, X(t), y - 4, { size: 10, colour: TEXT_DIM, align: 'center' });
    }
    let lastRoute = null;
    for (const { trip, colour } of trips) {
        if (trip.route !== lastRoute) { y += 20; text(g, trip.route, 16, y + 2, { weight: '600' }); lastRoute = trip.route; }
        const mid = y + row / 2 + 2;
        g.fillStyle = colour; g.fillRect(16, mid - 5, 6, 10);
        text(g, tripName(trip).replace(`${trip.route} `, ''), 28, mid + 4, { size: 11, colour: TEXT_DIM });
        const points = trip.path;
        for (let i = 1; i < points.length; i++) {
            const a = points[i - 1], b = points[i], dt = b.t - a.t;
            if (dt <= 0) continue;
            const speed = Math.hypot(b.x - a.x, b.z - a.z) / dt;
            const [r, gg, bb] = colourAlong(SEQUENTIAL, Math.min(1, speed / 5.6));
            g.fillStyle = `rgb(${r},${gg},${bb})`; g.fillRect(X(a.t), mid - 6, Math.max(1, X(b.t) - X(a.t)), 12);
            if (a.doing?.startsWith('mode:')) { g.fillStyle = TEXT; g.fillRect(X(a.t), mid - 9, Math.max(1, X(b.t) - X(a.t)), 2); }
        }
        // A mode's name over its strip where there is room for it.
        let start = null;
        points.forEach((p, i) => {
            const on = p.doing?.startsWith('mode:');
            if (on && start === null) start = i;
            if ((!on || i === points.length - 1) && start !== null) {
                const from = points[start], to = p, w = X(to.t) - X(from.t);
                const name = from.doing.slice(5).replace(/_/g, ' ');
                if (w > name.length * 5.5 + 6) text(g, name, X(from.t) + 2, mid - 11, { size: 9, colour: TEXT });
                start = null;
            }
        });
        for (const event of trip.events) {
            const x = X(event.t ?? 0);
            if (event.kind === 'stall' || event.kind === 'dither') {
                const w = Math.max(3, X((event.t ?? 0) + (event.detail.seconds ?? 0)) - x);
                g.strokeStyle = STATUS.warning; g.lineWidth = 2;
                if (event.kind === 'dither') g.setLineDash([3, 2]);
                g.beginPath(); g.moveTo(x, mid + 8); g.lineTo(x + w, mid + 8); g.stroke(); g.setLineDash([]);
            }
            if (['fall', 'death', 'stretch', 'refused'].includes(event.kind)) MARKERS[event.kind].draw(g, x, mid);
        }
        const end = X(trip.seconds ?? points.at(-1).t);
        text(g, trip.arrived ? `${trip.seconds} s` : trip.deaths ? 'died' : `short ${Math.round(trip.left)}`, end + 6, mid + 4,
            { size: 11, colour: trip.arrived ? TEXT : STATUS.serious });
        y += row;
    }
    y += 30;
    colourBar(g, 16, y - 10, 200, f => colourAlong(SEQUENTIAL, f), [[0, 'still'], [1, 'sprinting (5.6 blocks/s)']]);
    g.fillStyle = TEXT; g.fillRect(250, y - 8, 22, 2); text(g, 'a mode had the bot', 278, y - 3, { colour: TEXT_DIM });
    g.strokeStyle = STATUS.warning; g.lineWidth = 2; g.beginPath(); g.moveTo(420, y - 6); g.lineTo(442, y - 6); g.stroke();
    text(g, 'stall', 448, y - 3, { colour: TEXT_DIM });
    g.setLineDash([3, 2]); g.beginPath(); g.moveTo(490, y - 6); g.lineTo(512, y - 6); g.stroke(); g.setLineDash([]);
    text(g, 'dither', 518, y - 3, { colour: TEXT_DIM });
    markerKey(g, 16, y + 30, width - 32, ['fall', 'death', 'refused', 'stretch']);
    text(g, 'Each row: route leg, run, edition (machine). Its colour block is its set; the number after the bar is its time, or how far short it ended.', 16, y + 30 + 2 * KEY_ROW, { colour: TEXT_DIM });
    return canvas;
}

/**
 * A replay's snapshot of the blocks round the bot, drawn as cubes seen from above the south-east, with the
 * corner nearest the eye cut away down to the bot's feet so the bot shows inside, the bot itself as a column in
 * the trip's colour with an arrow the way it faced, and the route planned then as white dots.
 */
export function snapshotCanvas(shot, plan, width) {
    const d = shot.detail ?? shot, palette = d.palette.map(blockColour);
    const a = Math.max(6, Math.floor(width / 36)), height = Math.round(a * 26);
    const canvas = createCanvas(width, height), g = canvas.getContext('2d');
    g.fillStyle = PANEL; g.fillRect(0, 0, width, height);
    const ox = width / 2, oy = height * 0.52;
    const P = (x, y, z) => [ox + (x - z) * a, oy + (x + z) * a / 2 - y * a];
    const solid = new Set();
    for (const [x, y, z, i] of d.cells) if (palette[i] && !/water|lava/.test(d.palette[i])) solid.add(`${x},${y},${z}`);
    // The corner toward the eye, at and above the feet, is cut away.
    const cut = (x, y, z) => x >= 1 && z >= 1 && y >= 0;
    const cells = d.cells.filter(([x, y, z, i]) => palette[i] && !cut(x, y, z)).sort((p, q) => (p[0] + p[2]) - (q[0] + q[2]) || p[1] - q[1]);
    const face = (points, colour, shade, alpha = 1) => {
        const [r, gg, b] = rgb(colour);
        g.beginPath(); points.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
        g.fillStyle = `rgba(${Math.round(r * shade)},${Math.round(gg * shade)},${Math.round(b * shade)},${alpha})`; g.fill();
        g.strokeStyle = `rgba(0,0,0,${0.25 * alpha})`; g.lineWidth = 0.6; g.stroke();
    };
    const drawBot = () => {
        // A column two blocks high where the feet were, and the way it faced (yaw 0 faces north, -z).
        const colour = SERIES[0];
        for (const y of [0, 1]) {
            face([P(0, y + 1, 0), P(1, y + 1, 0), P(1, y + 1, 1), P(0, y + 1, 1)], colour, 1.1);
            face([P(1, y + 1, 0), P(1, y + 1, 1), P(1, y, 1), P(1, y, 0)], colour, 0.8);
            face([P(0, y + 1, 1), P(1, y + 1, 1), P(1, y, 1), P(0, y, 1)], colour, 0.65);
        }
        const yaw = d.yaw ?? 0, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
        const [sx, sy] = P(0.5, 2.05, 0.5), [ex, ey] = P(0.5 + fx * 2, 2.05, 0.5 + fz * 2);
        g.strokeStyle = TEXT; g.lineWidth = 2; g.beginPath(); g.moveTo(sx, sy); g.lineTo(ex, ey); g.stroke();
        g.beginPath(); g.arc(ex, ey, 3, 0, Math.PI * 2); g.fillStyle = TEXT; g.fill();
    };
    let botDrawn = false;
    for (const [x, y, z, i] of cells) {
        // The bot goes in among the blocks where it stands, so blocks in front of it cover it.
        if (!botDrawn && (x + z > 0 || (x + z === 0 && y >= 0))) { drawBot(); botDrawn = true; }
        const colour = palette[i], wet = /water|lava/.test(d.palette[i]), alpha = wet ? 0.45 : 1;
        if (!solid.has(`${x},${y + 1},${z}`)) face([P(x, y + 1, z), P(x + 1, y + 1, z), P(x + 1, y + 1, z + 1), P(x, y + 1, z + 1)], colour, 1.05, alpha);
        if (!solid.has(`${x + 1},${y},${z}`) || cut(x + 1, y, z)) face([P(x + 1, y + 1, z), P(x + 1, y + 1, z + 1), P(x + 1, y, z + 1), P(x + 1, y, z)], colour, 0.78, alpha);
        if (!solid.has(`${x},${y},${z + 1}`) || cut(x, y, z + 1)) face([P(x, y + 1, z + 1), P(x + 1, y + 1, z + 1), P(x + 1, y, z + 1), P(x, y, z + 1)], colour, 0.62, alpha);
    }
    if (!botDrawn) drawBot();
    // The route planned then, as dots where the feet would go, inside the snapshot's box.
    const [fx0, fy0, fz0] = d.feet;
    for (const [x, y, z] of plan) {
        const dx = x - fx0, dy = y - fy0, dz = z - fz0;
        if (Math.abs(dx) > 8 || Math.abs(dz) > 8 || dy < -4 || dy > 5) continue;
        const [px, py] = P(dx + 0.5, dy + 0.1, dz + 0.5);
        g.beginPath(); g.arc(px, py, 2.6, 0, Math.PI * 2); g.fillStyle = TEXT; g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 1; g.stroke();
    }
    return canvas;
}

/** Words about an event, for the side of its close-up. */
function eventWords(event, trip) {
    const d = event.detail, lines = [`${tripName(trip)}`, `${event.kind} at ${event.t ?? '?'} s, at ${[event.x, event.y, event.z].map(v => Math.round(v * 10) / 10).join(', ')}`];
    const add = (name, value) => { if (value !== undefined && value !== null && !(typeof value === 'object' && !Object.keys(value).length)) lines.push(`${name}: ${typeof value === 'object' ? JSON.stringify(value) : value}`); };
    if (event.kind === 'stall') {
        add('stood still for', d.seconds !== null ? `${d.seconds} s` : 'to the end');
        add('on the ground', d.onGround); add('in water', d.inWater); add('keys held', d.controls?.join(' '));
        add('doing', d.doing); add('pathfinder started over', d.resets); add('routes handed', d.routes);
    } else if (event.kind === 'dither') {
        add('for', d.seconds !== null ? `${d.seconds} s` : 'to the end'); add('blocks left', d.left); add('resets', d.resets);
        add('goals', d.goals?.slice(-4).map(goal => goal.join(' ')).join(' | '));
    } else if (event.kind === 'fall') {
        add('dropped', `${d.drop} blocks`); add('into water', d.inWater); add('doing', d.doing);
    } else if (event.kind === 'death') {
        add('message', d.said); add('fell', d.fell); add('doing', d.doing);
    } else if (event.kind === 'short') {
        add('blocks short', d.left); add('after', `${d.seconds} s`); add('last results', d.texts?.slice(-2).join(' | '));
    } else if (event.kind === 'snapshot') {
        add('kept because', d.why); add('blocks kept', d.cells?.length);
    } else {
        for (const [name, value] of Object.entries(d)) add(name, value);
    }
    return lines;
}

/**
 * One event, close: the trip's way through the few blocks round it (with its time every so often), the other
 * trips' ways faint, the route the pathfinder had planned (dotted), the cells round the bot that fair legs
 * believed wrong (from a stall's record), and the words of the record beside it. A replay's snapshot of the
 * blocks round the bot near the time goes beside it too, drawn in 3D.
 */
export async function closeUp({ land, event, trip, others = [], title, radius = 28, svg = false }) {
    const s = 10, box = { x0: Math.floor(event.x) - radius, z0: Math.floor(event.z) - radius, x1: Math.floor(event.x) + radius, z1: Math.floor(event.z) + radius };
    const part = cropLand(land, box);
    const mapW = part.width * s, side = 420;
    const shot = snapshotNear(trip, event);
    const blocks = shot ? snapshotCanvas(shot, planAt(trip, shot.t), side - 8) : null;
    // The side's height: its words a line each (long ones wrap), the key, and the snapshot.
    const sideH = eventWords(event, trip).reduce((n, line) => n + Math.ceil(line.length / 58), 0) * 17 + 80 + (blocks ? blocks.height + 50 : 0);
    const canvas = makeCanvas(mapW + side + 48, TITLE + 20 + Math.max(mapW, sideH) + 16, svg);
    const g = canvas.getContext('2d');
    g.fillStyle = SURFACE; g.fillRect(0, 0, canvas.width, canvas.height);
    text(g, title, 16, 28, { size: 18, weight: '600' });
    const top = TITLE + 12, left = 16;
    g.imageSmoothingEnabled = false; g.drawImage(landCanvas(part), left, top, mapW, mapW); g.imageSmoothingEnabled = true;
    const project = (x, z) => [left + (x - box.x0) * s, top + (z - box.z0) * s];
    const centre = (x, z) => project(x + 0.5, z + 0.5);
    g.save(); g.beginPath(); g.rect(left, top, mapW, mapW); g.clip();
    // A grid line every block, faint, every ten blocks stronger.
    for (let k = 0; k <= part.width; k++) {
        g.strokeStyle = (box.x0 + k) % 10 === 0 ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.12)'; g.lineWidth = 1;
        g.beginPath(); g.moveTo(left + k * s, top); g.lineTo(left + k * s, top + mapW); g.stroke();
        g.strokeStyle = (box.z0 + k) % 10 === 0 ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.12)';
        g.beginPath(); g.moveTo(left, top + k * s); g.lineTo(left + mapW, top + k * s); g.stroke();
    }
    for (const other of others) drawTrip(g, other, centre, TEXT_DIM, { width: 1.5, alpha: 0.35 });
    drawTrip(g, trip, centre, SERIES[0], { width: 3, dashed: false });
    // Time along the trip's way, every 20 s inside the picture.
    let lastLabel = -Infinity;
    for (const p of trip.path) {
        if (p.t - lastLabel < 20 || Math.abs(p.x - event.x) > radius || Math.abs(p.z - event.z) > radius) continue;
        const [x, y] = centre(p.x, p.z);
        g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fillStyle = TEXT; g.fill();
        text(g, `${p.t}s`, x + 5, y - 4, { size: 10 });
        lastLabel = p.t;
    }
    // The planned route: a stall's or fall's own, a death's, or a replay's last plan before the event.
    const plan = event.detail.route?.length ? event.detail.route : event.detail.planned?.length ? event.detail.planned : planAt(trip, event.t);
    if (plan.length) {
        g.setLineDash([3, 4]); g.strokeStyle = TEXT; g.lineWidth = 2; g.beginPath();
        plan.forEach(([x, , z], i) => { const [px, py] = centre(x, z); if (i) g.lineTo(px, py); else g.moveTo(px, py); });
        g.stroke(); g.setLineDash([]);
        // Dots on its first steps, and their heights only where the height changes, so the numbers don't pile up.
        let said = null;
        for (const [x, y, z] of plan.slice(0, 12)) {
            const [px, py] = centre(x, z);
            g.beginPath(); g.arc(px, py, 2.5, 0, Math.PI * 2); g.fillStyle = TEXT; g.fill();
            if (said && said.y === y) continue;
            if (said && Math.hypot(px - said.px, py - said.py) < 14) continue;
            text(g, String(y), px + 4, py + 10, { size: 9, colour: TEXT });
            said = { y, px, py };
        }
    }
    // What fair legs believed wrong round the bot, at the height it walks: unseen, guessed, or seen as something else.
    if (event.detail.misbelieved?.length) {
        const feet = [Math.floor(event.x), Math.floor(event.z)], marked = new Map();
        for (const [dx, dy, dz, said] of event.detail.misbelieved) {
            if (dy < -1 || dy > 1) continue;
            const key = `${dx},${dz}`, kind = said === '?' ? 'unseen' : said.startsWith('~') ? 'guessed' : 'wrong';
            if (marked.get(key) !== 'wrong') marked.set(key, kind);
        }
        for (const [key, kind] of marked) {
            const [dx, dz] = key.split(',').map(Number), [x, y] = project(feet[0] + dx, feet[1] + dz);
            g.strokeStyle = kind === 'wrong' ? STATUS.critical : kind === 'guessed' ? STATUS.warning : TEXT_DIM;
            g.lineWidth = 2; g.setLineDash(kind === 'unseen' ? [2, 2] : []); g.strokeRect(x + 1.5, y + 1.5, s - 3, s - 3); g.setLineDash([]);
        }
    }
    drawEvents(g, [{ ...trip, events: trip.events.filter(e => Math.abs(e.x - event.x) <= radius && Math.abs(e.z - event.z) <= radius) }], centre, Object.keys(MARKERS));
    g.restore();
    // Beside it: the record's words, a key, and the blocks round the bot if a replay kept them near the time.
    let y = top + 6;
    for (const line of eventWords(event, trip)) for (const piece of wrap(g, line, side - 8, 12)) { text(g, piece, mapW + 40, y + 10); y += 17; }
    y += 10;
    const key = [['planned route (dotted, heights by its first steps)', () => { g.setLineDash([3, 4]); g.strokeStyle = TEXT; g.lineWidth = 2; g.beginPath(); g.moveTo(mapW + 40, y - 4); g.lineTo(mapW + 62, y - 4); g.stroke(); g.setLineDash([]); }],
        ['believed wrong / guessed / never seen', () => { [STATUS.critical, STATUS.warning, TEXT_DIM].forEach((c, i) => { g.strokeStyle = c; g.lineWidth = 2; g.strokeRect(mapW + 40 + i * 9, y - 9, 7, 7); }); }],
        ['this trip, time every 20 s; others faint', () => { g.fillStyle = SERIES[0]; g.fillRect(mapW + 40, y - 6, 22, 3); }]];
    for (const [words, mark] of key) { mark(); text(g, words, mapW + 70, y, { size: 11, colour: TEXT_DIM }); y += 18; }
    if (blocks) {
        y += 6; g.drawImage(blocks, mapW + 40, y);
        const caption = `the blocks round the bot at ${shot.t} s (${shot.detail?.why ?? shot.why}), seen from the south-east, the near corner cut away; `
            + 'the bot in its colour, an arrow the way it faced, white dots the route planned then';
        let line = y + blocks.height + 14;
        for (const piece of wrap(g, caption, side - 8, 11)) { text(g, piece, mapW + 40, line, { size: 11, colour: TEXT_DIM }); line += 14; }
    }
    return canvas;
}

