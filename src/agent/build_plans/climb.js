// SPDX-License-Identifier: CC0-1.0
// Getting up to where a wall's next layer can be placed, and taking down what the bot climbed on.
//
//   holdInSight(bot, cell)     whether the bot sees a side to place against
//   attempt(bot, act)          does one block, and says no rather than throw
//   placesToDig(bot, spot)     where a block can be dug out from: here, or the places to stand
//   getToDig(bot, spot)        goes to one of them
//   digOut(bot, spot)          digs one block out so
//   noteStep(bot, block)       tells of a block the bot put down (the module listens for them)
//   walkAsBuilder(bot, prices) how the bot walks while it builds: what it climbs on and digs, how long it looks for a way
//   buildingNothing(bot, act)  does something with walks that put no blocks down
//   toClimbOn(bot)             the item it would climb on
//   climbedOn(bot, cells)      the blocks the bot's walks put down round a plan, until they are gone
//
// From the ground a player sees the top of a wall one block high, and no more. For the third layer they stand on
// something. The bot's walks can put dirt and cobblestone down to climb on, and a place to stand up there (stand.js) as the
// goal makes them do it.
import Vec3 from 'vec3';
import pf from 'mineflayer-pathfinder';
import * as skills from '../library/skills.js';
import { assertActionOwner, keepMovements, onActionCleanup } from '../action_context.js';
import { inViewNow, knownBlockAt } from '../library/look_first.js';
import { limitWalks, setTripWay, shapeForTrip, tripIsCareful, tripWayOf } from '../library/trip_way.js';
import { worldQueries } from '../library/world_queries.js';
import { GoalStand, fits, standsFor } from './stand.js';

const ROUND = 6;           // blocks round a plan where what was climbed on belongs to its building

const SIDES = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]].map(([x, y, z]) => ({ x, y, z }));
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
// How much longer than the straight way a walk to a place to stand may be, in what the search counts. Digging out a block of its own
// building comes to some 50, and a bot that is shut in gets out through two of them; a walk round the whole wood stays out.
const FAR_ABOUT = 160;
const FALL_TICKS = 60;
/** Waits for a bot that is falling to land: from the air no way leads anywhere, and every place would count as out of reach. */
async function land(bot) {
    for (let ticks = 0; ticks < FALL_TICKS && bot.entity.onGround === false && !bot.entity.isInWater && bot.entity.velocity?.y < -0.1 && !bot.interrupt_code; ticks++) await bot.waitForTicks(1);
    assertActionOwner(bot);
}

/** A copy of how the bot walks, with what this trip may dig and put down; null without a pathfinder. */
export function movementsForTrip(bot) {
    const now = bot.pathfinder?.movements, movements = now && Object.assign(Object.create(Object.getPrototypeOf(now)), now);
    if (movements) shapeForTrip(bot, movements);
    return movements ?? null;
}
/** The item in the bag that the bot would climb on, or null. */
export const toClimbOn = bot => movementsForTrip(bot)?.getScaffoldingItem?.() ?? null;

/**
 * Puts a block under a bot that stands on the edge of one, over a spot with nothing in it: from there it can neither climb nor
 * build, and with a long drop below, no way leads out. Returns whether it stands on one now.
 */
async function putUnder(bot) {
    const { x, y, z } = bot.entity.position.floored().offset(0, -1, 0), name = toClimbOn(bot)?.name;
    if (!name || !bot.entity.onGround || knownBlockAt(bot, new Vec3(x, y, z))?.boundingBox !== 'empty') return false;
    return await attempt(bot, () => skills.placeBlock(bot, name, x, y, z, 'bottom'));
}

