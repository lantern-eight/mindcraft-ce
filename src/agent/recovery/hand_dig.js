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
// as few as it can and walks wherever it can walk.

import { NEVER_DUG } from '../library/last_resort.js';

/** What a route pays for each block of rock dug by hand, on top of the time the digging takes. */
export const HAND_DIG_PRICE = 20;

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
 * @returns {{allowFor: Function, stop: Function, allowed: Function, price: Function}}
 */
export function createHandDig({ javaNameOf = name => name } = {}) {
    // The goal of the one walk each bot may dig rock by hand on.
    const walks = new WeakMap();

    /** Is the bot on the walk it was allowed to dig by hand on? Only while the pathfinder is after that goal. */
    const allowed = bot => {
        const goal = walks.get(bot);
        return goal != null && bot.pathfinder?.goal === goal;
    };

    return {
        /** Lets the bot dig rock by hand for as long as it walks to this goal. */
        allowFor(bot, goal) { walks.set(bot, goal); },
        /** Ends it: the next walk digs only what the tools can harvest. */
        stop(bot) { walks.delete(bot); },
        allowed,
        /** What digging this block adds to a route, for a block the bot's tools can't harvest. */
        price(bot, block) {
            if (!allowed(bot) || !block?.name) return NEVER_DUG;
            return PLAIN_ROCK.has(javaNameOf(block.name)) ? HAND_DIG_PRICE : NEVER_DUG;
        },
    };
}
