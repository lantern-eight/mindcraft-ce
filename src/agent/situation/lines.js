// SPDX-License-Identifier: CC0-1.0
// How things stand with the bot, in the words of someone who looked and judged: the bag is nearly full, there are two
// pieces of food left, night falls in three minutes. The raw numbers are in the bot's stats and inventory; what is
// said here is what is worth acting on, and nothing when nothing is.
import { whereFrom } from '../library/where.js';

const FEW_SLOTS = 4;
const FEW_PIECES = 4;
const HOME_FAR = 32;
// Time of day, in ticks. Monsters come out in the open between the two.
const NIGHTFALL = 13000, DAWN = 23000, TICKS_A_MINUTE = 1200;
const SOON = 3 * TICKS_A_MINUTE;

const minutes = ticks => { const count = Math.max(1, Math.round(ticks / TICKS_A_MINUTE)); return `${count} ${count === 1 ? 'minute' : 'minutes'}`; };

/**
 * @param {object} now
 * @param {number|null} now.freeSlots - empty slots in the bag, null when it can't say
 * @param {number} now.food - pieces of food carried
 * @param {number} [now.timeOfDay]
 * @param {string} now.dimension
 * @param {{name: string, left: number}[]} now.worn - tools on their last uses
 * @param {{x: number, y: number, z: number}} now.here
 * @param {{name: string, x: number, y: number, z: number}|null} now.home
 * @returns {string[]}
 */
export function situationLines({ freeSlots, food, timeOfDay, dimension, worn, here, home }) {
    const lines = [];
    if (freeSlots === 0) lines.push('Your bag is full.');
    else if (freeSlots !== null && freeSlots <= FEW_SLOTS) lines.push(`Your bag is nearly full: ${freeSlots} ${freeSlots === 1 ? 'slot' : 'slots'} left.`);
    if (food === 0) lines.push('You carry no food.');
    else if (food <= FEW_PIECES) lines.push(`You have ${food} ${food === 1 ? 'piece' : 'pieces'} of food left.`);
    if (dimension === 'overworld' && Number.isFinite(timeOfDay)) {
        if (timeOfDay >= NIGHTFALL && timeOfDay < DAWN) lines.push(`It is night, for about ${minutes(DAWN - timeOfDay)
            .replace(' ', ' more ')}.`);
        else if (timeOfDay < NIGHTFALL && NIGHTFALL - timeOfDay <= SOON) lines.push(`It will be night in about ${minutes(NIGHTFALL - timeOfDay)}.`);
    }
    if (worn.length) lines.push(`About to break: ${worn.map(({ name, left }) => `${name} (${left} uses left)`).join(', ')}.`);
    if (home && Math.hypot(home.x - here.x, home.z - here.z) > HOME_FAR) lines.push(`Your ${home.name} is ${whereFrom(here, home)}.`);
    return lines;
}