/** Goes to a place to stand, climbing where it has to. Returns whether it got there; a stop still stops the skill. */
export async function climbTo(bot, goal) {
    await land(bot);
    // A walk that finds no way goes on trying for half a minute, and there are other places to stand.
    const { pathfinder } = bot, movements = movementsForTrip(bot), far = pathfinder?.searchRadius;
    const said = bot.output ?? '';
    if (pathfinder) pathfinder.searchRadius = far >= 0 ? Math.min(far, FAR_ABOUT) : FAR_ABOUT;
    try {
        const isWay = async () => (await skills.searchPath(bot, movements, goal, LOOK_AHEAD_MS))?.status === 'success';
        if (movements && !await isWay() && !(await putUnder(bot) && await isWay())) return false;
        assertActionOwner(bot);
        return await skills.goToGoal(bot, goal) !== false;
    } catch (error) {
        assertActionOwner(bot);
        if (bot.interrupt_code) throw error;
        return false; // nothing to climb on, or no room: the placing says what it lacks
    } finally {
        bot.output = said;
        if (pathfinder) pathfinder.searchRadius = far;
    }
}

const THINK_MS = 6000;
/**
 * How the bot walks while it builds. It climbs only on what it can take back into its bag: cobblestone dug by hand is gone,
 * and it may be what the building is of. And a long walk may look for its way for half a minute while it goes on, but round
 * a building a way is found at once or there is none, and there is another place to stand. Returns what ends it.
 * @param {object} bot
 * @param {(block: object) => number} digPrice - what a walk pays on top to dig a block away, and 100 for never: a block of the
 *   building has to go back in, and a window is gone for good
 * @param {(block: object) => number} [putPrice] - the same for a block to climb on, put where this one is
 */
export function walkAsBuilder(bot, digPrice, putPrice = () => 0) {
    const { pathfinder, registry } = bot, before = pathfinder?.thinkTimeout, isLong = before > THINK_MS;
    const getsBack = id => {
        const tools = registry.blocksByName[registry.items[id]?.name]?.harvestTools;
        return !tools || bot.inventory.items().some(({ type }) => tools[type]);
    };
    limitWalks(bot, { climbOn: getsBack, digPrice, putPrice });
    if (isLong) pathfinder.thinkTimeout = THINK_MS;
    const end = () => { unregister(); limitWalks(bot, null); if (isLong) pathfinder.thinkTimeout = before; };
    const unregister = onActionCleanup(bot, end);
    return end;
}

// How much longer than the straight way such a walk may be, round the building and back up. On open land the search for a way up to
// a step that none leads to would else go on over the whole of it until its time is up, for each step again.
const ROUND_ABOUT = 40;
/**
 * Does something whose walks may dig and put nothing down. Taking down what it climbed on, the bot would otherwise climb on
 * something new to get at it, and that is one more to take down.
 */
