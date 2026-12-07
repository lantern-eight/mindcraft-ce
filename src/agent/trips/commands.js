// SPDX-License-Identifier: CC0-1.0
// What the model can ask: !goToXZ and !goToXYZ, trips that say how the bot may get there.
//
// A player sent to a place across the map is told where on the map, not at what height: they find the ground
// when they get there. And they are told how to go when it matters: keep to the paths, tunnel through, bridge
// the river. !goToXZ takes only x and z and ends on the ground there, whatever its height; both take a way, which
// every walk of the trip plans by (library/trip_way.js): on foot only, digging but placing nothing, building but
// digging nothing, or any of them.
import pf from 'mineflayer-pathfinder';
import * as skills from '../library/skills.js';
import { WAYS, setTripWay } from '../library/trip_way.js';

// How near a trip to a column ends, in blocks across.
export const XZ_WITHIN = 1;

const WAY = {
    type: 'string',
    description: 'How the trip may get there: "walk" (on foot only: digs nothing and places nothing), "dig" (may dig '
        + 'through, places nothing), "build" (may place blocks to bridge or climb, digs nothing), or "any".',
};

/** The words for the way a trip was held to, for one that didn't get there. */
const HELD_TO = {
    walk: 'This trip was on foot only; a trip that may dig or build might get there.',
    dig: 'This trip placed no blocks; one that may build might get there.',
    build: 'This trip dug nothing; one that may dig might get there.',
};

/** The way named, or null for a name that isn't one. */
export function parseWay(word) {
    const way = String(word ?? '').trim().toLowerCase();
    return Object.hasOwn(WAYS, way) ? way : null;
}

const badWay = word => `"${word}" is not a way to go. Use "walk", "dig", "build" or "any".`;

/**
 * Makes a trip with its way set for every walk in it, and puts the default back after, however it ends.
 * @returns {Promise<boolean>} whether the bot got there
 */
export async function tripBy(bot, way, go) {
    setTripWay(bot, way);
    try {
        return await go();
    } finally {
        setTripWay(bot, null);
    }
}

/**
 * Walks to the ground at a column: anywhere within XZ_WITHIN of x, z, at whatever height the ground is there.
 * A walk that stopped by itself (told to stop, or handing the trip back) has said why, and nothing is added.
 * @returns {Promise<boolean>} whether the bot got there
 */
export async function goToColumn(bot, x, z, { way = 'any', goToGoal = skills.goToGoal } = {}) {
    let walked = true;
    try {
        walked = await goToGoal(bot, new pf.goals.GoalNearXZ(x, z, XZ_WITHIN));
    } catch (error) {
        skills.log(bot, `Pathfinding stopped: ${error.message}.`);
    }
    const here = bot.entity.position;
    const away = Math.hypot(here.x - x, here.z - z);
    if (away <= XZ_WITHIN + 1) {
        skills.log(bot, `You have reached ${Math.round(x)}, ${Math.round(z)}, on the ground at height ${Math.floor(here.y)}.`);
        return true;
    }
    if (walked === false) return false;
    skills.log(bot, `Unable to reach ${Math.round(x)}, ${Math.round(z)}: you are ${Math.round(away)} blocks away across the map.`
        + (HELD_TO[way] ? ` ${HELD_TO[way]}` : ''));
    return false;
}

/** Runs a command's body as one of the bot's actions, as the built-in action commands do. */
function asAction(label, fn) {
    const run = async (agent, args, structured) => {
        const result = await agent.actions.runAction(`action:${label}`, () => fn(agent, ...args), { timeout: -1 });
        if (structured) return result;
        if (result.interrupted && !result.timedout) return;
        return result.message;
    };
    const perform = (agent, ...args) => run(agent, args, false);
    perform.structured = (agent, ...args) => run(agent, args, true);
    return perform;
}

/**
 * The two commands.
 * @param {object} [deps] - stand-ins for the walks, for tests
 * @returns {object[]}
 */
export function tripCommands({ goToGoal = skills.goToGoal, goToPosition = skills.goToPosition } = {}) {
    return [
        {
            name: '!goToXZ',
            description: 'Go to a place on the map by its x and z alone, and stop on the ground there, whatever its height. '
                + 'Says how the trip may get there.',
            params: {
                'x': { type: 'float', description: 'The x coordinate.', domain: [-Infinity, Infinity] },
                'z': { type: 'float', description: 'The z coordinate.', domain: [-Infinity, Infinity] },
                'way': WAY,
            },
            perform: asAction('goToXZ', async (agent, x, z, word) => {
                const way = parseWay(word);
                if (!way) return skills.log(agent.bot, badWay(word));
                return tripBy(agent.bot, way, () => goToColumn(agent.bot, x, z, { way, goToGoal }));
            }),
        },
        {
            name: '!goToXYZ',
            description: 'Go to the given x, y, z location, as !goToCoordinates does, and say how the trip may get there.',
            params: {
                'x': { type: 'float', description: 'The x coordinate.', domain: [-Infinity, Infinity] },
                'y': { type: 'float', description: 'The y coordinate.', domain: [-64, 320] },
                'z': { type: 'float', description: 'The z coordinate.', domain: [-Infinity, Infinity] },
                'way': WAY,
            },
            perform: asAction('goToXYZ', async (agent, x, y, z, word) => {
                const way = parseWay(word);
                if (!way) return skills.log(agent.bot, badWay(word));
                return tripBy(agent.bot, way, () => goToPosition(agent.bot, x, y, z, 1));
            }),
        },
    ];
}
