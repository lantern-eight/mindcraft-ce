// SPDX-License-Identifier: CC0-1.0
// What just happened to the bot's bag by itself: items it picked up by standing near them, and food its reflexes ate. A
// skill that is asked for the same a moment later finds the work done, and says so. Read from the bag alone it looks as if
// nothing was picked up, or as if there never was any food. And items it threw away or handed over: those it leaves lying.
const records = new WeakMap(); // bot -> { pickups: Map(item entity id -> when), gone: [{ name, at }], fedAt, food, thrown: Map(item entity id -> name), threwAt }

const LOST_WITH_MEAL_MS = 3000; // the bag and the hunger bar change within this of each other
const KEPT = 32;
const THROWN_NEAR = 4;       // blocks from the bot that a thrown item appears within
const THROWN_AFTER_MS = 1500; // and how long after the throw the server may take to say so

/** Keeps note for a bot from now on. Called once, when the bot is made. */
export function watchLately(bot, { now = Date.now } = {}) {
    if (records.has(bot)) return;
    const record = { pickups: new Map(), gone: [], fedAt: -Infinity, food: null, thrown: new Map(), threwAt: -Infinity, now };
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

/**
 * Throws items out of the bag, and keeps in mind which they are. The server gives each stack thrown an entity of its own,
 * which appears at the bot within a moment.
 * @param {object} bot
 * @param {string} name - what is thrown
 * @param {() => Promise<void>} throwIt
 */
export async function throwing(bot, name, throwIt) {
    const record = records.get(bot);
    if (!record) return await throwIt();
    const appeared = entity => {
        if (entity?.name !== 'item' || !(entity.position?.distanceTo?.(bot.entity.position) <= THROWN_NEAR)) return;
        record.thrown.set(entity.id, name);
        if (record.thrown.size > KEPT) record.thrown.delete(record.thrown.keys().next().value);
    };
    bot.on?.('entitySpawn', appeared);
    record.threwAt = Infinity; // until it is done
    try { await throwIt(); } finally {
        record.threwAt = record.now();
        const over = setTimeout(() => bot.off?.('entitySpawn', appeared), THROWN_AFTER_MS);
        over.unref?.();
    }
}

/** Whether the bot threw something out of its bag in the last `ms`, or is at it. */
export function threwLately(bot, ms) {
    const record = records.get(bot);
    return Boolean(record) && record.now() - record.threwAt <= ms;
}

/** Whether an item on the ground is one the bot threw there itself. Another kind that appeared beside it is not. */
export function threwAway(bot, entity) {
    const name = records.get(bot)?.thrown.get(entity.id);
    if (!name) return false;
    let dropped = null;
    try { dropped = entity.getDroppedItem?.()?.name ?? null; } catch { /* not told yet what it is */ }
    return dropped === null || dropped === name;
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
