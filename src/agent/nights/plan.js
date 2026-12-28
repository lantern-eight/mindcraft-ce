// SPDX-License-Identifier: CC0-1.0
// Where and how the bot makes itself safe for the night: plain code over what is known of the cells around it.
//
// Three ways, each of them closed all round when it is done, one cell wide and two high:
//   - a pocket in a hillside: two cells dug into a wall the bot stands before, and the two it stood in filled;
//   - a pit: three cells dug down beside the bot, seen from its rim one after another, and a block over it once the bot is
//     in. Three, so that the block over it lies level with the ground, between blocks to hold it;
//   - walls: blocks from the bag round and over the spot where the bot stands, where the ground can't be dug.
// A pocket or a hole the bot stands in already, one body wide, only has what is open of it filled: a side, or the top.
// What it seals with it takes from its bag and from its own digging, so a bot with nothing can make the first two.
//
// A cell is read as one of: `open` (a body fits: air, grass), `solid` (a whole block), `falling` (sand, gravel: a wall,
// but no roof), `fluid`, `other` (a slab, a fence, fire), or `unknown`, never seen. Inside the ground most are unknown.
// They are counted on to be ground here, and looked at one by one as they are dug (shelter.js): a plan is only where to begin.

export const DIRECTIONS = [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }];
const NAMES = ['east', 'west', 'south', 'north'];
/** The longest one block may take to dig: stone by hand is seven and a half seconds. */
export const DIG_LIMIT_MS = 8000;
/** How far from the bot a spot may be. */
export const REACH = 6;
// The most cells that may be open round a spot for it to count as a pocket: two sides and the top.
const GAPS = 5;
// What the parts of the work take, about, in milliseconds.
const WALK_MS = 250, PLACE_MS = 800, CLIMB_IN_MS = 1500;

const plus = (cell, d, up = 0) => ({ x: cell.x + d.x, y: cell.y + up, z: cell.z + d.z });
const up = (cell, n) => ({ x: cell.x, y: cell.y + n, z: cell.z });
const sidesOf = cell => DIRECTIONS.map(d => plus(cell, d));
const isWall = kind => kind === 'solid' || kind === 'falling';
/** Whether a cell can be ground, as far as is known: a wall, or one never seen. */
const maybeWall = kind => isWall(kind) || kind === 'unknown';
const canDig = cell => cell.kind === 'solid' && cell.free && cell.ms <= DIG_LIMIT_MS;

/** Whether a body can stand in this cell: it and the one over it open, on something whole. */
export const standsAt = (at, feet) => at(feet).kind === 'open' && at(up(feet, 1)).kind === 'open' && isWall(at(up(feet, -1)).kind);

/** The cells that must be walls round a body with its feet in `feet`: four beside the feet, four beside the head. */
export const wallsRound = feet => [...sidesOf(feet), ...sidesOf(up(feet, 1))];

/**
 * A pocket dug into the hillside that stands `d` of a spot, or null.
 * @param {(cell: object) => {kind: string, free?: boolean, ms?: number, gives?: boolean}} at - what is known of a cell:
 *   for a solid one, whether it may be dug, how long that takes, and whether it gives a block to build with
 * @param {{x: number, y: number, z: number}} stand - the cell the bot would dig from
 * @param {{x: number, z: number}} d
 * @param {number} have - blocks to build with in the bag
 */
export function hillside(at, stand, d, have) {
    const low = plus(stand, d), high = up(low, 1);
    if (!canDig(at(low)) || !canDig(at(high)) || !maybeWall(at(up(low, -1)).kind)) return null;
    // Nothing that falls comes down when the upper cell is opened.
    if (!['solid', 'unknown'].includes(at(up(high, 1)).kind)) return null;
    for (const cell of [...sidesOf(low), ...sidesOf(high)]) {
        if (cell.x === stand.x && cell.z === stand.z) continue;
        if (!maybeWall(at(cell).kind)) return null;
    }
    if (have + [low, high].filter(cell => at(cell).gives).length < 2) return null;
    return { kind: 'hillside', stand, dig: [high, low], inside: low, seal: [stand, up(stand, 1)], ms: at(low).ms + at(high).ms + 2 * PLACE_MS + CLIMB_IN_MS };
}

/** A pit three deep, `d` of the spot it is dug from, or null. Handed what `hillside` is, and the bottom of the world. */
export function pit(at, stand, d, have, bottom = -Infinity) {
    const mouth = plus(stand, d);
    if (at(mouth).kind !== 'open' || at(up(mouth, 1)).kind !== 'open') return null;
    const hole = [up(mouth, -1), up(mouth, -2), up(mouth, -3)];
    if (hole[2].y <= bottom) return null;
    // One the bot had begun, and was driven off from, is gone on with: what is open from the top down is done.
    const begun = hole.findIndex(cell => at(cell).kind !== 'open'), dig = begun < 0 ? [] : hole.slice(begun);
    if (dig.length === 3 && !canDig(at(dig[0]))) return null;
    for (const cell of dig) if (at(cell).kind !== 'unknown' && !canDig(at(cell))) return null;
    if (!maybeWall(at(up(mouth, -4)).kind)) return null;
    // Water beside the hole runs in, and a cave beside it is a way in.
    if (hole.some(cell => sidesOf(cell).some(side => !maybeWall(at(side).kind)))) return null;
    if (have + dig.filter(cell => at(cell).gives).length < 1) return null;
    // Ground never seen is taken to dig like the ground over it.
    let last = 1000;
    const ms = dig.reduce((sum, cell) => sum + (last = at(cell).ms ?? last), 0);
    return { kind: 'pit', stand, dig, inside: hole[2], seal: [hole[0]], ms: ms + PLACE_MS + CLIMB_IN_MS };
}

