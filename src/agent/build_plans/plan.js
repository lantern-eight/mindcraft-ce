// SPDX-License-Identifier: CC0-1.0
// A building as the model writes it down, and the blocks that makes.
//
//   readParts(text)               the parts, or what is wrong with them
//   cellsOf(parts, corner)        the block each spot gets, the later part winning where two meet
//   insideOf(cells)               the spots between a building's blocks that the plan says nothing of
//   undersideOf(cells)            its lowest blocks, the ones a foundation goes under
//   floating(cells, holds)        the blocks nothing would hold up while they are placed
//   shutDoors(cells, fills)       the doors nobody could walk through, and the block of the plan in the way
//   backwards(cells)              the stairs that face away from the next step up, as on a roof turned inside out
//   unhung(cells, nameAt)         the ladders and wall torches with nothing behind them that would hold them
//
// A plan is a list of parts, one a line or after a semicolon, each a block and the box it fills:
//
//   cobblestone 0 0 0 to 6 0 6
//   oak_planks 0 1 0 to 6 3 6 walls
//   air 3 1 0 to 3 2 0
//   oak_door[facing=north] 3 1 0
//   cobblestone foundation
//
// The numbers count from the plan's corner, so the same plan can stand anywhere, and a house of 300 blocks is ten
// lines. Pure: what blocks there are and how they stand in the world is handed in.
import { statesIn } from '../library/turned_blocks.js';

export const MAX_CELLS = 4000;
export const MAX_SIDE = 48;
const SHAPES = ['solid', 'walls', 'shell'];

