// SPDX-License-Identifier: CC0-1.0
// Lying in a bed while the night goes on all the same. A night is skipped a few seconds after everybody in the world lies
// in a bed. With one of them up it isn't, and a bed in the open is the worst place to wait for morning in: the mobs come,
// and the bot lies still. So after a while it is got up again, for a shelter.
const LIES_MS = 45_000; // time for the others to get to their beds
const LOOK_MS = 1000;

/**
 * Watches a bot that is about to lie down, until `over()`.
 * @param {object} bot
 * @param {object} options
 * @param {() => boolean} options.exposed - whether the bot is badly placed there: it is night, and mobs can come at it
 * @returns {{gotUp: boolean, over: () => void}} `gotUp`: it was got up because the night went on
 */
export function watchLying(bot, { exposed, liesMs = LIES_MS, lookMs = LOOK_MS }) {
    let since = null;
    const watch = { gotUp: false, over: () => clearInterval(timer) };
    const timer = setInterval(() => {
        if (!bot.isSleeping) { since = null; return; }
        since ??= Date.now();
        if (watch.gotUp || Date.now() - since < liesMs || bot.interrupt_code || !exposed()) return;
        watch.gotUp = true;
        bot.wake().catch(error => { watch.gotUp = false; console.warn('[nights] Getting out of bed:', error.message); });
    }, lookMs);
    timer.unref?.();
    return watch;
}
