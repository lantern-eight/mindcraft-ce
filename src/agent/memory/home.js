// SPDX-License-Identifier: CC0-1.0
// Where the bot lives, when it has saved no place as its home: worked out from what it set up itself and for itself.
//
// A player doesn't name their home, they have one: a chest, a furnace and a bed that stand together. Two of the three are
// enough, since a bed is often in the bag. Of several such spots it is the one the bot used last. One it has moved on from
// is an old camp and no home.
//
// Plain code over the store: what stands where (things.js), and whose work each block is (cells.js).
import { javaName } from '../edition/java_names.js';
import { HOMES } from '../points.js';

const TOGETHER = 24; // blocks: what stands this near is one spot, as places.js has it
const OLD_DAYS = 3;  // days in the game without using a spot, while the bot used things of its own elsewhere
const WALK_TO = ['chest', 'bed', 'furnace']; // which of a home's things its spot is, the first it has

const KINDS = ['container', 'bed'];
/** What a thing is to a home: 'chest', 'furnace' or 'bed', or null. */
function partOf({ name, kind }) {
    if (kind === 'bed') return 'bed';
    const block = javaName(name);
    if (/^(furnace|blast_furnace|smoker)$/.test(block)) return 'furnace';
    return /(^|_)chest$|^barrel$|shulker_box$/.test(block) && block !== 'ender_chest' ? 'chest' : null;
}

/** Whether the bot set a thing up itself, and for itself. Of one with two cells, either tells: it placed it by one of them. */
export const isOwn = (memory, { x, y, z, also = null }) => [{ x, y, z }, also].some(cell => {
    const tag = cell && memory.cells.tagOf(cell.x, cell.y, cell.z);
    return tag === 'placed' || (tag === 'kept' && memory.cells.ownerOf(cell.x, cell.y, cell.z) === null);
});

/** The things of some kinds (kinds.js) that the bot set up for itself, nearest first, each with its `distance`. */
export const ownThings = (memory, from, { kinds, limit = Infinity }) => memory.things.nearest(null, from, { kinds, limit: Infinity })
    .filter(thing => isOwn(memory, thing)).slice(0, limit);

/** When a thing was last used: set up, opened, or slept in. */
const usedOf = thing => thing.used ?? { at: thing.contents?.at ?? thing.firstSeen, day: null };
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * @param {object} memory - from openMemory
 * @returns {{x: number, y: number, z: number, has: string[], usedAt: number}|null} `has`: what of its own stands there
 */
export function workedOutHome(memory) {
    const own = ownThings(memory, { x: 0, y: 0, z: 0 }, { kinds: KINDS })
        .map(thing => ({ thing, part: partOf(thing), used: usedOf(thing) })).filter(({ part }) => part)
        .sort((a, b) => b.used.at - a.used.at);
    for (const last of own) {
        const about = own.filter(({ thing }) => apart(thing, last.thing) <= TOGETHER), has = WALK_TO.filter(part => about.some(one => one.part === part));
        if (has.length > 1) {
            const since = own[0].used.day !== null && last.used.day !== null ? own[0].used.day - last.used.day : 0;
            if (since >= OLD_DAYS) return null;
            const { x, y, z } = about.find(one => one.part === has[0]).thing;
            return { x, y, z, has, usedAt: last.used.at };
        }
        // It has made its bed somewhere else since.
        if (last.part === 'bed') return null;
    }
    return null;
}

/**
 * The place a name stands for: the one that has it, and for "home" or "base" with none, the other of the two, and then the
 * home worked out. As places.js gives a place; or null.
 */
export function placeCalled(memory, name) {
    const named = memory.places.byName(name);
    if (named || !HOMES.includes(String(name).trim().toLowerCase())) return named;
    for (const other of HOMES) {
        const place = memory.places.byName(other);
        if (place) return place;
    }
    const home = workedOutHome(memory);
    if (!home) return null;
    const { x, y, z } = home, spot = { x, y, z };
    return { kind: 'found', min: spot, max: spot, crumb: null, ...memory.places.at(spot), name: 'home', spot };
}