const PART = /^([a-z0-9_:]+(?:\[[^\]]*\])?)\s+(-?\d+)[\s,]+(-?\d+)[\s,]+(-?\d+)(?:\s*(?:to|->|,)?\s*(-?\d+)[\s,]+(-?\d+)[\s,]+(-?\d+))?(?:\s+([a-z]+))?$/i;
const FOUNDATION = /^([a-z0-9_:]+)\s+foundation(?:\s+[-\d][-\d\s,to]*)?$/i; // it goes under the whole building, whatever box is written after it
const NEIGHBORS = [[0, -1, 0], [0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
/** The step to a bed's head from its foot: the way it faces. */
const WAYS = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };

export const keyOf = ({ x, y, z }) => `${x},${y},${z}`;
/** The spots beside one, below first. */
export const beside = ({ x, y, z }) => NEIGHBORS.map(([dx, dy, dz]) => ({ x: x + dx, y: y + dy, z: z + dz }));

/**
 * Reads a plan's parts.
 * @param {string} text
 * @returns {{parts?: {name: string, states: Object<string, string>, from: number[], to: number[], shape: string}[], foundation?: string|null, error?: string}}
 *   foundation: the block that fills what is open under the lowest layer, down to the ground
 */
export function readParts(text) {
    const lines = String(text ?? '').split(/[;\n]+/).map(line => line.trim()).filter(Boolean);
    if (!lines.length) return { error: 'The plan has no parts. Give at least one, like "cobblestone 0 0 0 to 6 0 6".' };
    const parts = [], plain = name => name.replace(/\[.*$/, '').replace(/^minecraft:/i, '').toLowerCase();
    let foundation = null;
    for (const line of lines) {
        const under = FOUNDATION.exec(line);
        if (under) { foundation = plain(under[1]); continue; }
        const [, block, ...rest] = PART.exec(line) ?? [];
        const states = block && statesIn(block);
        if (!states) return { error: `Can't read "${line}". A part is a block, its first corner, "to" and its other corner, and "walls" or "shell" for a hollow one: "oak_planks 0 1 0 to 6 3 6 walls".` };
        const shape = rest[6]?.toLowerCase() ?? 'solid', numbers = rest.slice(0, 6).filter(n => n !== undefined).map(Number);
        if (!SHAPES.includes(shape)) return { error: `"${shape}" in "${line}" is no shape. Leave it out for a full box, or give "walls" (the four sides) or "shell" (floor and ceiling too).` };
        const a = numbers.slice(0, 3), b = numbers.length === 6 ? numbers.slice(3) : a;
        if ([...a, ...b].some(n => Math.abs(n) >= MAX_SIDE)) return { error: `"${line}" reaches too far. Count from the plan's corner, which is 0 0 0, and at most ${MAX_SIDE - 1} from it.` };
        parts.push({ name: plain(block), states,
            from: a.map((n, i) => Math.min(n, b[i])), to: a.map((n, i) => Math.max(n, b[i])), shape });
    }
    return { parts: parts.filter(part => !parts.some(other => isOtherHalf(part, other))), foundation };
}

// A door and a bed are written down half by half by whoever knows how the game keeps them. The half that is placed brings
// the other, wherever the plan had that.
const OTHER_HALVES = [[/_door$/, 'half', 'upper'], [/(^|_)bed$/, 'part', 'head']];
const isOtherHalf = (part, other) => OTHER_HALVES.some(([names, key, value]) => names.test(part.name) && part.states[key] === value
    && other.name === part.name && other.states[key] !== value && other.from.every((n, i) => Math.abs(n - part.from[i]) <= 1));

const inShape = ({ from, to, shape }, x, y, z) => shape === 'solid'
    || x === from[0] || x === to[0] || z === from[2] || z === to[2]
    || (shape === 'shell' && (y === from[1] || y === to[1]));

/**
 * The block every spot of a plan gets. A door and a bed are one block to place and take two spots, so the spot the
 * other half goes in is one that is to be open for it: air, with `half` the name of what comes there.
 * @param {object[]} parts - from readParts
 * @param {{x: number, y: number, z: number}} corner - where 0 0 0 is in the world
 * @returns {{cells?: {x: number, y: number, z: number, name: string, states: object, half?: string}[], error?: string}}
 */
export function cellsOf(parts, corner) {
    const cells = new Map();
    for (const part of parts) {
        for (let y = part.from[1]; y <= part.to[1]; y++) for (let x = part.from[0]; x <= part.to[0]; x++) for (let z = part.from[2]; z <= part.to[2]; z++) {
            if (!inShape(part, x, y, z)) continue;
            const cell = { x: corner.x + x, y: corner.y + y, z: corner.z + z, name: part.name, states: part.states };
            cells.set(keyOf(cell), cell);
            if (cells.size > MAX_CELLS) return { error: `The plan has more than ${MAX_CELLS} blocks. Split it into smaller plans.` };
        }
    }
    for (const cell of [...cells.values()].sort((a, b) => a.y - b.y)) {
        if (cells.get(keyOf(cell)) !== cell) continue;
        const [dx, dz] = WAYS[cell.states.facing] ?? [], { x, y, z } = cell;
        const spot = /_door$/.test(cell.name) ? { x, y: y + 1, z } : /(^|_)bed$/.test(cell.name) && dx !== undefined ? { x: x + dx, y, z: z + dz } : null;
        if (spot) cells.set(keyOf(spot), { ...spot, name: 'air', states: {}, half: cell.name });
    }
    return { cells: [...cells.values()] };
}

/**
 * The spots inside a building: those with a block of the plan somewhere under them and one somewhere over them, and none
 * named for them. A plan of walls and a roof doesn't say that the room is to be open, and in a hillside it wouldn't be.
 * @param {object[]} cells - from cellsOf
 */
export function insideOf(cells) {
    const named = new Set(cells.map(keyOf)), columns = new Map(), inside = [];
    for (const { x, y, z, name } of cells) {
        if (name === 'air') continue;
        const column = columns.get(`${x},${z}`) ?? { x, z, low: y, high: y };
        columns.set(`${x},${z}`, { x, z, low: Math.min(column.low, y), high: Math.max(column.high, y) });
    }
    for (const { x, z, low, high } of columns.values()) for (let y = low + 1; y < high; y++) if (!named.has(keyOf({ x, y, z }))) inside.push({ x, y, z });
    return inside;
}

/** The blocks of a plan's lowest layer. */
export function undersideOf(cells) {
    const blocks = cells.filter(({ name }) => name !== 'air'), lowest = Math.min(...blocks.map(({ y }) => y));
    return blocks.filter(({ y }) => y === lowest);
}

/**
 * The doors of a plan that nobody could walk through: right behind or before one, at the feet or at the head, the plan has a
 * block that fills its spot. A floor written a layer too high does that, and so does a room only one block high.
 * @param {object[]} cells - from cellsOf
 * @param {(cell: object) => boolean} fills - whether a block fills its spot, as a stair or a torch doesn't
 * @returns {{door: object, by: object}[]}
 */
export function shutDoors(cells, fills) {
    const planned = new Map(cells.map(cell => [keyOf(cell), cell]));
    return cells.filter(({ name, states }) => /_door$/.test(name) && WAYS[states.facing]).flatMap(door => {
        const [dx, dz] = WAYS[door.states.facing];
        const by = [1, -1].flatMap(way => [0, 1].map(up => planned.get(keyOf({ x: door.x + dx * way, y: door.y + up, z: door.z + dz * way })))).find(cell => cell && fills(cell));
        return by ? [{ door, by }] : [];
    });
}

/**
 * The stairs of a plan that are the wrong way round: the row goes on up behind their back, so each shows its high side to
 * whoever climbs. Upside-down ones are left out, since that is how eaves are made.
 * @param {object[]} cells - from cellsOf
 * @returns {object[]}
 */
export function backwards(cells) {
    const stairs = new Map(cells.filter(({ name, states }) => /_stairs$/.test(name) && WAYS[states.facing] && states.half !== 'top').map(cell => [keyOf(cell), cell]));
    const next = ({ x, y, z, states: { facing } }, way) => stairs.get(keyOf({ x: x + WAYS[facing][0] * way, y: y + 1, z: z + WAYS[facing][1] * way }))?.states.facing === facing;
    return [...stairs.values()].filter(cell => next(cell, -1) && !next(cell, 1));
}

const HANGS_BEHIND = /^ladder$|(^|_)wall_(torch|sign|banner)$/;
const HOLDS_NOTHING = /air$|glass_pane$|_bars$|_fence$|_fence_gate$|_wall$|_leaves$|door$|torch$|^ladder$|_slab$|_carpet$|(^|_)bed$|chest$|lantern$|_sign$|_banner$/;
/**
 * The blocks of a plan that hang on the one behind them where that can't hold them: a ladder that runs up over a window.
 * @param {object[]} cells - from cellsOf
 * @param {(spot: object) => string|null} nameAt - the block that stands at a spot outside the plan, or null when that isn't known
 * @returns {{cell: object, behind: string}[]} behind: the block it would hang on, "air" for none
 */
export function unhung(cells, nameAt) {
    const planned = new Map(cells.map(cell => [keyOf(cell), cell]));
    return cells.filter(({ name, states }) => HANGS_BEHIND.test(name) && WAYS[states.facing]).flatMap(cell => {
        const [dx, dz] = WAYS[cell.states.facing], spot = { x: cell.x - dx, y: cell.y, z: cell.z - dz };
        const behind = planned.get(keyOf(spot))?.name ?? nameAt(spot);
        return behind && HOLDS_NOTHING.test(behind) ? [{ cell, behind }] : [];
    });
}

/**
 * The blocks of a plan that couldn't be placed in any order: a block is placed against another, so each has to be
 * joined, through the plan's own blocks, to something that stands there.
 * @param {object[]} cells - the plan's blocks, without its air
 * @param {(spot: object) => boolean} holds - whether a block stands at a spot, or may (one nobody has seen)
 * @returns {object[]}
 */
export function floating(cells, holds) {
    const left = new Map(cells.map(cell => [keyOf(cell), cell]));
    const joined = cells.filter(cell => beside(cell).some(spot => !left.has(keyOf(spot)) && holds(spot)) || holds(cell));
    for (const cell of joined) left.delete(keyOf(cell));
    while (joined.length) {
        for (const spot of beside(joined.pop())) {
            const next = left.get(keyOf(spot));
            if (next) { left.delete(keyOf(next)); joined.push(next); }
        }
    }
    return [...left.values()];
}
