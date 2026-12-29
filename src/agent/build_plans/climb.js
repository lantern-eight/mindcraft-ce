// SPDX-License-Identifier: CC0-1.0
// Getting up to where a wall's next layer can be placed, and taking down what the bot climbed on.
//
//   GoalPerch                  a place to stand that looks down on a spot, in reach of it and out of its way
//   GoalBefore                 a place to stand before a side that a block is to go against
//   holdInSight(bot, cell)     whether the bot sees a side to place against
//   attempt(bot, act)          does one block, and says no rather than throw
//   digOut(bot, spot)          digs one block out so
//   noteStep(bot, block)       tells of a block the bot put down (the module listens for them)
//   climbedOn(bot, cells)      the blocks the bot's walks put down round a plan, until they are gone
//
// From the ground a player sees the top of a wall one block high, and no more. For the third layer they stand on
// something. The bot's walks can put dirt and cobblestone down to climb on, and a perch as the goal makes them do it.
import Vec3 from 'vec3';
import pf from 'mineflayer-pathfinder';
import * as skills from '../library/skills.js';
import { assertActionOwner } from '../action_context.js';
import { knownBlockAt } from '../library/look_first.js';
import { worldQueries } from '../library/world_queries.js';

const TOO_CLOSE = 1.2;     // from the spot's corner: nearer, and placing begins with a step back, off the perch
const WITHIN = 3.2;        // from the spot's middle to the feet
const ROUND = 6;           // blocks round a plan where what was climbed on belongs to its building
const STANDS = [[0.5, 0.5], [0.2, 0.2], [0.2, 0.8], [0.8, 0.2], [0.8, 0.8]]; // where in a cell a walk may end

const at = ({ x, y, z }) => new Vec3(x, y, z);
const keyOf = ({ x, y, z }) => `${x},${y},${z}`;

/** Whether the bot sees, as it looks now, a side of a neighbor that this spot's block can go against. */
export function holdInSight(bot, cell, sides, isBody) {
    return sides.some(d => {
        const block = knownBlockAt(bot, at(cell).plus(d));
        return isBody(block) && worldQueries(bot).seesFace(bot, block.position, new Vec3(-d.x, -d.y, -d.z));
    });
}

/** A place to stand in reach of a spot, high enough to look down on what it is placed on. */
export class GoalPerch extends pf.goals.GoalNear {
    /**
     * @param {{x:number,y:number,z:number}} cell
     * @param {number} above - how far the feet are above the spot's floor at least; -1 has the eyes just over it
     * @param {(x: number, y: number, z: number) => boolean} [keepOff] - spots where standing would be in the way
     */
    constructor(cell, above, keepOff = () => false) {
        super(cell.x, cell.y + above, cell.z, 2);
        Object.assign(this, { cell, above, keepOff });
    }

    isEnd({ x, y, z }) {
        const { cell } = this, up = y - cell.y;
        if (up < this.above || up > 2 || this.keepOff(x, y, z)) return false;
        return STANDS.every(([dx, dz]) => {
            const fromCorner = Math.hypot(x + dx - cell.x, z + dz - cell.z);
            return fromCorner >= TOO_CLOSE && Math.hypot(x + dx - cell.x - 0.5, up, z + dz - cell.z - 0.5) <= WITHIN;
        });
    }
}

const EYE = 1.62;
const REACH = 4;           // from the eye to the side clicked
/**
 * A place to stand before one of these sides, for a block with nothing under it: a floor that reaches out over a slope or a
 * bridge. From on top of the last block nobody sees its side; from the slope below it, or from a step out before it, they do.
 */
export class GoalBefore extends pf.goals.GoalNear {
    /**
     * @param {{x:number,y:number,z:number}} cell - the spot the block goes in
     * @param {{x:number,y:number,z:number}[]} sides - the steps from it to the blocks it may go against
     * @param {(x: number, y: number, z: number) => boolean} [keepOff]
     */
    constructor(cell, sides, keepOff = () => false) {
        super(cell.x, cell.y, cell.z, 3);
        Object.assign(this, { cell, sides, keepOff });
    }

    isEnd({ x, y, z }) {
        const { cell } = this, eye = { x: x + 0.5, y: y + EYE, z: z + 0.5 };
        const isClear = y >= cell.y + 1 || y + 2 <= cell.y || Math.hypot(x + 0.5 - cell.x, z + 0.5 - cell.z) >= TOO_CLOSE + 0.5;
        return isClear && !this.keepOff(x, y, z) && this.sides.some(side => {
            const off = ['x', 'y', 'z'].map(axis => eye[axis] - (cell[axis] + 0.5 + side[axis] * 0.5));
            const before = -(off[0] * side.x + off[1] * side.y + off[2] * side.z);
            return before > 0.3 && Math.hypot(...off) <= REACH;
        });
    }
}

