// SPDX-License-Identifier: CC0-1.0
// Finds cave routes in a box of blocks taken from a world: the open cave floors a player can walk between
// without digging or placing, and the two floors of each cave system that are farthest apart. For choosing the
// underground routes of the routing head-to-head (tests/live/cave_scout.js), in either edition's land.
//
// It reads a dump, never the game: a box, and for each cell whether it is open, solid, water or lava.

export const OPEN = 0, SOLID = 1, WATER = 2, LAVA = 3, UNKNOWN = 4;

// What grows in a cave and takes up a cell without closing the way: a walker goes through it, over it or
// breaks it with a hand. Without these a lush cave reads as many small ones, cut apart by its own plants.
const GROWTH = /vine|moss_carpet|dripleaf|glow_lichen|spore_blossom|pointed_dripstone/;

/** What a block is to a walker, from its name and whether it has a full collision box. */
export function kindOf(name, boundingBox) {
    if (!name) return UNKNOWN;
    if (/lava/.test(name)) return LAVA;
    if (/water|kelp|seagrass|bubble_column/.test(name)) return WATER;
    return boundingBox === 'block' && !GROWTH.test(name) ? SOLID : OPEN;
}

/**
 * A box of cells and what each is.
 * @param {number[]} box - [x0, y0, z0, x1, y1, z1], both corners inside
 * @param {Uint8Array} kinds - one kind per cell, x fastest, then z, then y
 */
export function grid(box, kinds) {
    const [x0, y0, z0, x1, y1, z1] = box;
    const sx = x1 - x0 + 1, sy = y1 - y0 + 1, sz = z1 - z0 + 1;
    const inside = (x, y, z) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1;
    const index = (x, y, z) => ((y - y0) * sz + (z - z0)) * sx + (x - x0);
    const at = (x, y, z) => inside(x, y, z) ? kinds[index(x, y, z)] : UNKNOWN;
    return { box, kinds, sx, sy, sz, inside, index, at, cell: i => [x0 + i % sx, y0 + Math.floor(i / (sx * sz)), z0 + Math.floor(i / sx) % sz] };
}

/**
 * Whether a player can stand with their feet in a cell: two open cells over something solid. A floor next to
 * lava is left out, so that no route starts or ends beside it.
 */
export function standable(g, x, y, z) {
    if (g.at(x, y, z) !== OPEN || g.at(x, y + 1, z) !== OPEN || g.at(x, y - 1, z) !== SOLID) return false;
    for (const [dx, dz] of SIDES) if (g.at(x + dx, y, z + dz) === LAVA || g.at(x + dx, y - 1, z + dz) === LAVA) return false;
    return true;
}

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * The floors a walker reaches from a floor both ways, there and back: a step to the side on the level, or one
 * block up or down with room overhead to jump. Longer drops are left out, since they can't be walked back up.
 */
function* steps(g, x, y, z) {
    for (const [dx, dz] of SIDES) {
        const nx = x + dx, nz = z + dz;
        if (standable(g, nx, y, nz)) yield [nx, y, nz];
        else if (standable(g, nx, y + 1, nz) && g.at(x, y + 2, z) === OPEN) yield [nx, y + 1, nz];
        else if (standable(g, nx, y - 1, nz) && g.at(nx, y + 1, nz) === OPEN) yield [nx, y - 1, nz];
    }
}

/** Every floor reached from `start` by walking, with how many steps away each is. */
function walkFrom(g, start) {
    const stepsTo = new Int32Array(g.kinds.length).fill(-1);
    const queue = [g.index(...start)];
    stepsTo[queue[0]] = 0;
    for (let head = 0; head < queue.length; head++) {
        const i = queue[head];
        for (const next of steps(g, ...g.cell(i))) {
            const n = g.index(...next);
            if (stepsTo[n] >= 0) continue;
            stepsTo[n] = stepsTo[i] + 1;
            queue.push(n);
        }
    }
    return { floors: queue, steps: stepsTo, farthest: queue.at(-1) };
}

const AROUND = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/**
 * Every floor in the open space joined to `start`'s, with how many cells of open space away each is: the
 * floors of one cave, whether or not a walk joins them. Between two of them the way is open, but may ask for
 * a drop, a climb or a few blocks placed.
 */
function airFrom(g, start, wanted) {
    const stepsTo = new Int32Array(g.kinds.length).fill(-1);
    const queue = [g.index(...start)], floors = [];
    stepsTo[queue[0]] = 0;
    for (let head = 0; head < queue.length; head++) {
        const i = queue[head], [x, y, z] = g.cell(i);
        if (standable(g, x, y, z)) floors.push(i);
        for (const [dx, dy, dz] of AROUND) {
            const nx = x + dx, ny = y + dy, nz = z + dz;
            if (g.at(nx, ny, nz) !== OPEN || !wanted(nx, ny, nz)) continue;
            const n = g.index(nx, ny, nz);
            if (stepsTo[n] >= 0) continue;
            stepsTo[n] = stepsTo[i] + 1;
            queue.push(n);
        }
    }
    return { floors, steps: stepsTo, farthest: floors.at(-1) };
}

