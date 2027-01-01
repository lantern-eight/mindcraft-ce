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
// Deep in the rock it is no last resort. A bot whose last pickaxe breaks on a stair it digs has rock all round and, most
// often, the stair behind it: no search from there ever finds that there is no way, for the stair leads out to the whole
// world. So a walk that may dig has rock priced there, until the bot is out from under it. Under an open hill's face it
// has not: most of what such a route goes through is ground the bot hasn't seen and takes for open, and it would dig into
// the hill block after block, by hand, looking for it.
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
//
// When that finds no way either, and the bot is held in on every side, the next try of the walk may also open what
// others placed around it (pocket.js says which blocks those are).

import { NEVER_DUG } from '../library/last_resort.js';

/** What a route pays for each block of rock dug by hand, on top of the time the digging takes. */
export const HAND_DIG_PRICE = 5;
/** The most such a block costs a route, its digging time included: three of them make a step up. */
export const HAND_DIG_MOST = 31;
const LOOK_MS = 1000; // between two looks at whether the bot is under rock: a search asks thousands of times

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
 * @param {(bot: object, was?: boolean) => boolean} [options.isUnderRock] - whether the bot is deep in the rock, or, where it
 *   was, still has some over it
 * @param {() => number} [options.now]
 * @returns {{allowFor: Function, allowUnderRock: Function, noteByHand: Function, isByHand: Function, stop: Function, allowed: Function, takesDown: Function, noteDug: Function, opened: Function, digFor: Function, price: Function}}
 */
export function createHandDig({ javaNameOf = name => name, whose = () => null, isUnderRock = () => false, now = Date.now } = {}) {
    // The one walk each bot may dig rock by hand on: its goal, and whether it may take down the bot's own blocks,
    // which blocks of others hold it in, and which of those it has dug. `under`, on a walk that digs by hand only under
    // rock: whether the bot is under some.
    const walks = new WeakMap();

    /** Whether the bot is where its walk may dig by hand: anywhere, or under rock. */
    function mayHere(bot, walk) {
        if (walk.under === undefined) return true;
        if (!(now() - walk.lookedAt < LOOK_MS)) {
            walk.lookedAt = now();
            walk.under = isUnderRock(bot, walk.under);
        }
        return walk.under;
    }

    /**
     * Is the bot on the walk it was allowed to dig by hand on? Only while the pathfinder is after that goal, or while
     * the ladder digs for that walk itself (`digging`).
     */
    const allowed = bot => {
        const walk = walks.get(bot);
        return walk != null && (walk.digging === true || bot.pathfinder?.goal === walk.goal) && mayHere(bot, walk);
    };

    const cellKey = ({ x, y, z }) => `${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`;
    const takesDown = (bot, cell) => allowed(bot)
        && ((cell.own != null && !cell.owner && walks.get(bot).ownBlocks) || Boolean(walks.get(bot).others?.has(cellKey(cell))));

    return {
        /**
         * Lets the bot dig rock by hand for as long as it walks to this goal, and with `ownBlocks` take down what it
         * built by itself. `others`: what others placed that it may open too, the block's name by cell (pocket.js).
         */
        allowFor(bot, goal, { ownBlocks = false, others = null } = {}) { walks.set(bot, { goal, ownBlocks, others, opened: walks.get(bot)?.opened ?? [] }); },
        /** Lets the bot dig rock by hand on its walk to this goal while it is under some. `tell` is called with the first it digs. */
        allowUnderRock(bot, goal, tell = () => {}) { walks.set(bot, { goal, ownBlocks: false, others: null, opened: [], under: false, tell }); },
        isUnderRock,
        /** Notes that the bot has dug this block: by hand, if it is rock and the bag has no tool a walk may use on it. */
        noteByHand(bot, block) {
            const walk = walks.get(bot);
            if (!walk?.tell || !PLAIN_ROCK.has(javaNameOf(block?.name ?? '')) || !allowed(bot)) return;
            const tool = bot.pathfinder.bestHarvestTool?.(block) ?? null;
            if (block.canHarvest(tool?.type ?? null)) return;
            walk.tell();
            walk.tell = null;
        },
        /** Whether the bot's walk deep in rock has come to dig by hand. */
        isByHand(bot) {
            const walk = walks.get(bot);
            return walk?.tell === null && walk.under;
        },
        /** Notes a block the bot has dug, when it is one of those others placed. */
        noteDug(bot, position) {
            const walk = walks.get(bot), name = position && walk?.others?.get(cellKey(position));
            if (name && allowed(bot)) walk.opened.push(`${name} at ${cellKey(position).replaceAll(',', ', ')}`);
        },
        /** What others placed that this walk has dug so far, in words. */
        opened: bot => walks.get(bot)?.opened ?? [],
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
         * Whether this walk may take down a block that someone placed.
         * @param {{x: number, y: number, z: number, own: string|null, owner: string|null}} cell - where it is, how the
         *   bot placed it if it did, and for whom
         */
        takesDown,
        /**
         * What digging this block adds to a route, for a block the bot's tools can't harvest: less than nothing for
         * one whose digging time alone comes to more than HAND_DIG_MOST.
         */
        price(bot, block) {
            if (!allowed(bot) || !block?.name) return NEVER_DUG;
            if (!PLAIN_ROCK.has(javaNameOf(block.name)) && !(block.position && takesDown(bot, { ...block.position, ...whose(bot, block.position) }))) return NEVER_DUG;
            return Math.min(HAND_DIG_PRICE, HAND_DIG_MOST - diggingTimePrice(bot, block));
        },
    };
}
