// SPDX-License-Identifier: CC0-1.0
// Where valuables go: home, a camp, or a new chest. Decisions only: no game here.
//
// A camp is a chest of the bot's own away from home. There is no list of them: they are the chests its chest book has.

/** How near a chest or a spot is to count as being at home, in blocks. */
export const AT_HOME = 16;

/**
 * How far it is from one spot to another. Height counts double: 50 blocks up out of a mine are a stair of 50 steps, dug
 * for the most part.
 */
export const wayTo = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) + 2 * Math.abs((a.y ?? b.y) - (b.y ?? a.y));

const nearest = (me, spots) => spots.map(spot => ({ ...spot, blocks: wayTo(me, spot) })).sort((a, b) => a.blocks - b.blocks)[0] ?? null;

/**
 * @param {object} view
 * @param {{x: number, y: number, z: number}} view.me
 * @param {{x: number, y: number, z: number}|null} view.home
 * @param {object[]} view.chests - the ones it may put things in, `{x, y, z, ...}`
 * @param {number} view.apart - farther than this from home and every chest, a new one is put down
 * @returns {{kind: 'chest'|'home'|'new', at: object|null, blocks: number}} `home`: walk home, and put a chest down there
 */
export function chooseSpot({ me, home, chests, apart }) {
    const chest = nearest(me, chests);
    const bare = home && !chests.some(spot => wayTo(home, spot) <= AT_HOME) ? wayTo(me, home) : Infinity;
    if (Math.min(chest?.blocks ?? Infinity, bare) > apart) return { kind: 'new', at: null, blocks: 0 };
    return chest && chest.blocks <= bare ? { kind: 'chest', at: chest, blocks: chest.blocks } : { kind: 'home', at: home, blocks: bare };
}

/** What becomes home when none is saved: a chest of the bot's own, or else its bed. */
export const homeFrom = ({ me, own, bed }) => nearest(me, own) ?? bed ?? null;

/** The calls that take the bot off to somewhere, or on with its digging. Before one of them is when things are put away. */
export const LEAVES = /^(goTo(Coordinates|XYZ|XZ|Surface|Place|RememberedPlace)|explore(For)?|searchFor(Block|Entity)|digDown|collectBlocks)$/;

/**
 * Where a call takes the bot, as far as that can be told before it: `{x, y?, z}`, or `{blocks}` for so far in some direction.
 * @param {{name: string, arguments: object}} call
 * @param {(name: string) => {x: number, y: number, z: number}|null} place - a place by its name
 */
export function whereTo({ name, arguments: args = {} }, place) {
    if (/^goTo(Coordinates|XYZ|XZ)$/.test(name) && Number.isFinite(args.x) && Number.isFinite(args.z))
        return { x: args.x, ...(Number.isFinite(args.y) ? { y: args.y } : {}), z: args.z };
    if (/^goTo(Remembered)?Place$/.test(name)) return place(args.name) ?? null;
    if (/^explore(For)?$/.test(name)) return { blocks: args.distance ?? 0 };
    return name === 'digDown' ? { blocks: 2 * (args.distance ?? 0) } : null;
}
/** Whether that is a trip of at least so many blocks from home. */
export const isTrip = (to, home, blocks) => Boolean(to) && (to.blocks ?? wayTo(to, home)) >= blocks;
