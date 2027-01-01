// SPDX-License-Identifier: CC0-1.0
// What a bot used of its things: wool made into a bed, bread eaten, a block set up, iron smelted. The bag alone says only
// that it is gone. It is told from what else makes a bag smaller: what was thrown away or handed to another bot, put in a
// chest or lost in a death was not used. What a person takes from it was.
import { threwAway, threwLately } from '../library/lately.js';
import { everythingHad } from '../library/had.js';

const LOOK_MS = 500;
const AFTER_THROW_MS = 1000;  // until the bag shows what was thrown
const AFTER_SPAWN_MS = 3000;  // and until it shows what a death left
const STORES = /container|generic|chest|shulker|hopper|dispenser|dropper/; // the windows that hold what is put in, by their type

/** The tally, over looks at the bag. */
export function createUsed({ now = Date.now } = {}) {
    let bag = null, last = null, from = 0, used = {};
    const add = (name, count) => { used[name] = (used[name] ?? 0) + count; };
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
                if (gone) add(name, had - left);
                is[name] = gone ? left : Math.max(had, left);
            }
            bag = is;
        },
        /** Things went elsewhere, and the bag shows it after `ms`. From then on it is looked at afresh. */
        moved(ms = 0) { bag = last = null; from = Math.max(from, now() + ms); },
        /** A person took something the bot threw them. */
        gave: add,
        /** What was used since this was last asked. */
        take() { const taken = used; used = {}; return taken; },
    };
}

/**
 * Watches the bot's bag for as long as the module is on.
 * @param {object} ctx - the module's context
 * @param {(name: string) => boolean} isPerson
 * @returns {object} the tally
 */
export function watchUsed(ctx, isPerson) {
    const { bot } = ctx, used = createUsed();
    let dead = false;
    ctx.listen(bot, 'death', () => { dead = true; used.moved(); });
    ctx.listen(bot, 'spawn', () => { dead = false; used.moved(AFTER_SPAWN_MS); });
    ctx.listen(bot, 'windowClose', window => { if (STORES.test(window?.type ?? '')) used.moved(); });
    ctx.listen(bot, 'playerCollect', (collector, entity) => {
        if (!collector?.username || !isPerson(collector.username) || !threwAway(bot, entity)) return;
        let item = null;
        try { item = entity.getDroppedItem?.(); } catch { /* the server has not said what it is */ }
        if (item) used.gave(item.name, item.count ?? 1);
    });
    ctx.every(LOOK_MS, () => {
        if (threwLately(bot, AFTER_THROW_MS)) used.moved();
        else if (!dead && !bot.currentWindow) used.look(everythingHad(bot) ?? {});
    });
    return used;
}
