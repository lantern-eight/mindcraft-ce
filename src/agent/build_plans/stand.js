// SPDX-License-Identifier: CC0-1.0
// Where to stand to place a block, worked out before the bot goes there.
//
//   standsFor(cell, sides, world)   every cell round a spot from where a player sees a side to click, and reaches it
//   fits(cell, sides, feet, world)  whether the bot can do it from where it stands
//   coveredBy(cell, sides, feet, w) where to stand to place a block that leaves hide, and which of them to cut
//   wayOut(cells, isBlocked)        where round and in a building one can stand and still get out of it
//   GoalStand                       a walk to the nearest of them
//   GoalDown                        a walk down off the building and off what the bot climbed on
//
// "Near it and high enough" isn't enough: at the top of a wall, in a corner or under a roof, most of the places near a spot
// have some other block between the eye and the side to click. Going to one, finding that out and trying the next took longer
// than the building. So the line of sight is followed here first, through what the bot knows of the blocks round the spot. Pure.
import pf from 'mineflayer-pathfinder';
import { EYE_HEIGHT } from '../library/turned_blocks.js';

const ROUND = 4;           // blocks from the spot, to each side
const DOWN = 4, UP = 3;    // the feet, from the spot's height
const REACH = 4.3;         // from the eye to the point clicked; the game gives 4.5
const NEAR = 4.4;          // from the spot's corner to the feet: placeBlock walks nearer from 4.5
const TOO_CLOSE = 1.2;     // from the spot's corner: nearer, and placing begins with a step back, out of the place just reached
const IN_CELL = [[0.5, 0.5], [0.2, 0.2], [0.2, 0.8], [0.8, 0.2], [0.8, 0.8]]; // where in a cell a walk may end: mostly in the middle
const ENOUGH = 4;          // of those, the middle among them, have to do; all of them where the block turns by where the bot stands
const OFF = 0.3;           // from the middle of a face to the other points a player may click

const keyOf = (x, y, z) => `${x},${y},${z}`;
const AXES = ['x', 'y', 'z'];

/** Whether the line between two points passes through no cell that is blocked, the first and the last one left out of it. */
export function isClearLine(from, to, isBlocked) {
    const cell = AXES.map(axis => Math.floor(from[axis])), end = AXES.map(axis => Math.floor(to[axis])), way = AXES.map(axis => to[axis] - from[axis]);
    const step = way.map(Math.sign), each = way.map(part => Math.abs(1 / part));
    const next = AXES.map((axis, i) => (step[i] === 0 ? Infinity : ((step[i] > 0 ? cell[i] + 1 - from[axis] : from[axis] - cell[i]) * each[i])));
    for (;;) {
        const i = next.indexOf(Math.min(...next));
        if (next[i] > 1) return true;
        cell[i] += step[i];
        next[i] += each[i];
        if (cell.every((value, axis) => value === end[axis])) return true;
        if (isBlocked(...cell)) return false;
    }
}

/** The points of a side a player may click: the one it has to be, or its middle and round it. */
function pointsOf({ point, face, exact }) {
    if (exact || !face) return [point];
    const [a, b] = AXES.filter(axis => face[axis] === 0);
    return [point, ...[[OFF, 0], [-OFF, 0], [0, OFF], [0, -OFF]].map(([along, across]) => ({ ...point, [a]: point[a] + along, [b]: point[b] + across }))];
}

/** Whether an eye there sees one of the sides, in reach, and a click on it gives what is asked for. */
function sees(sides, eye, isBlocked) {
    return sides.some(side => {
        const { face, gives } = side;
        if (gives && !gives(eye)) return false;
        return pointsOf(side).some(point => {
            const off = AXES.map(axis => eye[axis] - point[axis]);
            if (Math.hypot(...off) > REACH || (face && off[0] * face.x + off[1] * face.y + off[2] * face.z < 0.1)) return false;
            // The point lies between two cells: the one on the spot's side is meant.
            return isClearLine(eye, face ? { x: point.x + face.x * 0.01, y: point.y + face.y * 0.01, z: point.z + face.z * 0.01 } : point, isBlocked);
        });
    });
}

