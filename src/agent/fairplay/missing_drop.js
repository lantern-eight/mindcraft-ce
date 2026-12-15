// SPDX-License-Identifier: CC0-1.0
// Looking for a drop that didn't come, through a player's screen (library/drop_look.js says when).
//
// Gathering picks up the drops the bot can see. Through a player's screen a drop can be out of view although it
// lies close by: at the bottom of the hole the bot just dug beside its feet, hidden by the block it stands on, or
// below the bottom edge of the screen. Out of view, the pickup never goes for it, and the drop stays on the
// ground. On a server with Bedrock's pickup box, half a block under the feet, an item one block down is not
// handed over by the server either.
//
// A player whose block broke and gave nothing looks where the block was, and if the item is still not to be
// seen, steps over to the hole. So does the bot: it never knows where the drop is, only where the block was.
// The pieces of a tall plant that came down fall from higher and land to any side, so for those it looks all
// round, every way afresh, and picks up again: a piece still rolling when the first pickup ran (into the water
// beside a bank of sugar cane) has come to rest by then, in view, and seeing all around is no reason to leave it.
// When none is in view yet, the ground may hide it: a player short of a piece walks round the plant, looking from
// each side, and so does the bot.
// For a single block, seeing all around, it already sees every drop in sight: it only waits a moment and looks
// for one near where the block was, since a drop can reach the bot's world, or come to rest in sight, after the
// pickup has looked and found nothing.
import pf from 'mineflayer-pathfinder';
import { Vec3 } from 'vec3';
import { cancellable } from '../action_context.js';
import * as world from '../library/world.js';
import { lookAround, looksOf } from '../perception/look_around.js';

const HOLD_MS = 300;       // a look is held this long, so perception sees what it faces
const NEAR_CELL = 3;       // blocks across: an item in view this near where the drop should lie is it, or near enough
const NEAR_LEVEL = 2;      // blocks up or down from there
const WALK_MS = 4000;      // the walk over to the hole is given up after this
const IN_VIEW = 8;         // blocks: how far round the bot an item in view is looked for

/**
 * Any column within one of the cell, with the feet at the cell's height or one below: there the pickup box,
 * a block wider than the body and half a block under the feet, takes an item lying in the cell. The same
 * spots as the stock pickup's goal, for a cell instead of an item.
 */
export class GoalBesideCell extends pf.goals.Goal {
    constructor(cell) {
        super();
        this.x = Math.floor(cell.x); this.y = Math.floor(cell.y); this.z = Math.floor(cell.z);
    }
    heuristic(node) {
        const dx = Math.max(0, Math.abs(this.x - node.x) - 1), dz = Math.max(0, Math.abs(this.z - node.z) - 1);
        const below = this.y - node.y;
        const dy = below < 0 ? -below : below > 1 ? below - 1 : 0;
        return Math.sqrt(dx * dx + dz * dz) + dy;
    }
    isEnd(node) {
        const below = this.y - node.y;
        return Math.abs(this.x - node.x) <= 1 && Math.abs(this.z - node.z) <= 1 && (below === 0 || below === 1);
    }
}

/**
 * Looks for the drop of the block broken at `cell`: a look where it was, and if no item is in view near it, a
 * walk over to the hole when the hole is at or below the bot's feet, and another look. Says whether it did
 * either, so the caller picks up again. Seeing all around, it says whether an item has come into view there.
 * @param {object} bot
 * @param {{x:number,y:number,z:number}} cell - where the block was
 * @param {object} [options]
 * @param {boolean} [options.scattered] - the drops fell from higher up and may lie to any side: a look all
 *   round instead
 * @param {(bot: object, cell: object) => boolean} [options.seesItemNear] - is an item in view near the cell
 * @param {number} [options.holdMs]
 * @param {(bot: object) => object} [options.walkingMoves] - the pathfinder movements for the walk over
 * @returns {Promise<boolean>}
 */