export async function buildingNothing(bot, act) {
    const way = tripWayOf(bot), careful = tripIsCareful(bot), putBack = keepMovements(bot), { pathfinder } = bot, far = pathfinder?.searchRadius;
    setTripWay(bot, 'dig', { careful });
    if (pathfinder) pathfinder.searchRadius = ROUND_ABOUT;
    try { return await act(); } finally { setTripWay(bot, way, { careful }); putBack(); if (pathfinder) pathfinder.searchRadius = far; }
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
/** The sides of a block that nothing hides, each with its middle. */
const openSides = ({ x, y, z }, isBlocked) => SIDES.filter(face => !isBlocked(x + face.x, y + face.y, z + face.z))
    .map(face => ({ face, point: { x: x + 0.5 + face.x / 2, y: y + 0.5 + face.y / 2, z: z + 0.5 + face.z / 2 } }));
/**
 * From where a block can be dug out: where the bot sees a side of it in reach, from under it too.
 * @param {(x: number, y: number, z: number) => boolean} isBlocked - whether a block there hides what is behind it
 * @returns {{here: boolean, stands: Set<string>}} here: from where the bot stands; stands: else, the places to go to
 */
export function placesToDig(bot, spot, isBlocked) {
    const sides = openSides(spot, isBlocked);
    const here = fits(spot, sides, bot.entity.position, { isBlocked });
    return { here, stands: here || !sides.length ? new Set() : standsFor(spot, sides, { isBlocked }) };
}
/** Goes to where a block can be dug out from. Returns whether it is there; with no such place, or no way to one, it is known at once. */
export async function getToDig(bot, spot, isBlocked) {
    const { here, stands } = placesToDig(bot, spot, isBlocked);
    return here || (stands.size > 0 && await climbTo(bot, new GoalStand(spot, stands)));
}

const WIDE = 0.8; // from the bot's middle to that of a block that may hold it up
const holdsUp = ({ entity: { position: feet } }, { x, y, z }) => y < feet.y && Math.abs(x + 0.5 - feet.x) < WIDE && Math.abs(z + 0.5 - feet.z) < WIDE;
/** Goes from on top of a block to where it can be dug out from beside it. */
async function stepOff(bot, spot, isBlocked) {
    const stands = standsFor(spot, openSides(spot, isBlocked), { isBlocked, keepOff: (x, y, z) => x === spot.x && z === spot.z && y > spot.y });
    return stands.size > 0 && await climbTo(bot, new GoalStand(spot, stands)) && !holdsUp(bot, spot);
}

/** Turns to a spot. Returns whether the bot sees now what is there, from where it stands. */
async function turnTo(bot, spot) {
    for (const ticks of [0, 2]) { // the head may still be on its way
        if (ticks) await bot.waitForTicks(ticks); else await bot.lookAt(at(spot).offset(0.5, 0.5, 0.5));
        assertActionOwner(bot);
        if (inViewNow(knownBlockAt(bot, at(spot)))) return true;
    }
    return false;
}
const AT_HAND = 6; // blocks: from there the bot turns its head to a block before it walks anywhere to see it
/**
 * Digs one block out.
 * @param {((x: number, y: number, z: number) => boolean)|null} [isBlocked] - as for getToDig: the bot digs it from such a place or
 *   not at all. Without it, it goes wherever it gets near the block
 */
export const digOut = (bot, spot, isBlocked = null) => attempt(bot, async () => {
    const { x, y, z } = spot;
    if (isBlocked) {
        const isThere = await getToDig(bot, spot, isBlocked);
        assertActionOwner(bot);
        if (!isThere || !await turnTo(bot, spot)) {
            bot.output = `${bot.output ?? ''}There is no way to where the block at ${x}, ${y}, ${z} can be dug out from.\n`;
            return false;
        }
    } else if (bot.entity.position.distanceTo(at(spot)) < AT_HAND) await bot.lookAt(at(spot).offset(0.5, 0.5, 0.5));
    assertActionOwner(bot);
    return await skills.breakBlockAt(bot, x, y, z);
});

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
 * @param {{seenAt: function, isDone: function, isBody: function}} plan - what stands at a spot, whether that is what the
 *   plan wants, and whether it is a block that hides what is behind it
 */
export function climbedOn(bot, cells, { seenAt, isDone, isBody }) {
    const steps = stepsFor(bot), { put } = steps, planned = new Map(cells.filter(({ name }) => name !== 'air').map(cell => [keyOf(cell), cell]));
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
        /**
         * Takes one down. Its walks put nothing down, unless `climbing` says that they may. Returns whether it is gone.
         * `aside`: one that holds the bot up is taken once it has stepped off it, or stays.
         */
        takeDown: (spot, { climbing = false, aside = false } = {}) => (climbing ? act => act() : act => buildingNothing(bot, act))(async () => {
            const isBlocked = (x, y, z) => isBody(seenAt(bot, { x, y, z }));
            if (aside && holdsUp(bot, spot) && !await stepOff(bot, spot, isBlocked)) return false;
            const gone = await digOut(bot, spot, isBlocked);
            assertActionOwner(bot);
            if (gone) put.delete(keyOf(spot));
            return gone;
        }),
        stop() { steps.building = false; },
    };
}
