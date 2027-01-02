// SPDX-License-Identifier: CC0-1.0
// Getting into a bed the bot stands by: from where it sees the bed, as a player has to, and with the server's own words when
// it may not sleep there. mineflayer only knows that it did not fall asleep.
import { editionOf } from '../edition/index.js';
import { inViewNow, knownBlockAt } from './look_first.js';
import { standInViewOf } from './use_on_spot.js';

const FROM_BED = 2.5; // blocks from the eye to the bed's middle: a bed takes nobody who stands over three from it
const CLICKS = 2;     // a Bedrock server lets a click go by now and then, without a word: a player clicks again
const NO_ANSWER = /^bot (did not sleep|is not sleeping)/; // mineflayer's word for that, on either edition

/**
 * @param {object} bot
 * @param {object} bed - the block to sleep in
 * @param {{goToGoal: Function, log: Function}} skills - skills.js's walk and its word to the model
 * @returns {Promise<boolean>} true when the bot is in bed, false when it can't get to see the bed, which is said.
 *   Rejects when it doesn't fall asleep, with the server's reason when that gives one
 */
export async function lieDown(bot, bed, { goToGoal, log }) {
    if (!inViewNow(knownBlockAt(bot, bed.position)) && !await standInViewOf(bot, bed, { toolName: 'the bed', within: FROM_BED, goToGoal, log })) return false;
    let said = null;
    const over = editionOf(bot.registry).onBedRefusal(bot, text => { said = text; });
    try {
        for (let click = 1; ; click++) {
            try { await bot.sleep(bed); return true; }
            catch (error) {
                if (bot.isSleeping) return true;
                if (said) throw new Error(said, { cause: error });
                if (!NO_ANSWER.test(error.message) || click === CLICKS || bot.interrupt_code) throw error;
                console.log('The server said nothing to the click on the bed. Once more.');
            }
        }
    } finally { over(); }
}
