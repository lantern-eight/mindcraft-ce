// SPDX-License-Identifier: CC0-1.0
// Is this animal fenced in?
//
// A cow in a pen is someone's; a cow on a hillside is the world's. A player tells them apart at a glance: the
// one stands behind a fence. This does the same from what the bot knows of the cells round the animal (the
// reader it is handed; under fair play that is what the bot sees and remembers, never the raw world).
//
// It walks outward from the animal's cell the way the animal could: level, up a step of one block, down a
// drop, through water. An animal is penned when that walk stays small and something built holds it in:
//   - a fence, a wall or a fence gate, which no animal steps onto, being a block and a half high;
//   - or any block that isn't natural ground, stacked too high to jump (a barn's planks).
// A hollow of natural ground the animal can't climb out of is no pen: nobody put it there. A paddock too big to
// walk through here is open country.
//
// A cell the bot knows nothing of is neither: the walk doesn't go on through it, and it holds nothing in. What
// decides is which there is more of round the walk's edge: built blocks, or cells the bot hasn't seen. So an
// animal behind a fence the bot sees most of is penned; one on open ground whose far side is out of sight is
// not, nor one beside a wall with the rest of what is round it unseen. A pen seen from too far to tell reads as
// open country until the bot comes nearer, and the guard on the hit itself asks again.
import { isCanopy, isEmpty, isNaturalTerrain, isTrunk } from '../library/natural_blocks.js';

const MAX_CELLS = 256;  // the cells an animal can stand on in a pen: 16 by 16
const MAX_REACH = 16;   // how far from the animal the walk goes, in blocks
const MAX_DROP = 3;     // a drop an animal takes
const KEPT_MS = 5000;   // how long an answer for one mob is kept
const MAX_KEPT = 256;

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const WATER = new Set(['water', 'bubble_column', 'seagrass', 'tall_seagrass', 'kelp', 'kelp_plant']);

/** Too high for an animal to step or jump onto: a block and a half. */
const isTall = name => name.endsWith('_fence') || name.endsWith('_fence_gate') || name.endsWith('_wall');
/** Something a player put there: not the ground, not a tree. */
const isMade = name => !isEmpty(name) && !WATER.has(name) && !isNaturalTerrain(name) && !isTrunk(name) && !isCanopy(name);

/**
 * @param {(x: number, y: number, z: number) => ({name: string, solid: boolean}|null)} read - what the bot knows
 *   at a cell: the block's Java name and whether it stops a body, or null when it knows nothing there
 * @param {{x: number, y: number, z: number}} position - where the animal stands
 * @returns {boolean} true when the animal can't walk out, and something built is what holds it in
 */
export function isPenned(read, position) {
    // The animal stands in its cell whether or not the bot has seen into that cell: the walk starts there.
    const start = [Math.floor(position.x), Math.floor(position.y + 0.01), Math.floor(position.z)];
    const key = (x, y, z) => `${x},${y},${z}`;
    const seen = new Set([key(...start)]);
    const queue = [start];
    let built = 0, unseen = 0; // the steps out of the walk that something built stops, and that lead where the bot hasn't seen
    // What stands in a cell, as the walk needs it: 'open' to stand or swim in, 'block' in the way, or 'unknown'.
    const at = (x, y, z) => {
        const cell = read(x, y, z);
        if (!cell) return { kind: 'unknown' };
        if (cell.solid && !WATER.has(cell.name)) return { kind: 'block', name: cell.name };
        return { kind: 'open', name: cell.name };
    };
    // Whether a block holding the animal in is something built: that is what makes the place a pen.
    const isBuilt = cell => isTall(cell.name) || isMade(cell.name);

    for (let i = 0; i < queue.length; i++) {
        const [x, y, z] = queue[i];
        for (const [dx, dz] of SIDES) {
            const nx = x + dx, nz = z + dz;
            const level = at(nx, y, nz);
            let to = null;
            if (level.kind === 'unknown') { unseen++; continue; }
            if (level.kind === 'block') {
                // Up a step of one block, onto anything an animal can stand on, with room over its own head.
                const over = at(nx, y + 1, nz);
                if (over.kind === 'open' && !isTall(level.name) && at(x, y + 1, z).kind === 'open') to = [nx, y + 1, nz];
                else if (isBuilt(level) || (over.kind === 'block' && isBuilt(over))) built++;
            } else {
                // Level, or down a drop to the first thing to stand on; water holds an animal up.
                for (let down = 0; down <= MAX_DROP && !to; down++) {
                    const under = at(nx, y - down - 1, nz);
                    if (under.kind === 'unknown') { unseen++; break; }
                    if (under.kind === 'block' || WATER.has(under.name) || WATER.has(at(nx, y - down, nz).name)) to = [nx, y - down, nz];
                }
            }
            if (!to || seen.has(key(...to))) continue;
            if (Math.abs(to[0] - start[0]) > MAX_REACH || Math.abs(to[2] - start[2]) > MAX_REACH) return false;
            seen.add(key(...to));
            queue.push(to);
            if (queue.length > MAX_CELLS) return false;
        }
    }
    return built > 0 && built >= unseen;
}

/**
 * Answers for mobs, each kept a few seconds while the mob stays in its cell: the walk reads a few hundred cells,
 * and a reflex asks about every animal near, several times a second.
 * @param {object} options
 * @param {(x: number, y: number, z: number) => ({name: string, solid: boolean}|null)} options.read
 * @param {() => number} [options.now]
 * @returns {{penned: (entity: {id: number, position: {x: number, y: number, z: number}}) => boolean}}
 */
export function createPenJudge({ read, now = Date.now }) {
    const kept = new Map(); // mob id -> { cell, at, penned }
    return {
        penned(entity) {
            const p = entity?.position;
            if (!p) return false;
            const cell = `${Math.floor(p.x)},${Math.floor(p.y + 0.01)},${Math.floor(p.z)}`;
            const t = now(), last = kept.get(entity.id);
            if (last && last.cell === cell && t - last.at < KEPT_MS) return last.penned;
            if (kept.size >= MAX_KEPT) kept.clear();
            const penned = isPenned(read, p);
            kept.set(entity.id, { cell, at: t, penned });
            return penned;
        },
    };
}
