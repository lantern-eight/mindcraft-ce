// SPDX-License-Identifier: CC0-1.0
// The land drawn from above, a pixel a block: muted colours by height, shaded as if lit from the north-west
// so slopes and ridges show, a contour line every ten blocks up, water by its depth and trees darker. The
// colours are kept dull on purpose, so the trips drawn over them are what the eye goes to. The grey style
// keeps only the shading, for maps whose colour tells something else (time spent, a change between rounds).
import { NO_DATA } from './land.js';

// Height to colour, muted: low green, upland olive, high brown-grey, peaks pale.
const RAMP = [
    [40, [62, 82, 64]], [62, [78, 100, 70]], [72, [92, 108, 74]], [86, [112, 116, 82]],
    [104, [126, 118, 94]], [124, [122, 114, 106]], [150, [160, 160, 162]], [200, [206, 206, 210]],
];
const BLANK = [38, 38, 38];

function tint(h) {
    if (h <= RAMP[0][0]) return RAMP[0][1];
    for (let i = 1; i < RAMP.length; i++) {
        if (h <= RAMP[i][0]) {
            const [a, ca] = RAMP[i - 1], [b, cb] = RAMP[i], f = (h - a) / (b - a);
            return ca.map((c, k) => c + (cb[k] - c) * f);
        }
    }
    return RAMP.at(-1)[1];
}

/**
 * The land as RGBA pixels, a pixel a block, north up.
 * @param {object} land - from readLand()
 * @param {'colour'|'grey'} [style]
 * @returns {Uint8ClampedArray} width * height * 4
 */
export function shadeLand(land, style = 'colour') {
    const { width, height, floor, noLeaves, top } = land;
    const out = new Uint8ClampedArray(width * height * 4);
    const at = (x, z) => {
        const v = floor[Math.min(height - 1, Math.max(0, z)) * width + Math.min(width - 1, Math.max(0, x))];
        return v === NO_DATA ? null : v;
    };
    for (let z = 0; z < height; z++) {
        for (let x = 0; x < width; x++) {
            const i = z * width + x, h = floor[i];
            let colour;
            if (h === NO_DATA) {
                // Land never made: a faint check, so it can't be taken for flat ground.
                colour = ((x >> 3) + (z >> 3)) % 2 ? BLANK : BLANK.map(c => c + 6);
            } else {
                // Lit from the north-west: a slope down to the south-east is in shade.
                const east = at(x + 1, z) ?? h, west = at(x - 1, z) ?? h, south = at(x, z + 1) ?? h, north = at(x, z - 1) ?? h;
                const light = Math.max(0.55, Math.min(1.35, 1 + ((west - east) + (north - south)) * 0.07));
                const depth = noLeaves[i] - h;
                const trees = top[i] - noLeaves[i] > 1;
                if (style === 'grey') {
                    const g = (depth > 0 ? 52 : 74) * light;
                    colour = [g, g, g];
                } else if (depth > 0) {
                    const d = Math.min(1, depth / 14);
                    colour = [52 - 24 * d, 78 - 30 * d, 108 - 28 * d];
                } else {
                    colour = tint(h).map(c => c * light);
                    if (trees) colour = [colour[0] * 0.72, colour[1] * 0.8, colour[2] * 0.7];
                }
                // A contour every ten blocks up, a stronger one every fifty: drawn where the step is crossed.
                if (depth <= 0) {
                    const step = v => Math.floor(v / 10);
                    const crossed = [at(x + 1, z), at(x, z + 1)].find(n => n !== null && step(n) !== step(h));
                    if (crossed !== undefined) {
                        const major = Math.floor(Math.max(h, crossed) / 50) !== Math.floor(Math.min(h, crossed) / 50);
                        colour = colour.map(c => c * (major ? 0.62 : 0.8));
                    }
                }
            }
            out.set([colour[0], colour[1], colour[2], 255], i * 4);
        }
    }
    return out;
}

/**
 * The ground and any water over it along a route's straight line, a sample a block, for the height profile.
 * @returns {Array<{along: number, ground: number|null, water: number|null}>}
 */
export function groundAlong(land, route, pad = 0) {
    const [fx, , fz] = route.from, [tx, , tz] = route.to;
    const length = Math.hypot(tx - fx, tz - fz) || 1;
    const out = [];
    for (let d = -pad; d <= length + pad; d++) {
        const x = Math.round(fx + (tx - fx) * d / length) - land.x0, z = Math.round(fz + (tz - fz) * d / length) - land.z0;
        const inside = x >= 0 && z >= 0 && x < land.width && z < land.height;
        const ground = inside ? land.floor[z * land.width + x] : NO_DATA;
        const surface = inside ? land.noLeaves[z * land.width + x] : NO_DATA;
        out.push({ along: d, ground: ground === NO_DATA ? null : ground, water: ground !== NO_DATA && surface > ground ? surface : null });
    }
    return out;
}

/** A part of a land: the same shape, cut to a box inside it. */
export function cropLand(land, { x0, z0, x1, z1 }) {
    const width = x1 - x0 + 1, height = z1 - z0 + 1;
    const cut = grid => {
        const out = new Int16Array(width * height).fill(NO_DATA);
        for (let z = 0; z < height; z++) for (let x = 0; x < width; x++) {
            const sx = x0 + x - land.x0, sz = z0 + z - land.z0;
            if (sx >= 0 && sz >= 0 && sx < land.width && sz < land.height) out[z * width + x] = grid[sz * land.width + sx];
        }
        return out;
    };
    return { x0, z0, width, height, top: cut(land.top), noLeaves: cut(land.noLeaves), floor: cut(land.floor), missing: 0 };
}
