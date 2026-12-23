// SPDX-License-Identifier: CC0-1.0
// Icicles and light: which hanging icicles a light brings down, and where they land.
//
// An icicle hangs under an ice cave's roof, up to four blocks long. The piece that holds to the roof stays whatever
// the light. Every piece under it breaks off once the block light in its own cell is 5 or more: a torch's, a
// lantern's, lava's (the sky's light doesn't count). It goes at a random moment, a minute or two after it was
// lit on average, and takes every piece under it along. The tip that lands hurts whoever is under it by 6 for
// each block it fell past the first, so from five blocks up it kills a player with no armor.
//
// So a light set down in an ice cave is a trap laid for whoever walks there for the next few minutes, the bot
// first. This file works out what a light would bring down and where it lands. Fair legs price the ground
// under a lit icicle with it, so a walk goes round; src/agent/library/icicles.js asks it for the bot's own
// lights.
//
// Light is worked out from where the light stands, not read from the world: the client's light doesn't follow
// a block set down after its chunk came. It spreads as the game spreads it: one less each block, through air,
// water, ice and glass alike, and not at all into a block that lets no light through, so it goes round a wall
// and not through it. A cell the bot hasn't seen lets light through here, so what the bot doesn't know never
// hides an icicle from a torch.
//
// Pure: no game, no bot. The callers hand in what the bot knows.

/** The block light at which a hanging icicle's piece breaks off. */
export const MELT_LIGHT = 5;
/** How far down under a tip the fall is followed, in blocks: past this the bot can't have seen the roof anyway. */
const FALL_DEPTH = 32;

const STEPS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const key = (x, y, z) => `${x},${y},${z}`;

/**
 * Where a light reaches with `least` or more, and how strong it is there.
 *
 * @param {{x: number, y: number, z: number}} source - the cell the light stands in
 * @param {number} level - the light it gives (a torch 14)
 * @param {(x: number, y: number, z: number) => number} opacityAt - how much light a cell takes out, 0 to 15
 *   (0 for air and for a cell not seen, 1 for water, 15 for stone): a step into a cell costs that, and 1 at
 *   the least
 * @param {number} [least] - the weakest light worth following
 * @returns {Map<string, number>} light by cell, keyed "x,y,z"
 */
export function lightFrom(source, level, opacityAt, least = MELT_LIGHT) {
    const lit = new Map();
    const start = { x: Math.floor(source.x), y: Math.floor(source.y), z: Math.floor(source.z) };
    if (!(level >= least)) return lit;
    lit.set(key(start.x, start.y, start.z), level);
    // light falls by one a step at least, so cells come off the queue strongest first as long as each level's
    // cells are taken in turn
    let ring = [start];
    while (ring.length) {
        const next = [];
        for (const cell of ring) {
            const here = lit.get(key(cell.x, cell.y, cell.z));
            for (const [dx, dy, dz] of STEPS) {
                const x = cell.x + dx, y = cell.y + dy, z = cell.z + dz;
                const light = here - Math.max(1, opacityAt(x, y, z) || 0);
                if (light < least || light <= (lit.get(key(x, y, z)) ?? -1)) continue;
                lit.set(key(x, y, z), light);
                next.push({ x, y, z });
            }
        }
        ring = next;
    }
    return lit;
}

/**
 * What the callers know of the world, as this file asks it.
 * @typedef {object} IcicleWorld
 * @property {(x: number, y: number, z: number) => boolean} hangsAt - a hanging icicle's piece is in this cell,
 *   as far as the bot has seen
 * @property {(x: number, y: number, z: number) => number} opacityAt - see lightFrom
 * @property {(x: number, y: number, z: number) => boolean|null} [holdsAt] - whether the piece in this cell holds to
 *   the roof whatever the light, where the block itself says so (the edition seam's holdsToRoof); null where it
 *   doesn't, or isn't known
 * @property {(x: number, y: number, z: number) => boolean} [openAt] - a cell a falling icicle passes through
 *   (air, or not seen)
 */

/** Whether a hanging piece is one that can break off: every piece but the one that holds to the roof. */
export function canFall(world, x, y, z) {
    if (!world.hangsAt(x, y, z)) return false;
    const holds = world.holdsAt?.(x, y, z) ?? null;
    return holds === null ? world.hangsAt(x, y + 1, z) : !holds;
}

/**
 * The hanging icicle pieces a light would bring down: those it lights to MELT_LIGHT or more that are not
 * against the roof.
 *
 * @param {{x: number, y: number, z: number}} source - the cell the light stands in, or would
 * @param {number} level - the light it gives
 * @param {Array<{x: number, y: number, z: number}>} icicles - the icicle blocks the bot has seen near it
 * @param {IcicleWorld} world
 * @returns {Array<{x: number, y: number, z: number, light: number}>} nearest the light first
 */
export function broughtDown(source, level, icicles, world) {
    const at = { x: Math.floor(source.x), y: Math.floor(source.y), z: Math.floor(source.z) };
    const reach = level - MELT_LIGHT;
    const steps = cell => Math.abs(cell.x - at.x) + Math.abs(cell.y - at.y) + Math.abs(cell.z - at.z);
    // light never reaches farther than a walk along the grid, so most lights and most icicles end here
    const near = (icicles ?? []).filter(cell => steps(cell) <= reach && canFall(world, cell.x, cell.y, cell.z));
    if (!near.length) return [];
    const lit = lightFrom(at, level, world.opacityAt);
    return near.map(cell => ({ x: cell.x, y: cell.y, z: cell.z, light: lit.get(key(cell.x, cell.y, cell.z)) ?? 0 }))
        .filter(cell => cell.light >= MELT_LIGHT)
        .sort((a, b) => steps(a) - steps(b));
}

/**
 * The cells a piece that breaks off falls through, from under the icicle's tip down to where it lands: where a
 * body under it is hit.
 *
 * @param {{x: number, y: number, z: number}} piece - a hanging piece
 * @param {IcicleWorld} world - with openAt
 * @returns {Array<{x: number, y: number, z: number}>} top first; none when the tip rests on something
 */
export function cellsUnder(piece, world) {
    let y = piece.y;
    while (world.hangsAt(piece.x, y - 1, piece.z)) y--;
    const cells = [];
    for (let down = 1; down <= FALL_DEPTH && world.openAt(piece.x, y - down, piece.z); down++) cells.push({ x: piece.x, y: y - down, z: piece.z });
    return cells;
}
