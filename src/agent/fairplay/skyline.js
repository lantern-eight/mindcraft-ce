// SPDX-License-Identifier: CC0-1.0
// The skyline: the shape of the land a player sees from far off.
//
// A player crossing country sees more than the blocks near them. The game draws the land out to the edge of
// what is loaded, and from a hilltop or across a plain they see the mountain ahead, which side of it is lower,
// and the lake at its foot, long before they could name a block of it. Perception's own sight is exact and
// near: it answers for single blocks. This is the far, rough half: for each 16-block piece of land within
// `range`, how high its ground stands and whether it is water, and only for the pieces a player standing where
// the bot stands would see.
//
// A piece of land is seen when a straight line from the bot's eye to its top clears the land between: a
// valley behind a ridge is hidden, the peak behind it is not. With a player's screen, it must also lie in the
// direction the bot faces, so the picture builds up as the bot looks round and walks on. One height a piece
// is all it gives: enough to choose which way round, never enough to plan a step, find an ore or know what
// is behind a hill.
//
// It reads the loaded world, as sight does, to tell what is in view: this file is perception, and what it
// hands on is only what passed the line-of-sight test.
import Vec3 from 'vec3';
import { groundKinds, GROUND, WET, MOLTEN } from '../corridor/ground.js';

const PIECE = 16;        // blocks a side: a tile of the corridor map
const RANGE = 160;       // how far the skyline is read: ten chunks, what a server sends a player at the least
const TOP = 319;         // where a column's ground is looked for from, and how
const COARSE = 8;
const DEEPEST = -64;
const UNDER_TREES = 32;  // how far down through leaves and trunks the ground is looked for
const EYE = 1.62;
const GROUND_KEPT_MS = 60_000;  // how long a piece's ground, once read, is taken to stand as it was
const GROUNDS_KEPT = 4096;
// A piece counts as seen when the line to it clears the land between by this much of a slope: the land is
// sampled a piece at a time, and a ridge between samples shouldn't flicker a peak in and out of view.
const CLEARS = 0.02;

/**
 * The pieces of land in view from an eye, out of a grid of ground heights.
 * @param {object} options
 * @param {{x: number, y: number, z: number}} options.eye
 * @param {(px: number, pz: number) => {y: number, wet: number}|null} options.groundAt - the ground of the piece
 *   (px, pz), in pieces: its height and whether it is water (1) or not (0); null where the land isn't loaded
 * @param {object|null} [options.screen] - the screen the bot faces (sight.js `screenOf`), or null for all around
 * @param {number} [options.range] - blocks
 * @returns {{tx: number, tz: number, y: number, wet: number}[]}
 */
export function skylineFrom({ eye, groundAt, screen = null, range = RANGE }) {
    const reach = Math.floor(range / PIECE), ex = Math.floor(eye.x / PIECE), ez = Math.floor(eye.z / PIECE);
    const grounds = new Map();
    const ground = (px, pz) => {
        const key = px * 65536 + pz;
        if (!grounds.has(key)) grounds.set(key, groundAt(px, pz));
        return grounds.get(key);
    };
    const middle = p => p * PIECE + PIECE / 2;
    // How steeply the eye looks up at the top of a piece: its height over the eye for each block across.
    const slopeTo = (px, pz, y) => (y - eye.y) / Math.max(1, Math.hypot(middle(px) - eye.x, middle(pz) - eye.z));
    // Which way the bot faces, across: a piece is on screen when its direction is within half the screen's width.
    const facing = screen && Math.hypot(screen.ahead.x, screen.ahead.z) > 0.2 ? Math.atan2(screen.ahead.z, screen.ahead.x) : null;
    const halfWidth = screen ? (screen.widthDegrees / 2) * Math.PI / 180 : Math.PI;
    const onScreen = (px, pz) => {
        if (facing === null) return !screen;
        let turn = Math.atan2(middle(pz) - eye.z, middle(px) - eye.x) - facing;
        while (turn > Math.PI) turn -= 2 * Math.PI;
        while (turn < -Math.PI) turn += 2 * Math.PI;
        return Math.abs(turn) <= halfWidth;
    };

    const seen = [];
    for (let dx = -reach; dx <= reach; dx++) {
        for (let dz = -reach; dz <= reach; dz++) {
            const steps = Math.max(Math.abs(dx), Math.abs(dz));
            if (steps < 1 || Math.hypot(dx, dz) > reach || !onScreen(ex + dx, ez + dz)) continue;
            const there = ground(ex + dx, ez + dz);
            if (!there) continue;
            const slope = slopeTo(ex + dx, ez + dz, there.y);
            let clear = true;
            for (let step = 1; step < steps && clear; step++) {
                const px = ex + Math.round(dx * step / steps), pz = ez + Math.round(dz * step / steps);
                const between = ground(px, pz);
                if (between && slopeTo(px, pz, between.y) > slope + CLEARS) clear = false;
            }
            if (clear) seen.push({ tx: ex + dx, tz: ez + dz, y: there.y, wet: there.wet });
        }
    }
    return seen;
}

