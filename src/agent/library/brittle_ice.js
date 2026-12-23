// SPDX-License-Identifier: CC0-1.0
// Brittle ice under a bot that is standing still.
//
// Brittle ice is the roof of an ice cave's crevasse, and what water turns to beside blue ice. It cracks a stage
// the moment a player comes to stand on a block of it, a stage more for every 1.2 seconds they stay, and gives
// way after 3.6: the block is gone, and the player falls into the crevasse, which is a few blocks of air and then
// water between walls with no way up. Sneaking makes no difference. The bot hears and feels the ice crack under
// its own feet, as a player does, and a player moves on.
//
// A walk over brittle ice is the route's business: fair legs prices each step onto it by how far it has cracked,
// and plans none onto ice cracked through (src/agent/legs/fair_legs.js, BRITTLE_PRICE). This is the rest: a bot
// with nothing to do that finds itself standing on it steps off, called from `self_preservation`. The same name
// and the same cracks on both editions (Java 26.4, Bedrock 1.26.70).
//
// Blocks are read through world.js's provider: under fair play, what the bot sees, touches and remembers.
import Vec3 from 'vec3';
import pf from 'mineflayer-pathfinder';
import { worldQueries } from './world_queries.js';
import { goToGoal } from './skills.js';

const REACH = 6;   // how far off a floor that holds is looked for
const TRIES = 3;   // how many of the nearest are walked to before the ice is left to give way
const HARMS = /lava|water|fire|cactus|berry|wither_rose|powder_snow|cobweb/;
const BAD_FLOOR = /magma|campfire|cactus|brittle_ice/;

const blockAt = (bot, position) => {
    const queries = worldQueries(bot);
    return (queries.believedAt ?? queries.blockAt)(bot, position);
};

/** True when the block holding the bot up is brittle ice. */
export function onBrittleIce(bot) {
    const p = bot.entity?.position;
    if (!p || !bot.entity.onGround) return false;
    return blockAt(bot, new Vec3(Math.floor(p.x), Math.floor(p.y - 0.2), Math.floor(p.z)))?.name === 'brittle_ice';
}

/** Whether a body can stand in a cell: a floor that holds under it, and nothing solid or harmful in it. */
function holds(bot, cell) {
    const below = blockAt(bot, cell.offset(0, -1, 0)), feet = blockAt(bot, cell), head = blockAt(bot, cell.offset(0, 1, 0));
    if (!below || !feet || !head) return false;
    if (below.boundingBox !== 'block' || BAD_FLOOR.test(below.name)) return false;
    return [feet, head].every(block => block.boundingBox !== 'block' && !HARMS.test(block.name));
}

/**
 * The cells near the bot where a body can stand on a floor that holds, nearest first.
 * @param {object} bot
 * @returns {Vec3[]} feet cells
 */
export function firmGroundNear(bot) {
    const me = bot.entity.position, at = me.floored();
    const cells = [];
    for (let dx = -REACH; dx <= REACH; dx++) for (let dz = -REACH; dz <= REACH; dz++) for (const dy of [0, 1, -1]) {
        const cell = at.offset(dx, dy, dz);
        if (holds(bot, cell)) cells.push(cell);
    }
    const far = cell => cell.offset(0.5, 0, 0.5).distanceTo(me);
    return cells.sort((a, b) => far(a) - far(b));
}

/**
 * Steps off brittle ice onto the nearest floor that holds, a few blocks off at most. The walk there is planned
 * like any other, so under fair legs it keeps off ice that has cracked further.
 * @param {object} bot
 * @param {object} [options]
 * @param {(bot: object, goal: object) => Promise<*>} [options.walk] - the walk, for tests
 * @returns {Promise<boolean>} true when the bot no longer stands on brittle ice
 */
export async function leaveBrittleIce(bot, { walk = goToGoal } = {}) {
    // The nearest may be past a wall or over a drop: the next few are tried before the ice is left to give way.
    for (const cell of firmGroundNear(bot).slice(0, TRIES)) {
        if (bot.interrupt_code) return false;
        try {
            await walk(bot, new pf.goals.GoalBlock(cell.x, cell.y, cell.z));
        } catch (error) {
            if (error.name !== 'NoPath' && error.name !== 'Timeout') throw error;
        }
        if (!onBrittleIce(bot)) return true;
    }
    return !onBrittleIce(bot);
}