/** Near enough, and out of the spot's way. */
const isClearOf = (cell, { x, y, z }) => Math.hypot(x - cell.x, y - cell.y, z - cell.z) <= NEAR && [0, 1].every(up => Math.hypot(x - cell.x, y + up - cell.y, z - cell.z) >= TOO_CLOSE)
    && !(Math.floor(x) === cell.x && Math.floor(z) === cell.z && y < cell.y + 1 && y + 1.8 > cell.y);

/**
 * Whether the bot can place the block from where its feet are.
 * @param {{x: number, y: number, z: number}} cell - the spot the block goes in
 * @param {{point: object, face?: object, exact?: boolean, gives?: (eye: object) => boolean}[]} sides - what may be clicked: a point
 *   and the way it faces; with none, the point is only looked at. exact: no other point of that side will do
 * @param {{x: number, y: number, z: number}} feet
 * @param {{isBlocked: (x: number, y: number, z: number) => boolean}} world - whether a block hides what is behind it
 */
export function fits(cell, sides, feet, { isBlocked }) {
    return isClearOf(cell, feet) && sees(sides, { x: feet.x, y: feet.y + EYE_HEIGHT, z: feet.z }, isBlocked);
}

/**
 * The cells to stand in to place a block.
 * @param {{isBlocked: function, keepOff?: (x: number, y: number, z: number) => boolean}} world - keepOff: cells where the bot
 *   would be in the way of what is still to come. tight: the middle of a cell will do, for a spot with no better place
 * @returns {Set<string>} "x,y,z" of the feet
 */
export function standsFor(cell, sides, { isBlocked: asked, keepOff = () => false, tight = false }) {
    const known = new Map(), stands = new Set(), enough = tight ? 1 : sides.some(({ gives }) => gives) ? IN_CELL.length : ENOUGH;
    const isBlocked = (x, y, z) => { const key = keyOf(x, y, z); if (!known.has(key)) known.set(key, asked(x, y, z)); return known.get(key); };
    for (let y = cell.y - DOWN; y <= cell.y + UP; y++) for (let x = cell.x - ROUND; x <= cell.x + ROUND; x++) for (let z = cell.z - ROUND; z <= cell.z + ROUND; z++) {
        if (keepOff(x, y, z) || isBlocked(x, y, z) || isBlocked(x, y + 1, z)) continue;
        if (x === cell.x && z === cell.z && y === cell.y + 1) continue; // on the spot itself, which is empty
        // Whatever the bot stands on there hides what is behind it, also where it has yet to be put down.
        const isShut = (...at) => (at[0] === x && at[1] === y - 1 && at[2] === z) || isBlocked(...at);
        const does = ([dx, dz]) => fits(cell, sides, { x: x + dx, y, z: z + dz }, { isBlocked: isShut });
        if (does(IN_CELL[0]) && IN_CELL.filter(does).length >= enough) stands.add(keyOf(x, y, z));
    }
    return stands;
}

/**
 * Where to stand to place a block that leaves hide, as those of a tree beside a roof: at the place with the fewest in the way.
 * @param {{x: number, y: number, z: number}} feet - the bot's, which decides between places that are as good
 * @param {{isBlocked: function, mayGo: (x: number, y: number, z: number) => boolean}} world - mayGo: whether a leaf is there to cut
 * @returns {{stand: string, leaves: {x: number, y: number, z: number}[]}|null} stand: "x,y,z" of the feet; leaves: those to cut from
 *   there, the nearest to the eye first. Null when something else hides the spot too
 */
