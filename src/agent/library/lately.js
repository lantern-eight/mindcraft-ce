// SPDX-License-Identifier: CC0-1.0
// What just happened to the bot's bag by itself: items it picked up by standing near them, and food its reflexes ate. A
// skill that is asked for the same a moment later finds the work done, and says so. Read from the bag alone it looks as if
// nothing was picked up, or as if there never was any food.
const records = new WeakMap(); // bot -> { pickups: Map(item entity id -> when), gone: [{ name, at }], fedAt, food }

const LOST_WITH_MEAL_MS = 3000; // the bag and the hunger bar change within this of each other
const KEPT = 32;

/** Keeps note for a bot from now on. Called once, when the bot is made. */
export function watchLately(bot, { now = Date.now } = {}) {
    if (records.has(bot)) return;
    const record = { pickups: new Map(), gone: [], fedAt: -Infinity, food: null, now };
    records.set(bot, record);
    bot.on?.('playerCollect', (collector, item) => {
        if (collector?.username !== bot.username || item?.name !== 'item') return;
        record.pickups.set(item.id, now());
        if (record.pickups.size > KEPT) record.pickups.delete(record.pickups.keys().next().value);
    });
    bot.on?.('health', () => {
        if (record.food !== null && bot.food > record.food) record.fedAt = now();
        record.food = bot.food;
    });
    bot.once?.('spawn', () => bot.inventory?.on?.('updateSlot', (slot, before, after) => {
        if (!before || (after?.type === before.type && after.count >= before.count)) return;
        record.gone.push({ name: before.name, at: now() });
        if (record.gone.length > KEPT) record.gone.shift();
    }));
}

/** The items the bot picked up in the last `ms`, by entity id, not told of yet. Telling of them is `toldOfPickups`. */
export function pickedUpLately(bot, ms) {
    const record = records.get(bot);
    return record ? [...record.pickups].filter(([, at]) => record.now() - at <= ms).map(([id]) => id) : [];
}
export const toldOfPickups = bot => records.get(bot)?.pickups.clear();

/** Whether the bot ate some of this food in the last `ms`: it went from the bag as the hunger bar rose. */
export function ateLately(bot, name, ms) {
    const record = records.get(bot);
    if (!record || record.now() - record.fedAt > ms) return false;
    return record.gone.some(gone => gone.name === name && Math.abs(gone.at - record.fedAt) <= LOST_WITH_MEAL_MS);
}
