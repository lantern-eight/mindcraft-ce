// SPDX-License-Identifier: CC0-1.0
// Lying in a bed while the night goes on all the same. A night is skipped a few seconds after everybody in the world lies
// in a bed. With one of them up it isn't, and a bed in the open is the worst place to wait for morning in: the mobs come,
// and the bot lies still. So after a while it is got up again, for a shelter. In a closed room it lies on till morning.
const LIES_MS = 45_000; // time for the others to get to their beds
const LOOK_MS = 1000;

/**
 * Watches a bot that is about to lie down, until `over()`.
 * @param {object} bot
 * @param {object} options
 * @param {() => boolean} options.exposed - whether the bot is badly placed there: it is night, and mobs can come at it
 * @param {() => void} [options.goesOn] - called once when it has lain there that long
 * @returns {{gotUp: boolean, over: () => void}} `gotUp`: it was got up because the night went on
 */
export function watchLying(bot, { exposed, goesOn = () => {}, liesMs = LIES_MS, lookMs = LOOK_MS }) {
    let since = null, long = false;
    const watch = { gotUp: false, over: () => clearInterval(timer) };
    const timer = setInterval(() => {
        if (!bot.isSleeping) { since = null; return; }
        since ??= Date.now();
        if (watch.gotUp || Date.now() - since < liesMs) return;
        if (!long) { long = true; goesOn(); }
        if (bot.interrupt_code || !exposed()) return;
        watch.gotUp = true;
        bot.wake().catch(error => { watch.gotUp = false; console.warn('[nights] Getting out of bed:', error.message); });
    }, lookMs);
    timer.unref?.();
    return watch;
}

/**
 * Waits until the server has set the bot down beside the bed. It is awake a moment before that, and until then its place
 * reads as in the bed, or on Bedrock Edition as in the ground under it.
 * @param {() => boolean} inside - whether the bot's cell is one no body fits in
 */
export async function stoodUp(inside, { withinMs = 3000, lookMs = 50 } = {}) {
    for (let waited = 0; inside() && waited < withinMs; waited += lookMs) await new Promise(resolve => setTimeout(resolve, lookMs));
}
