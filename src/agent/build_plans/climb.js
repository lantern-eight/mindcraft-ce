// SPDX-License-Identifier: CC0-1.0
// Getting up to where a wall's next layer can be placed, and taking down what the bot climbed on.
//
//   holdInSight(bot, cell)     whether the bot sees a side to place against
//   attempt(bot, act)          does one block, and says no rather than throw
//   digOut(bot, spot)          digs one block out so
//   noteStep(bot, block)       tells of a block the bot put down (the module listens for them)
//   buildingNothing(bot, act)  does something with walks that put no blocks down
//   climbedOn(bot, cells)      the blocks the bot's walks put down round a plan, until they are gone
//
// From the ground a player sees the top of a wall one block high, and no more. For the third layer they stand on
// something. The bot's walks can put dirt and cobblestone down to climb on, and a place to stand up there (stand.js) as the
// goal makes them do it.
import Vec3 from 'vec3';
import pf from 'mineflayer-pathfinder';
import * as skills from '../library/skills.js';
import { assertActionOwner, keepMovements } from '../action_context.js';
import { knownBlockAt } from '../library/look_first.js';
import { setTripWay, shapeForTrip, tripIsCareful, tripWayOf } from '../library/trip_way.js';
import { worldQueries } from '../library/world_queries.js';

const CLOSE_BY = 4;        // blocks: from here a step is dug out without a walk
const ROUND = 6;           // blocks round a plan where what was climbed on belongs to its building

const at = ({ x, y, z }) => new Vec3(x, y, z);
const keyOf = ({ x, y, z }) => `${x},${y},${z}`;

/** Whether the bot sees, as it looks now, a side of a neighbor that this spot's block can go against. */
export function holdInSight(bot, cell, sides, isBody) {
    return sides.some(d => {
        const block = knownBlockAt(bot, at(cell).plus(d));
        return isBody(block) && worldQueries(bot).seesFace(bot, block.position, new Vec3(-d.x, -d.y, -d.z));
    });
}

const LOOK_AHEAD_MS = 4000;
/** Goes to a place to stand, climbing where it has to. Returns whether it got there; a stop still stops the skill. */
export async function climbTo(bot, goal) {
    // A walk that finds no way goes on trying for half a minute, and there are other places to stand.
    const now = bot.pathfinder?.movements, movements = now && Object.assign(Object.create(Object.getPrototypeOf(now)), now);
    if (movements) shapeForTrip(bot, movements);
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
 * Does something whose walks may dig and put nothing down. Taking down what it climbed on, the bot would otherwise climb on
 * something new to get at it, and that is one more to take down.
 */
export async function buildingNothing(bot, act) {
    const way = tripWayOf(bot), careful = tripIsCareful(bot), putBack = keepMovements(bot);
    setTripWay(bot, 'dig', { careful });
    try { return await act(); } finally { setTripWay(bot, way, { careful }); putBack(); }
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
        /** Takes one down, with walks that put nothing down. Returns whether it is gone. */
        takeDown: spot => buildingNothing(bot, async () => {
            const { x, y, z } = spot, near = new pf.goals.GoalNear(x, y, z, 3);
            // Where no way leads to it, that is known at once; the digging would go on trying to walk there.
            if (bot.entity.position.distanceTo(at(spot)) > CLOSE_BY && !await climbTo(bot, near)) return false;
            let gone = await digOut(bot, spot);
            assertActionOwner(bot);
            // Behind a door that shut again it isn't in sight from outside: the bot goes right up to it, into the doorway.
            if (!gone && !bot.interrupt_code && seenAt(bot, spot)?.name !== 'air' && await climbTo(bot, new pf.goals.GoalGetToBlock(x, y, z)))
                gone = await digOut(bot, spot);
            if (gone) put.delete(keyOf(spot));
            return gone;
        }),
        stop() { steps.building = false; },
    };
}