const LOOK_AHEAD_MS = 4000;
/** Climbs to a perch. Returns whether it got there; a stop still stops the skill. */
export async function climbTo(bot, goal) {
    // A walk that finds no way goes on trying for half a minute, and there are other places to stand.
    const movements = bot.pathfinder?.movements;
    if (movements && (await skills.searchPath(bot, movements, goal, LOOK_AHEAD_MS))?.status !== 'success') return false;
    assertActionOwner(bot);
    const said = bot.output ?? '';
    try {
        return await skills.goToGoal(bot, goal) !== false;
    } catch (error) {
        assertActionOwner(bot);
        if (bot.interrupt_code) throw error;
        return false; // nothing to climb on, or no room: the placing says what it lacks
    } finally {
        bot.output = said;
    }
}

/**
 * Does one block. What isn't allowed (a dig from where the bot stands, breaking what is somebody's) is an answer like
 * any other here: it is told why, and the building goes on. A stop still stops the skill.
 * @param {object} bot
 * @param {() => Promise<boolean>} act
 */
export async function attempt(bot, act) {
    try {
        return await act();
    } catch (error) {
        assertActionOwner(bot);
        if (bot.interrupt_code) throw error;
        bot.output = `${bot.output ?? ''}${error.message}\n`;
        return false;
    }
}
/** Digs one block out. */
export const digOut = (bot, { x, y, z }) => attempt(bot, () => skills.breakBlockAt(bot, x, y, z));

const stepsOf = new WeakMap(); // bot -> { put: the steps it put down, by spot; building: whether it builds now }
const stepsFor = bot => { if (!stepsOf.has(bot)) stepsOf.set(bot, { put: new Map(), building: false }); return stepsOf.get(bot); };

/**
 * Notes a block the bot put down, if it is building: what isn't the plan's was put there to climb on.
 * @returns {boolean} whether it is building
 */
export function noteStep(bot, block) {
    const { put, building } = stepsFor(bot), { x, y, z } = block?.position ?? {};
    if (building && block?.position) put.set(keyOf({ x, y, z }), { x, y, z, name: block.name });
    return building;
}

/**
 * What the bot climbs on while it builds: the blocks its walks put down that aren't the plan's. A person takes such a
 * pillar down again, and in a room it would stand in the way of what is still to come. They are kept until they are
 * gone, so a call that was stopped leaves them to the next.
 * @param {object} bot
 * @param {object[]} cells - the plan's
 * @param {{seenAt: function, isDone: function}} plan - what stands at a spot, and whether that is what the plan wants
 */
export function climbedOn(bot, cells, { seenAt, isDone }) {
    const steps = stepsFor(bot), { put } = steps, planned = new Map(cells.map(cell => [keyOf(cell), cell]));
    const [x, y, z] = ['x', 'y', 'z'].map(axis => cells.reduce(([low, high], cell) => [Math.min(low, cell[axis]), Math.max(high, cell[axis])], [Infinity, -Infinity]));
    const near = spot => [[spot.x, x], [spot.y, y], [spot.z, z]].every(([value, [low, high]]) => value >= low - ROUND && value <= high + ROUND);
    steps.building = true;
    return {
        /** Those still standing, the highest first. A block set where the plan wants that very block is the plan's. */
        left() {
            for (const [key, spot] of put) {
                const cell = planned.get(key), block = seenAt(bot, spot);
                if ((cell && isDone(bot, cell)) || (block && !skills.placementMatches(block.name, spot.name))) put.delete(key); // dirt grows grass
            }
            return [...put.values()].filter(near).sort((a, b) => b.y - a.y);
        },
        /** Takes one down. Returns whether it is gone. */
        async takeDown(spot) {
            const { x, y, z } = spot;
            let gone = await digOut(bot, spot);
            assertActionOwner(bot);
            // Behind a door that shut again it isn't in sight from outside: the bot goes right up to it, into the doorway.
            if (!gone && !bot.interrupt_code && seenAt(bot, spot)?.name !== 'air' && await climbTo(bot, new pf.goals.GoalGetToBlock(x, y, z)))
                gone = await digOut(bot, spot);
            if (gone) put.delete(keyOf(spot));
            return gone;
        },
        stop() { steps.building = false; },
    };
}