/**
 * The cave systems of a box, largest first, each with its two floors farthest apart (found by going out twice:
 * to the farthest floor from any floor, then to the farthest from that one), its deepest floor and its extent.
 * @param {object} g - from grid()
 * @param {object} [options]
 * @param {'walk'|'air'} [options.joined] - what makes floors one system: a walk between them both ways with
 *   nothing dug or placed ('walk'), or open space between them ('air', the looser: one cave, as a player
 *   with a pickaxe and a few blocks goes through it)
 * @param {number} [options.minFloors] - systems with fewer floors are left out
 * @param {(x: number, y: number, z: number) => boolean} [options.wanted] - the cells to count, all if left out
 * @returns {{ floors: number, from: number[], to: number[], steps: number, across: number, deepest: number[], extent: number[] }[]}
 *   `from` and `to` are feet cells; `steps` is how far apart they are on the way that joins them and `across`
 *   the straight distance on the level
 */
export function caveSystems(g, { joined = 'walk', minFloors = 200, wanted = () => true } = {}) {
    const seen = new Uint8Array(g.kinds.length);
    const systems = [];
    const [x0, y0, z0, x1, y1, z1] = g.box;
    const spread = joined === 'air' ? start => airFrom(g, start, wanted) : start => walkFrom(g, start);
    for (let y = y0 + 1; y < y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const i = g.index(x, y, z);
        if (seen[i] || !standable(g, x, y, z) || !wanted(x, y, z)) continue;
        const first = spread([x, y, z]);
        for (const cell of first.floors) seen[cell] = 1;
        if (first.floors.length < minFloors) continue;
        const from = g.cell(first.farthest);
        const second = spread(from);
        const to = g.cell(second.farthest);
        let deepest = from;
        const extent = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
        for (const cell of first.floors) {
            const p = g.cell(cell);
            if (p[1] < deepest[1]) deepest = p;
            for (let axis = 0; axis < 3; axis++) { extent[axis] = Math.min(extent[axis], p[axis]); extent[axis + 3] = Math.max(extent[axis + 3], p[axis]); }
        }
        systems.push({ floors: first.floors.length, from, to, steps: second.steps[second.farthest], across: Math.round(Math.hypot(to[0] - from[0], to[2] - from[2])), deepest, extent });
    }
    return systems.sort((a, b) => b.floors - a.floors);
}

/**
 * How far apart two floors are through open space, or -1 when none joins them.
 * @param {object} g - from grid()
 * @param {number[]} from - feet cell
 * @param {number[]} to - feet cell
 */
export function airBetween(g, from, to, wanted = () => true) {
    if (g.at(...from) !== OPEN || g.at(...to) !== OPEN) return -1;
    return airFrom(g, from, wanted).steps[g.index(...to)];
}

/**
 * How many steps a walk between two floors takes, or -1 when no walk joins them.
 * @param {object} g - from grid()
 * @param {number[]} from - feet cell
 * @param {number[]} to - feet cell
 */
export function walkBetween(g, from, to) {
    if (!standable(g, ...from) || !standable(g, ...to)) return -1;
    return walkFrom(g, from).steps[g.index(...to)];
}

/**
 * How far the deepest drop within a few blocks of a floor goes: the open cells under any open cell at the
 * floor's height. A ledge on the rim of a chasm has a deep one; a route that starts there starts with the
 * chasm, whatever the rest of it is like.
 */
export function dropNear(g, [x, y, z], reach = 4) {
    let deepest = 0;
    for (let dx = -reach; dx <= reach; dx++) for (let dz = -reach; dz <= reach; dz++) {
        if (g.at(x + dx, y, z + dz) !== OPEN) continue;
        let drop = 0;
        while (drop < 64 && g.at(x + dx, y - 1 - drop, z + dz) === OPEN) drop++;
        deepest = Math.max(deepest, drop);
    }
    return deepest;
}