export async function lookForMissingDrop(bot, cell, { scattered = false, seesItemNear = itemInViewNear, holdMs = HOLD_MS, walkingMoves = walkingOnly } = {}) {
    if (!bot.entity?.position || !cell) return false;
    const screen = Boolean(looksOf(bot)?.getScreen());
    if (scattered) {
        const looked = screen && (await lookAround(bot, { since: Date.now(), holdMs })) > 0;
        const ground = { x: Math.floor(cell.x), y: bot.entity.position.floored().y, z: Math.floor(cell.z) };
        if (bot.interrupt_code) return looked;
        if (seesItemNear(bot, ground)) return true;
        return (await walkRound(bot, ground, { screen, seesItemNear, holdMs, walkingMoves })) || looked;
    }
    const feet = bot.entity.position.floored();
    // The drop of a block broken above the feet falls, spreading a little as it does, and comes to rest on the
    // ground under where the block was: about the bot's own level. That is where it is looked for.
    const above = Math.floor(cell.y) > feet.y;
    const rest = above ? { x: Math.floor(cell.x), y: feet.y, z: Math.floor(cell.z) } : cell;
    if (!screen) {
        // Seeing all around there is nowhere to turn to: a moment for the drop to show, and a pickup if it has.
        await new Promise(resolve => setTimeout(resolve, holdMs));
        return !bot.interrupt_code && seesItemNear(bot, rest);
    }
    const floor = { x: Math.floor(rest.x) + 0.5, y: Math.floor(rest.y) + 0.15, z: Math.floor(rest.z) + 0.5 };
    const lookAtFloor = async () => {
        await bot.lookAt(new Vec3(floor.x, floor.y, floor.z), true);
        await new Promise(resolve => setTimeout(resolve, holdMs));
    };
    await lookAtFloor();
    if (seesItemNear(bot, rest) || bot.interrupt_code) return true;

    // Not to be seen from here. A hole at or below the feet may hide it: step over to it. A block broken above
    // the feet dropped its item onto open ground, which the look has already shown.
    const goal = new GoalBesideCell(cell);
    if (above || goal.isEnd(feet)) return true;
    const previous = bot.pathfinder.movements;
    bot.pathfinder.setMovements(walkingMoves(bot));
    try {
        await cancellable(bot, () => bot.pathfinder.goto(goal), WALK_MS, () => bot.pathfinder.setGoal(null));
    } catch (error) {
        if (bot.interrupt_code) throw error;
        // No way over, or not in time: the look from here is all a player would manage too.
    } finally {
        if (previous) bot.pathfinder.setMovements(previous);
    }
    if (!bot.interrupt_code) await lookAtFloor();
    return true;
}

/**
 * Walks to each side of a plant's foot in turn, nearest first, looking from each, until an item is in view near
 * it. Says whether it got to any side, so the caller picks up again.
 */
async function walkRound(bot, ground, { screen, seesItemNear, holdMs, walkingMoves }) {
    const feet = bot.entity.position.floored();
    const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => ({ x: ground.x + dx, y: ground.y, z: ground.z + dz }))
        .filter(side => side.x !== feet.x || side.z !== feet.z)
        .sort((a, b) => Math.hypot(a.x - feet.x, a.z - feet.z) - Math.hypot(b.x - feet.x, b.z - feet.z));
    const previous = bot.pathfinder.movements;
    let walked = false;
    try {
        for (const side of sides) {
            bot.pathfinder.setMovements(walkingMoves(bot));
            try {
                await cancellable(bot, () => bot.pathfinder.goto(new pf.goals.GoalBlock(side.x, side.y, side.z)), WALK_MS, () => bot.pathfinder.setGoal(null));
                walked = true;
            } catch (error) {
                if (bot.interrupt_code) throw error;
                continue; // no way to that side, or not in time
            }
            if (screen) await lookAround(bot, { since: Date.now(), holdMs });
            else await new Promise(resolve => setTimeout(resolve, holdMs));
            if (bot.interrupt_code || seesItemNear(bot, ground)) break;
        }
    } finally {
        if (previous) bot.pathfinder.setMovements(previous);
    }
    return walked;
}

/** Walking only, as the stock pickup's first try: nothing dug or placed to look for a drop. */
function walkingOnly(bot) {
    const walking = new pf.Movements(bot);
    walking.canDig = false;
    walking.scafoldingBlocks = [];
    walking.allow1by1towers = false;
    return walking;
}

/**
 * Is an item in view, now or a moment ago, a few blocks across from the cell, at about its level? Across, since a
 * drop pops out of its block to a side, and a falling one spreads further.
 */
export function itemInViewNear(bot, cell) {
    const x = Math.floor(cell.x) + 0.5, y = Math.floor(cell.y), z = Math.floor(cell.z) + 0.5;
    return world.getNearbyEntities(bot, IN_VIEW).some(e => e.name === 'item' && e.position
        && Math.hypot(e.position.x - x, e.position.z - z) <= NEAR_CELL && Math.abs(e.position.y - y) <= NEAR_LEVEL);
}
