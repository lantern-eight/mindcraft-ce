// SPDX-License-Identifier: CC0-1.0
// Where a building ends, and what in it is the building's own.
//
//   extentFrom(start, kindAt, most)   the box round the building one of whose blocks is `start`
//   partsWithin(box, kindAt)          the spots in a box that belong to a building, and those nothing is known of
//   likely(unknown, bodyAt)           what is most likely in spots nobody can see, as in the floor under a wall
//   footing(unknown, known)           the same for the ground the outer walls stand in
//
// A person sees at once what is house and what is hill. Here it goes by what each block is (`kindAt`):
//
//   made   what no world makes by itself: planks, glass, bricks. The building is these, as far as they touch, corners too
//   hung   a torch, a sign, a ladder: it belongs to the wall it is on, and leads nowhere
//   way    a fence, a path, a field: it leads off to the next house, so it counts only inside the box of the rest
//   land   ground, stone, sand. Also what many a wall is built of, so inside the box the lie of it decides (partsWithin)
//   tree   a tree's trunk and leaves
//   open   air, water, grass
//   null   not known
//
// Paving, a flat layer on the ground with nothing over it, is a way too: a road of cobblestone would else join a village.
// Pure.
const AXES = ['x', 'y', 'z'];
const ROUND = [-1, 0, 1].flatMap(x => [-1, 0, 1].flatMap(y => [-1, 0, 1].map(z => ({ x, y, z })))).filter(({ x, y, z }) => x || y || z);
const FACES = ROUND.filter(({ x, y, z }) => Math.abs(x) + Math.abs(y) + Math.abs(z) === 1);
const ASIDE = FACES.filter(({ y }) => !y);
const NEAR = 2;     // blocks round the spot that was named, to find the building at

const keyOf = ({ x, y, z }) => `${x},${y},${z}`;
const plus = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
/** How long each side of a box is. */
export const sidesOf = ({ min, max }) => ({ x: max.x - min.x + 1, y: max.y - min.y + 1, z: max.z - min.z + 1 });
export const isIn = ({ min, max }, spot, by = 0) => AXES.every(axis => spot[axis] >= min[axis] - by && spot[axis] <= max[axis] + by);
/** Every spot of a box, from its lowest layer up. */
export function* spotsIn({ min, max }) {
    for (let y = min.y; y <= max.y; y++) for (let z = min.z; z <= max.z; z++) for (let x = min.x; x <= max.x; x++) yield { x, y, z };
}
const grow = (box, spot) => { for (const axis of AXES) { box.min[axis] = Math.min(box.min[axis], spot[axis]); box.max[axis] = Math.max(box.max[axis], spot[axis]); } };

/**
 * The box round a building.
 * @param {{x: number, y: number, z: number}} start - one of its blocks, or a spot right beside it
 * @param {(x: number, y: number, z: number) => string|null} kindAt - as above
 * @param {number} most - blocks: a side longer than this ends the search
 * @returns {{box?: {min: object, max: object}, tooLarge?: boolean, none?: boolean}} none: nothing made is there
 */
