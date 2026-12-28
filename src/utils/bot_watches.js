// SPDX-License-Identifier: CC0-1.0
// What every bot is started with, on either edition, before its plugins load: the tick loop's two phases around
// the plugins (tick.js), and the watches the skills read (library/mobs.js: which neutral mobs have turned on the
// bot, which mobs it has seen die; library/lately.js: what it picks up and eats by itself). Java's initBot (mcdata.js) and Bedrock's initBedrockBot (bedrock/connect.js)
// both call it, so what is added here reaches both: twice, something Mindcraft-CE added to initBot was missing on
// Bedrock (the tick loop, without which the tick reflexes can't start, and the death watch).
import { startTickPhase } from './tick.js';
import { watchLately } from '../agent/library/lately.js';
import { watchAggro, watchDeaths } from '../agent/library/mobs.js';

/**
 * Called right after the bot is made, before its plugins are loaded.
 * @param {object} bot - mineflayer's, just made
 */
export function startBotWatches(bot) {
    watchAggro(bot);
    watchDeaths(bot);
    watchLately(bot);
    // what acts before the pathfinder and the other plugins in a tick
    startTickPhase(bot, 'early');
    // Plugins are injected on inject_allowed. The late phase must attach its physicsTick listener after
    // pathfinder and pvp have attached theirs, so it is started only once injection has happened. The
    // handler arrays exist already from the early phase, so late handlers registered before that are kept.
    bot.once('inject_allowed', () => startTickPhase(bot, 'late'));
}