/** Which ways a spot is open, in words: `east`, `north`, `overhead`. */
export function openSides(at, here) {
    const open = cell => at(cell).kind === 'open';
    const sides = NAMES.filter((_, i) => open(plus(here, DIRECTIONS[i])) || open(plus(here, DIRECTIONS[i], 1)));
    return open(up(here, 2)) ? [...sides, 'overhead'] : sides;
}

/**
 * What is open of the pocket or the hole the bot stands in, in the order it is filled: each side from the feet up, then
 * the top. Null when this is no such place: too much of it is open, or something is there that is neither a wall nor air.
 */
export function pocketGaps(at, here) {
    if (!standsAt(at, here)) return null;
    const round = [...DIRECTIONS.flatMap(d => [plus(here, d), plus(here, d, 1)]), up(here, 2)];
    if (!round.every(cell => at(cell).kind === 'open' || isWall(at(cell).kind))) return null;
    const gaps = round.filter(cell => at(cell).kind === 'open');
    return gaps.length && gaps.length <= GAPS ? gaps : null;
}

/** A pocket or a hole the bot stands in already, its own pit after a fight in it: what is open of it is filled. */
export function nook(at, here, have) {
    const gaps = pocketGaps(at, here), over = up(here, 2);
    if (!gaps || have < gaps.length) return null;
    // A block at the feet lies on the ground outside, and one over the head hangs from the rim.
    if (gaps.some(cell => cell.y === here.y && !isWall(at(up(cell, -1)).kind))) return null;
    const open = gaps.at(-1).y === over.y, rim = open ? sidesOf(over).find(cell => at(cell).kind === 'solid') : null;
    if (open && !rim) return null;
    // Out of it is the way it was open: beside, or else up on the rim.
    const out = gaps.find(cell => cell.y === here.y && standsAt(at, cell)) ?? (rim ? up(rim, 1) : here);
    return { kind: 'nook', stand: here, out, dig: [], inside: here, seal: gaps, ms: gaps.length * PLACE_MS };
}

/** Walls and a roof round the spot itself, in the order they go up, or null when the bag doesn't hold enough. */
export function walls(at, stand, have) {
    if (!standsAt(at, stand)) return null;
    const roof = up(stand, 2), place = [];
    // The side the roof hangs from goes up first, three high: a roof in the open has nothing else to hold on to.
    const roofed = at(roof).kind === 'solid';
    const holder = roofed ? null : DIRECTIONS.find(d => at(plus(stand, d, 2)).kind === 'solid')
        ?? DIRECTIONS.find(d => at(plus(stand, d, 2)).kind === 'open' && ['open', 'solid', 'falling'].includes(at(plus(stand, d, 1)).kind));
    if (!roofed && (!holder || at(roof).kind !== 'open')) return null;
    const order = holder ? [holder, ...DIRECTIONS.filter(d => d !== holder)] : DIRECTIONS;
    for (const d of order) {
        for (const height of [0, 1]) {
            const cell = plus(stand, d, height), kind = at(cell).kind;
            if (isWall(kind)) continue;
            if (kind !== 'open' || (height === 0 && !isWall(at(up(cell, -1)).kind))) return null;
            place.push(cell);
        }
        if (d !== holder) continue;
        if (at(plus(stand, d, 2)).kind !== 'solid') place.push(plus(stand, d, 2));
        place.push(roof);
    }
    if (place.length > have) return null;
    return { kind: 'walls', stand, dig: [], inside: stand, seal: place, ms: place.length * PLACE_MS };
}

const keyOf = cell => `${cell.x},${cell.y},${cell.z}`;

/**
 * The quickest way to make the bot safe near where it stands, or null when there is none.
 * @param {(cell: object) => object} at - as for `hillside`
 * @param {{x: number, y: number, z: number}} here - the cell the bot stands in
 * @param {object} options
 * @param {number} options.have - blocks to build with in the bag
 * @param {number} [options.bottom] - the lowest height of the world
 * @param {(plan: object) => boolean} [options.tried] - plans that came to nothing before
 */
export function choosePlan(at, here, { have, bottom, tried = () => false }) {
    const known = new Map();
    const read = cell => {
        const key = keyOf(cell);
        if (!known.has(key)) known.set(key, at(cell));
        return known.get(key);
    };
    const there = nook(read, here, have);
    if (there && !tried(there)) return there;
    let best = null;
    const weigh = (plan, away) => {
        if (!plan || tried(plan)) return;
        plan.ms += away * WALK_MS;
        if (!best || plan.ms < best.ms) best = plan;
    };
    for (let dx = -REACH; dx <= REACH; dx++) for (let dz = -REACH; dz <= REACH; dz++) for (let dy = -2; dy <= 2; dy++) {
        const stand = { x: here.x + dx, y: here.y + dy, z: here.z + dz };
        if (!standsAt(read, stand)) continue;
        const away = Math.hypot(dx, dz) + Math.abs(dy);
        for (const d of DIRECTIONS) {
            weigh(hillside(read, stand, d, have), away);
            weigh(pit(read, stand, d, have, bottom), away);
        }
    }
    return best ?? [walls(read, here, have)].find(plan => plan && !tried(plan)) ?? null;
}