/**
 * Route ends that two editions' boxes share: pairs of floors both have, each pair joined in both by open
 * space, so that one route with the same ends runs through a cave on either edition. The editions make a
 * seed's big caves alike and its smaller ones each their own way, so the way between the ends differs.
 *
 * Open space alone joins a ledge to the far side of a chasm, so each end must also be a floor worth the name on
 * both editions: one of many floors joined by walking, with no deep drop beside it. The ends with the
 * shallowest drops near them come first, and among those the shortest ways. One floor stands for each
 * 16-block cube of floors, to keep the pairs to a number worth reading.
 * @param {object} a - from grid(), one edition's box
 * @param {object} b - the other's, of the same box
 * @param {object} [options]
 * @param {number[]} [options.across] - the least and most the ends may be apart on the level
 * @param {number} [options.rise] - the most one end may be above the other
 * @param {number} [options.minFloors] - the fewest floors joined to each end by walking, on each edition
 * @param {number} [options.maxDrop] - the deepest drop allowed near an end, on either edition
 * @param {(x: number, y: number, z: number) => boolean} [options.wanted] - the cells to count, all if left out
 * @returns {{ from: number[], to: number[], across: number, rise: number, steps: number[], floors: number[], drops: number[] }[]}
 *   feet cells; how far apart they are through open space in `a` and in `b`; the floors joined by walking to
 *   `from` in `a` and `b` and to `to` in `a` and `b`; and the deepest drops near them, in the same order
 */
export function sharedRoutes(a, b, { across = [180, 240], rise = 16, minFloors = 600, maxDrop = 3, wanted = () => true } = {}) {
    if (a.box.join() !== b.box.join()) throw new Error('The two dumps are of different boxes');
    const [x0, y0, z0, x1, y1, z1] = a.box;
    // The floors joined to each floor by walking, counted once for each system and edition.
    const sizes = [a, b].map(g => {
        const size = new Int32Array(g.kinds.length);
        return (x, y, z) => {
            const i = g.index(x, y, z);
            if (!size[i]) { const { floors } = walkFrom(g, [x, y, z]); for (const cell of floors) size[cell] = floors.length; }
            return size[i];
        };
    });
    const ends = new Map();
    for (let y = y0 + 1; y < y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const cube = `${x >> 4},${y >> 4},${z >> 4}`;
        if (ends.has(cube) || !wanted(x, y, z) || !standable(a, x, y, z) || !standable(b, x, y, z)) continue;
        const floors = [sizes[0](x, y, z), sizes[1](x, y, z)], drops = [dropNear(a, [x, y, z]), dropNear(b, [x, y, z])];
        if (Math.min(...floors) >= minFloors && Math.max(...drops) <= maxDrop) ends.set(cube, { at: [x, y, z], floors, drops });
    }
    const list = [...ends.values()], routes = [];
    for (const [i, from] of list.entries()) {
        const near = list.slice(i + 1).filter(({ at }) => {
            const apart = Math.hypot(at[0] - from.at[0], at[2] - from.at[2]);
            return apart >= across[0] && apart <= across[1] && Math.abs(at[1] - from.at[1]) <= rise;
        });
        if (!near.length) continue;
        const inA = airFrom(a, from.at, wanted).steps, inB = airFrom(b, from.at, wanted).steps;
        for (const to of near) {
            const steps = [inA[a.index(...to.at)], inB[b.index(...to.at)]];
            if (steps[0] < 0 || steps[1] < 0) continue;
            routes.push({ from: from.at, to: to.at, across: Math.round(Math.hypot(to.at[0] - from.at[0], to.at[2] - from.at[2])), rise: to.at[1] - from.at[1],
                steps, floors: [...from.floors, ...to.floors], drops: [...from.drops, ...to.drops] });
        }
    }
    return routes.sort((p, q) => Math.max(...p.drops) - Math.max(...q.drops) || Math.max(...p.steps) - Math.max(...q.steps));
}

/**
 * How alike two dumps of the same box are: of the cells either has open, the share both have open, for the
 * whole box and for each band of 16 blocks of height. 1 is the same caves; near 0 is different ones.
 */
export function likeness(a, b) {
    if (a.box.join() !== b.box.join()) throw new Error('The two dumps are of different boxes');
    const bands = new Map();
    const tally = { both: 0, either: 0, same: 0, cells: 0 };
    for (let i = 0; i < a.kinds.length; i++) {
        const ka = a.kinds[i], kb = b.kinds[i];
        if (ka === UNKNOWN || kb === UNKNOWN) continue;
        const y = a.cell(i)[1], band = Math.floor(y / 16) * 16;
        const t = bands.get(band) ?? bands.set(band, { both: 0, either: 0, same: 0, cells: 0 }).get(band);
        for (const count of [tally, t]) {
            count.cells++;
            if (ka === kb) count.same++;
            if (ka !== SOLID || kb !== SOLID) count.either++;
            if (ka !== SOLID && kb !== SOLID) count.both++;
        }
    }
    const share = t => ({ openInBoth: t.either ? t.both / t.either : 1, sameKind: t.cells ? t.same / t.cells : 1, cells: t.cells });
    return { ...share(tally), bands: [...bands].sort((p, q) => p[0] - q[0]).map(([y, t]) => ({ y, ...share(t) })) };
}
