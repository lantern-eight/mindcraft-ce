// SPDX-License-Identifier: CC0-1.0
// What a bot used of its things: wool made into a bed, bread eaten, a block set up, iron smelted. The bag alone says only
// that it is gone. It is told from what else makes a bag smaller: what was thrown away or handed to another bot, put in a
// chest or lost in a death was not used. What a person takes from it was.
//
// What is set up can be taken along again: a bed for the night, a shelter's blocks, water from a bucket. So with what was used
// it is told where that was set up, and with what came into the bag where it had stood until then, whoever put it there.
import { threwAway, threwLately } from '../library/lately.js';
import { everythingHad } from '../library/had.js';
import { blockToPlace } from '../../utils/mcdata.js';

const LOOK_MS = 500;
const AFTER_THROW_MS = 1000;  // until the bag shows what was thrown
const AFTER_SPAWN_MS = 3000;  // and until it shows what a death left
const SET_UP_MS = 5000;       // from a block that comes up to the bag that lacks it
const TAKEN_MS = 60_000;      // and from one that is gone to the bag that has it: it may lie about for a while
const AROUND = 16;            // blocks: how far from the bot that is seen
const CELLS_KEPT = 256;
const STORES = /container|generic|chest|shulker|hopper|dispenser|dropper/; // the windows that hold what is put in, by their type

/** A cell, for the list: the same from every bot of the world. */
export const placeKey = (bot, { x, y, z }) => `${String(bot.game?.dimension ?? '')}:${x},${y},${z}`;

/** What the bot has, with a bucket that is full counted as a bucket too: it is one again when it is emptied. */
export function withBuckets(items) {
    const full = Object.entries(items).reduce((sum, [name, count]) => sum + (name.endsWith('_bucket') ? count : 0), 0);
    return full ? { ...items, bucket: (items.bucket ?? 0) + full } : items;
}

/** The cells in which things of a kind were seen to come, or to go, for as long as the bag may take to show it. */
function createSeen(now, keptMs) {
    let seen = []; // { item, cell, at }, the latest last
    return {
        add(item, cell) { seen = [...seen.filter(one => one.cell !== cell), { item, cell, at: now() }].slice(-CELLS_KEPT); },
        /** The latest of them for so many of an item, each once. */
        take(item, count) {
            const found = seen.filter(one => one.item === item && now() - one.at < keptMs).slice(-count);
            seen = seen.filter(one => !found.includes(one));
            return found.map(({ cell }) => cell);
        },
    };
}

/** The tally, over looks at the bag. */
export function createUsed({ now = Date.now } = {}) {
    const none = () => ({ used: {}, down: {}, up: {} }), came = createSeen(now, SET_UP_MS), went = createSeen(now, TAKEN_MS);
    let bag = null, last = null, from = 0, tally = none();
    const add = (name, count) => { tally.used[name] = (tally.used[name] ?? 0) + count; };
    const note = (which, name, cells) => { if (cells.length) tally[which][name] = [...(tally[which][name] ?? []), ...cells]; };
    return {
        /** The bag that goes with what was used: what is missing for a moment only is in it. Null where there is nothing to go by. */
        get bag() { return bag; },
        /** What is in the bag now. Something on its way from one slot to another is missing for a moment, so what is gone counts once the next look finds it so too. */
        look(has) {
            const before = last;
            last = has;
            if (!before || now() < from) return;
            bag ??= has;
            const is = {};
            for (const name of new Set([...Object.keys(bag), ...Object.keys(has)])) {
                const had = bag[name] ?? 0, left = has[name] ?? 0, gone = left < had && left === (before[name] ?? 0);
                if (gone) { add(name, had - left); note('down', name, came.take(name, had - left)); }
                if (left > had) note('up', name, went.take(name, left - had));
                is[name] = gone ? left : Math.max(had, left);
            }
            bag = is;
        },
        /** Things went elsewhere, and the bag shows it after `ms`. From then on it is looked at afresh. */
        moved(ms = 0) { bag = last = null; from = Math.max(from, now() + ms); },
        /** A person took something the bot threw them. */
        gave: add,
        /** A block an item puts there has come up in a cell, or is gone from it. */
        came: came.add,
        went: went.add,
        /**
         * What there is to tell since this was last asked, each by the item's name: how much was `used`, in which cells some of it
         * was set up (`down`), and from which cells something is in the bag (`up`).
         */
        take() { const taken = tally; tally = none(); return taken; },
    };
}

/** Tells what item a block is there by: none for the second half of a bed or a door, and for water or lava that runs. */
function createItemOf(bot) {
    const items = new Map(); // block name -> the item that puts it there
    return block => {
        if (!block?.name) return null;
        if (!items.has(block.name)) items.set(block.name, blockToPlace(bot.registry, block.name)?.item ?? null);
        const item = items.get(block.name), state = item ? block.getProperties?.() ?? {} : {};
        if (state.part === 'head' || state.head_piece_bit || state.half === 'upper' || state.upper_block_bit) return null;
        return item?.endsWith('_bucket') && Number(state.level ?? state.liquid_depth ?? 0) ? null : item;
    };
}

/**
 * Watches the bot's bag for as long as the module is on.
 * @param {object} ctx - the module's context
 * @param {(name: string) => boolean} isPerson
 * @returns {object} the tally
 */
export function watchUsed(ctx, isPerson) {
    const { bot } = ctx, used = createUsed(), itemOf = createItemOf(bot);
    let dead = false;
    ctx.listen(bot, 'death', () => { dead = true; used.moved(); });
    ctx.listen(bot, 'spawn', () => { dead = false; used.moved(AFTER_SPAWN_MS); });
    ctx.listen(bot, 'windowClose', window => { if (STORES.test(window?.type ?? '')) used.moved(); });
    ctx.listen(bot, 'playerCollect', (collector, entity) => {
        if (!collector?.username || !isPerson(collector.username) || !threwAway(bot, entity)) return;
        let item = null;
        try { item = entity.getDroppedItem?.(); } catch { /* the server has not said what it is */ }
        for (const [name, count] of Object.entries(item ? withBuckets({ [item.name]: item.count ?? 1 }) : {})) used.gave(name, count);
    });
    ctx.listen(bot, 'blockUpdate', (before, after) => {
        const at = (after ?? before)?.position;
        if (!at || !bot.entity?.position || bot.entity.position.distanceTo(at) > AROUND) return;
        const was = itemOf(before), is = itemOf(after), cell = placeKey(bot, at);
        if (was === is) return;
        if (was) used.went(was, cell);
        if (is) used.came(is, cell);
    });
    ctx.every(LOOK_MS, () => {
        if (threwLately(bot, AFTER_THROW_MS)) used.moved();
        else if (!dead && !bot.currentWindow) used.look(withBuckets(everythingHad(bot) ?? {}));
    });
    return used;
}