export function extentFrom(start, kindAt, most) {
    const kind = spot => kindAt(spot.x, spot.y, spot.z);
    const paved = new Map();
    const isPaving = spot => {
        const key = keyOf(spot);
        if (!paved.has(key)) {
            let over = 1;
            while (over <= most && !['made', 'hung'].includes(kindAt(spot.x, spot.y + over, spot.z))) over++;
            paved.set(key, over > most && kindAt(spot.x, spot.y - 1, spot.z) === 'land');
        }
        return paved.get(key);
    };
    // Whoever names a building may name the torch on it, or the grass at its foot.
    const near = [start, ...[...spotsIn({ min: plus(start, { x: -NEAR, y: -NEAR, z: -NEAR }), max: plus(start, { x: NEAR, y: NEAR, z: NEAR }) })]
        .sort((a, b) => far(a, start) - far(b, start))].filter(spot => kind(spot) === 'made');
    const first = near.find(spot => !isPaving(spot)) ?? near[0];
    if (!first) return { none: true };
    const isFlat = isPaving(first); // a floor or a square is what was meant, then
    const box = { min: { ...first }, max: { ...first } }, seen = new Set([keyOf(first)]), next = [first], hung = [];
    while (next.length) {
        const spot = next.pop();
        for (const step of ROUND) {
            const other = plus(spot, step), key = keyOf(other);
            if (seen.has(key)) continue;
            const is = kind(other);
            if (is === 'hung' && FACES.includes(step)) { seen.add(key); hung.push(other); }
            if (is !== 'made' || (!isFlat && isPaving(other))) continue;
            seen.add(key);
            next.push(other);
            grow(box, other);
            if (Object.values(sidesOf(box)).some(side => side > most)) return { box, tooLarge: true };
        }
    }
    for (const spot of hung) if (isIn(box, spot, 1)) grow(box, spot);
    return Object.values(sidesOf(box)).some(side => side > most) ? { box, tooLarge: true } : { box };
}
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * What in a box is the building. All that somebody made is. Land is where it doesn't lead out of the box on its own level: a
 * wall of sandstone ends at the corner, and a hillside goes on, also through spots in it that nobody sees.
 * @returns {{own: {x: number, y: number, z: number}[], unknown: {x: number, y: number, z: number}[], buried: Set<string>}} unknown:
 *   spots nothing is known of. buried: "x,y,z" of those among them that the land outside leads to: they are most likely land too
 */
export function partsWithin(box, kindAt) {
    const own = [], unknown = [], land = [];
    for (const spot of spotsIn(box)) {
        const is = kindAt(spot.x, spot.y, spot.z);
        if (is === null) unknown.push(spot);
        else if (is === 'land') land.push(spot);
        else if (is !== 'open' && is !== 'tree') own.push(spot);
    }
    const byKey = spots => new Map(spots.map(spot => [keyOf(spot), spot]));
    const floor = own.reduce((low, { y }) => Math.min(low, y), Infinity), left = byKey(land.filter(({ y }) => y >= floor)), hidden = byKey(unknown), buried = new Set();
    const leadsOut = kinds => spot => ASIDE.map(step => plus(spot, step)).some(other => !isIn(box, other) && kinds.includes(kindAt(other.x, other.y, other.z)));
    const next = [...[...left.values()].filter(leadsOut(['land', null])), ...unknown.filter(leadsOut(['land']))];
    while (next.length) {
        const spot = next.pop(), key = keyOf(spot);
        if (hidden.delete(key)) buried.add(key);
        else if (!left.delete(key)) continue;
        next.push(...ASIDE.map(step => keyOf(plus(spot, step))).map(beside => left.get(beside) ?? hidden.get(beside)).filter(Boolean));
    }
    return { own: [...own, ...left.values()], unknown, buried };
}

/**
 * What a person would say is in spots that nobody can see: the floor goes on under an inner wall, and a wall behind a chest. That
 * is where the same block stands at both ends of the row such a spot is in. A place as high as a player is a room for all
 * anyone knows, so there both have to be right beside it.
 * @param {{x: number, y: number, z: number}[]} unknown
 * @param {(spot: object) => string|null} bodyAt - the block that fills a spot of the building, or null
 * @returns {{spot: object, like: object}[]} like: where the block stands that it is taken to be the same as
 */
