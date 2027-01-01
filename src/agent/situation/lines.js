// SPDX-License-Identifier: CC0-1.0
// How things stand with the bot, in the words of someone who looked and judged: the bag is nearly full, there are two
// pieces of food left, night falls in three minutes. The raw numbers are in the bot's stats and inventory; what is
// said here is what is worth acting on, and nothing when nothing is.
import { ownAt } from '../home.js';
import { NIGHT_ENDS, NIGHT_FALLS, NIGHT_NEARS } from '../library/night.js';
import { whereFrom } from '../library/where.js';

const FEW_SLOTS = 4;
const FEW_PIECES = 4;
const HOME_FAR = 32;
const TICKS_A_MINUTE = 1200;

const minutes = ticks => { const count = Math.max(1, Math.round(ticks / TICKS_A_MINUTE)); return `${count} ${count === 1 ? 'minute' : 'minutes'}`; };

/**
 * @param {object} now
 * @param {number|null} now.freeSlots - empty slots in the bag, null when it can't say
 * @param {number} now.food - pieces of food carried
 * @param {number} [now.rawChicken] - raw chicken carried, which is not among those
 * @param {string} [now.foodKnown] - where the bot remembers some when it carries none, with a space before it
 * @param {string[]} now.missing - "pickaxe", "weapon", when it has none (missing_tools.js)
 * @param {string[]} [now.makes] - which of them the bag is enough for
 * @param {boolean} [now.atTable] - only at a crafting table
 * @param {number} [now.timeOfDay]
 * @param {string} now.dimension
 * @param {{name: string, left: number}[]} now.worn - tools on their last uses
 * @param {{x: number, y: number, z: number}} now.here
 * @param {{name: string, x: number, y: number, z: number, has?: string[]}|null} now.home - as `homeOf` gives it (home.js)
 * @returns {string[]}
 */
export function situationLines({ freeSlots, food, rawChicken = 0, foodKnown = '', missing, makes = [], atTable = false, timeOfDay, dimension, worn, here, home }) {
    const lines = [];
    if (freeSlots === 0) lines.push('Your bag is full.');
    else if (freeSlots !== null && freeSlots <= FEW_SLOTS) lines.push(`Your bag is nearly full: ${freeSlots} ${freeSlots === 1 ? 'slot' : 'slots'} left.`);
    if (food === 0) lines.push((rawChicken ? `Your only food is ${rawChicken} raw chicken, which can make you ill.` : 'You carry no food.') + foodKnown);
    else if (food <= FEW_PIECES) lines.push(`You have ${food} ${food === 1 ? 'piece' : 'pieces'} of food left.`);
    if (missing.length) lines.push(`You have no ${missing.join(' and no ')}${makes.length ? `. Your bag is enough for a ${makes.join(' and a ')}${atTable ? ' at a crafting table' : ''}` : ', and not enough wood for one'}.`);
    if (dimension === 'overworld' && Number.isFinite(timeOfDay)) {
        if (timeOfDay >= NIGHT_FALLS && timeOfDay < NIGHT_ENDS) lines.push(`It is night, for about ${minutes(NIGHT_ENDS - timeOfDay)
            .replace(' ', ' more ')}.`);
        else if (timeOfDay >= NIGHT_NEARS && timeOfDay < NIGHT_FALLS) lines.push(`It will be night in about ${minutes(NIGHT_FALLS - timeOfDay)}.`);
    }
    if (worn.length) lines.push(`About to break: ${worn.map(({ name, left }) => `${name} (${left} uses left)`).join(', ')}.`);
    if (home && Math.hypot(home.x - here.x, home.z - here.z) > HOME_FAR) lines.push(`Your ${home.name}${home.has ? `, with ${ownAt(home)},` : ''} is ${whereFrom(here, home)}.`);
    return lines;
}