/**
 * Makes the far view of a bot: called with the corridor map, it writes in each piece of land the bot sees
 * from where it stands, as a survey made from far off.
 * @param {object} bot
 * @param {object} options
 * @param {() => object|null} options.getPerception - for the screen the bot faces now
 * @param {number} [options.range]
 * @returns {(bot: object, map: object) => void}
 */
export function farView(bot, { getPerception, range = RANGE } = {}) {
    const kindOf = groundKinds(name => bot.registry?.blocksByName?.[name]?.boundingBox === 'block');
    const at = new Vec3(0, 0, 0);
    const nameAt = (x, y, z) => { at.x = x; at.y = y; at.z = z; return bot.blockAt(at, false)?.name ?? null; };
    // The ground of a piece: the highest ground or water in the column at its middle. Found from the top of
    // the world down, a few blocks at a time and then block by block, and on down through any tree.
    const readGround = (px, pz) => {
        const x = px * PIECE + PIECE / 2, z = pz * PIECE + PIECE / 2;
        if (nameAt(x, TOP, z) === null) return null;
        let y = TOP;
        while (y > DEEPEST && (nameAt(x, y, z) ?? 'air') === 'air') y -= COARSE;
        if (y <= DEEPEST) return null;
        y = Math.min(TOP, y + COARSE - 1);
        for (let down = 0; down < COARSE + UNDER_TREES && y > DEEPEST; down++, y--) {
            const kind = kindOf(nameAt(x, y, z) ?? 'air');
            if (kind === GROUND) return { y: y + 1, wet: 0 };
            if (kind === WET || kind === MOLTEN) return { y, wet: kind === WET ? 1 : 0 };
        }
        return null;
    };
    // A piece's ground is read once and kept for a while: the far view is asked for many times a minute as
    // the bot walks, and the shape of the land doesn't change under it.
    const grounds = new Map();
    const groundAt = (px, pz) => {
        const key = px * 65536 + pz, kept = grounds.get(key), now = Date.now();
        if (kept && now - kept.at < GROUND_KEPT_MS) return kept.ground;
        const ground = readGround(px, pz);
        if (grounds.size >= GROUNDS_KEPT) grounds.clear();
        if (ground) grounds.set(key, { at: now, ground });
        return ground;
    };
    return (b, map) => {
        const position = b.entity?.position;
        if (!position) return;
        const eye = { x: position.x, y: position.y + (b.entity.eyeHeight ?? EYE), z: position.z };
        const screen = getPerception()?.screenNow?.() ?? null;
        for (const piece of skylineFrom({ eye, groundAt, screen, range })) map.survey(piece.tx, piece.tz, { far: true, y: piece.y, wet: piece.wet });
    };
}