export function likely(unknown, bodyAt) {
    const open = new Map(unknown.map(spot => [keyOf(spot), spot])), taken = new Map();
    const like = spot => taken.get(keyOf(spot))?.like ?? spot;
    const endOf = (spot, step, isHigh) => {
        let end = plus(spot, step);
        while (!isHigh && open.has(keyOf(end))) end = plus(end, step);
        return open.has(keyOf(end)) ? null : like(end);
    };
    // What is settled above a spot may settle the spot, so once more until nothing does.
    for (let before = -1; before !== taken.size;) {
        before = taken.size;
        for (const [key, spot] of open) {
            const isHigh = [1, -1].some(y => open.has(keyOf(plus(spot, { x: 0, y, z: 0 }))));
            for (const [x, z] of [[1, 0], [0, 1]]) {
                const here = endOf(spot, { x, y: 0, z }, isHigh), there = endOf(spot, { x: -x, y: 0, z: -z }, isHigh);
                if (!here || !there || !bodyAt(here) || bodyAt(here) !== bodyAt(there)) continue;
                taken.set(key, { spot, like: here });
                open.delete(key);
                break;
            }
        }
    }
    return [...taken.values()];
}

/**
 * What the outer walls stand on, where the ground hides it: the floor goes on under them, of the block most of the walls' feet are
 * made of. Such a spot has a wall over it, the floor on one side and the ground on another. The floor also goes on under what
 * stands along such a wall, and a wall goes on down where it is in the ground, as at a corner in a hillside. An unseen spot
 * anywhere else may be a room for all anyone knows.
 * @param {{x: number, y: number, z: number}[]} unknown - without those that are settled
 * @param {object} known - each asked of a spot
 * @param {(spot: object) => string|null} known.bodyAt - the block that fills it, if it is the building's; a settled one too
 * @param {(spot: object) => boolean} known.isWhole - whether that block fills it from side to side
 * @param {(spot: object) => boolean} known.isOpen - whether one can stand in it
 * @param {(spot: object) => boolean} known.isGround - whether it is land, and not the building's
 * @returns {{spot: object, like: object}[]} as from likely
 */
export function footing(unknown, { bodyAt, isWhole, isOpen, isGround }) {
    const walls = new Map(), floors = new Map(), taken = new Map(), feet = new Map(); // what goes on down, what goes on sideways, and what walls stand on
    const hidden = new Set(unknown.map(keyOf)), roundOf = spot => ASIDE.map(step => plus(spot, step));
    const over = spot => plus(spot, { x: 0, y: 1, z: 0 }), above = spot => walls.get(keyOf(over(spot)))?.like ?? over(spot);
    const isWall = spot => walls.has(keyOf(spot)) || bodyAt(spot), isUnderWall = spot => hidden.has(keyOf(spot)) && bodyAt(above(spot));
    const isFloor = spot => bodyAt(spot) && isOpen(over(spot)) && !roundOf(spot).some(isOpen); // a chest or a furnace has the room beside it
    let open = unknown;
    /** Settles a spot, if what is round it says what it is. */
    const isSettled = spot => {
        const key = keyOf(spot), sides = roundOf(spot), up = above(spot);
        if (!bodyAt(up) || !isWhole(up)) return false;
        const isOuter = sides.some(isGround), isOnFoot = sides.some(side => taken.has(keyOf(side))), floor = sides.map(side => floors.get(keyOf(side))?.like ?? (isFloor(side) ? side : null)).filter(Boolean);
        if (isOuter && !isOnFoot && sides.filter(isWall).length > 1 && sides.every(side => isWall(side) || isGround(side) || isUnderWall(side))) walls.set(key, { spot, like: up });
        else if (!isOuter && floor.length > 1) floors.set(key, { spot, like: floor[0] });
        else if (isOnFoot || (isOuter && floor.length)) taken.set(key, spot);
        else return false;
        return true;
    };
    for (let before = -1; before !== open.length;) {
        before = open.length;
        open = open.filter(spot => !isSettled(spot));
    }
    for (const spot of taken.values()) { const up = above(spot), body = bodyAt(up); feet.set(body, [...(feet.get(body) ?? []), up]); }
    const [like] = [...feet.values()].sort((a, b) => b.length - a.length)[0] ?? [];
    return [...walls.values(), ...floors.values(), ...[...taken.values()].map(spot => ({ spot, like }))];
}