export function coveredBy(cell, sides, feet, { isBlocked, mayGo }) {
    const known = new Map(), goes = (x, y, z) => { const key = keyOf(x, y, z); if (!known.has(key)) known.set(key, mayGo(x, y, z)); return known.get(key); };
    let best = null, least = Infinity;
    for (const stand of standsFor(cell, sides, { isBlocked: (x, y, z) => !goes(x, y, z) && isBlocked(x, y, z) })) {
        const [x, y, z] = stand.split(',').map(Number), eye = { x: x + 0.5, y: y + EYE_HEIGHT, z: z + 0.5 };
        for (const side of sides) {
            const leaves = new Map(), isShut = (...at) => { if (!goes(...at)) return isBlocked(...at); leaves.set(keyOf(...at), { x: at[0], y: at[1], z: at[2] }); return false; };
            if (!sees([{ ...side, exact: true }], eye, isShut)) continue;
            // The walk there cuts its own way, through the leaves where the bot is to stand as well.
            const score = leaves.size + [y, y + 1].filter(up => goes(x, up, z)).length + Math.hypot(x - feet.x, y - feet.y, z - feet.z) / 10;
            if (score < least) { least = score; best = { stand, leaves: [...leaves.values()] }; }
        }
    }
    return best;
}

/**
 * The places round a building and in it from where a way leads out, two blocks high all along.
 * @param {{x: number, y: number, z: number}[]} cells - the building's
 * @param {(x: number, y: number, z: number) => boolean} isBlocked - whether nobody gets through there; a door lets one through
 * @returns {(x: number, y: number, z: number) => boolean} whether the feet there are at such a place, or out of the building
 */
export function wayOut(cells, isBlocked) {
    const range = AXES.map(axis => cells.reduce(([low, high], cell) => [Math.min(low, cell[axis] - 1), Math.max(high, cell[axis] + 1)], [Infinity, -Infinity]));
    const isWithin = at => at.every((value, i) => value >= range[i][0] && value <= range[i][1]), isEdge = at => at.some((value, i) => value === range[i][0] || value === range[i][1]);
    const [[x1, x2], [y1, y2], [z1, z2]] = range, out = new Set(), next = [], shut = new Map();
    const isShut = (...at) => { const key = keyOf(...at); if (!shut.has(key)) shut.set(key, isBlocked(...at)); return shut.get(key); };
    const reach = at => { if (!out.has(keyOf(...at)) && !isShut(...at) && !isShut(at[0], at[1] + 1, at[2])) { out.add(keyOf(...at)); next.push(at); } };
    for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) for (let z = z1; z <= z2; z++) if (isEdge([x, y, z])) reach([x, y, z]);
    while (next.length) {
        const at = next.pop();
        for (const i of [0, 1, 2]) for (const step of [1, -1]) { const other = at.with(i, at[i] + step); if (isWithin(other)) reach(other); }
    }
    return (...at) => !isWithin(at) || out.has(keyOf(...at));
}

/** A walk to the nearest of the places to stand. */
export class GoalStand extends pf.goals.GoalNear {
    /** @param {Set<string>} stands - from standsFor; one that turns out not to do is taken out of it */
    constructor(cell, stands) {
        super(cell.x, cell.y, cell.z, 3);
        this.stands = stands;
    }

    isEnd({ x, y, z }) { return this.stands.has(keyOf(x, y, z)); }
}

/** A walk down to the ground: beside the building or on its lowest floor, and not on a block that is to be taken down. */
export class GoalDown extends pf.goals.Goal {
    /**
     * @param {{x: number, y: number, z: number}[]} cells - the building's
     * @param {{x: number, y: number, z: number}[]} steps - what the bot climbed on
     */
    constructor(cells, steps) {
        super();
        this.floor = cells.reduce((low, { y }) => Math.min(low, y), Infinity) + 1;
        this.columns = new Set(cells.map(({ x, z }) => `${x},${z}`));
        this.steps = new Set(steps.map(({ x, y, z }) => keyOf(x, y, z)));
    }

    heuristic({ y }) { return Math.max(0, y - this.floor); }

    isEnd({ x, y, z }) { return !this.steps.has(keyOf(x, y - 1, z)) && (y <= this.floor || !this.columns.has(`${x},${z}`)); }
}
