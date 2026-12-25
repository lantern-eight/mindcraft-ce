// SPDX-License-Identifier: CC0-1.0
// Digging plain rock by hand: the way out of a place that has none.
//
// A walk never digs a block the bot's tools can't harvest, so a bot with no pickaxe that has dropped into a
// stone pocket has no route at all, and every walk from there fails at once. A player in that spot punches
// out: plain rock is worth nothing, and a few blocks of it by hand is a minute's work. This is that, and only
// that: the stuck ladder (ladder.js) turns it on for one walk, as that walk's last resort, and it covers only
// the rock the land is made of. Ore is never dug this way (it would be wasted), nor cobblestone, bricks or anything
// else that is more likely part of something built.
//
// While it is on, a rock block costs a route its digging time and HAND_DIG_PRICE more, so the route out digs
// as few as it can and walks wherever it can walk. Never more than HAND_DIG_MOST in all, though: the pathfinder
// leaves out any step that costs a hundred, and a step up through solid rock digs three blocks. Dug by hand at
// their time's price, those three come to more than that, and a bot at the bottom of a hole could dig its way
// along but never up.
//
// Shut in, such a walk may also take down what the bot itself built, on nobody's asking: a lid it closed over a hole it
// dug in, a wall it put round itself. Good-neighbor rules keep those standing like anyone's build, and ask here
// (install.js adds the say, neighbor/points.js PROTECTOR). The route takes as few as get it out, since each costs it
// the time the digging takes. A block it set down itself goes by hand too when its tools can't harvest it: cobblestone,
// say. What the bot built for a player stays, and so does everything in a protected area.

import { NEVER_DUG } from '../library/last_resort.js';

/** What a route pays for each block of rock dug by hand, on top of the time the digging takes. */
export const HAND_DIG_PRICE = 5;
/** The most such a block costs a route, its digging time included: three of them make a step up. */
export const HAND_DIG_MOST = 31;

/**
 * What the pathfinder itself makes a route pay for the time a block takes to dig, as it reckons it (safeOrBreak): with
 * the price the walk puts on digging (`digCost`), which is ten times the usual on a walk that would rather go round.
 */
function diggingTimePrice(bot, block) {
    if (typeof block.digTime !== 'function') return 0;
    const tool = bot.pathfinder?.bestHarvestTool?.(block)?.type ?? null;
    return (1 + 3 * block.digTime(tool, false, false, false, [], bot.entity?.effects ?? {}) / 1000) * (bot.pathfinder?.movements?.digCost ?? 1);
}

/**
 * The rock the land is made of, in Java Edition's names. A game version can bring new rock: left off, a bot
 * with no pickaxe shut in by it has no way out at all.
 */
export const PLAIN_ROCK = new Set([
    'stone', 'deepslate', 'granite', 'diorite', 'andesite', 'tuff', 'calcite', 'dripstone_block',
    'sandstone', 'red_sandstone', 'terracotta',
    // The sulfur caves.
    'sulfur', 'potent_sulfur', 'cinnabar',
    'netherrack', 'basalt', 'smooth_basalt', 'blackstone', 'end_stone',
]);

/**
 * @param {object} [options]
 * @param {(name: string) => string} [options.javaNameOf] - a block's Java Edition name, for the other edition
 * @param {(bot: object, position: {x: number, y: number, z: number}) => ({own: string|null, owner: string|null}|null)} [options.whose] -
 *   how the bot itself placed the block at a cell, and for whom (neighbor/points.js PROTECTOR)
 * @returns {{allowFor: Function, stop: Function, allowed: Function, takesDown: Function, digFor: Function, price: Function}}
 */
export function createHandDig({ javaNameOf = name => name, whose = () => null } = {}) {
    // The one walk each bot may dig rock by hand on: its goal, and whether it may take down the bot's own blocks.
    const walks = new WeakMap();

    /**
     * Is the bot on the walk it was allowed to dig by hand on? Only while the pathfinder is after that goal, or while
     * the ladder digs for that walk itself (`digging`).
     */
    const allowed = bot => {
        const walk = walks.get(bot);
        return walk != null && (walk.digging === true || bot.pathfinder?.goal === walk.goal);
    };

    const takesDown = (bot, { own, owner }) => own != null && !owner && allowed(bot) && walks.get(bot).ownBlocks;

    return {
        /**
         * Lets the bot dig rock by hand for as long as it walks to this goal, and with `ownBlocks` take down what it
         * built by itself.
         */
        allowFor(bot, goal, { ownBlocks = false } = {}) { walks.set(bot, { goal, ownBlocks }); },
        /** Runs a dig made for the walk the bot is allowed on, between two tries of it, under what that walk may dig. */
        async digFor(bot, dig) {
            const walk = walks.get(bot);
            if (!walk) return undefined;
            walk.digging = true;
            try { return await dig(); } finally { walk.digging = false; }
        },
        /** Ends it: the next walk digs only what the tools can harvest. */
        stop(bot) { walks.delete(bot); },
        allowed,
        /**
         * Whether this walk may take down a block the bot itself placed.
         * @param {{own: string|null, owner: string|null}} cell - how the bot placed it, and for whom
         */
        takesDown,
        /**
         * What digging this block adds to a route, for a block the bot's tools can't harvest: less than nothing for
         * one whose digging time alone comes to more than HAND_DIG_MOST.
         */
        price(bot, block) {
            if (!allowed(bot) || !block?.name) return NEVER_DUG;
            if (!PLAIN_ROCK.has(javaNameOf(block.name)) && !(block.position && takesDown(bot, whose(bot, block.position) ?? {}))) return NEVER_DUG;
            return Math.min(HAND_DIG_PRICE, HAND_DIG_MOST - diggingTimePrice(bot, block));
        },
    };
}
