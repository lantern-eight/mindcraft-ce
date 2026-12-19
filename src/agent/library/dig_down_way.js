// SPDX-License-Identifier: CC0-1.0
// Whether digDown digs a staircase for this bot.
//
// Mindcraft's digDown digs the column under the bot's feet, and before each block reads the two below it
// for lava, water or a drop. A player standing there can't see those: they are still inside the ground.
// Fair play turns on the staircase instead: Mindcraft-CE's staircase toward a goal far below (digDownToward
// in skills.js), which sees each block it will stand on before stepping onto it. Without it, digDown is the
// stock one.
//
// The setter lives here rather than in skills.js on purpose: skills.js is handed to generated code, so a
// setter there would let that code turn the staircase off.

const stairs = new WeakSet(); // the bots that dig down as a staircase

/**
 * Turns the staircase on or off for one bot.
 * @param {object} bot
 * @param {boolean} on
 */
export function setDigsStairs(bot, on) {
    if (on) stairs.add(bot);
    else stairs.delete(bot);
}

/** Whether this bot digs down as a staircase. */
export function digsStairs(bot) {
    return stairs.has(bot);
}
