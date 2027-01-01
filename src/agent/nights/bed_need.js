// SPDX-License-Identifier: CC0-1.0
// What a bot with no bed is told by day, until it has one: that a bed comes first, what is still missing for it, and where
// the wool was last seen. Plain code over the facts, no game.
//
// A night without a bed is ten minutes shut in a hole, every night, and it takes three sheep to be rid of that. How the
// bot gets there is the model's to work out.
import { NIGHT_FALLS } from '../library/night.js';

export const WOOL = 3; // of one color, for a bed
const PLANKS = 3;
const TICKS_A_MINUTE = 1200;
export const LATE = 7000; // the time of day from which it is told that time runs out: four and a half minutes before dark

const plain = name => name.replace(/_/g, ' ');

/** What a helper reads of it: it starts nothing by itself, and who it plays with can't skip a night without it. */
export const HELPER_NEED = 'You have no bed. With others in the world a night is skipped only when everybody lies in one.';

/** The wool the bot has most of in one color, which is what counts for a bed: `{ name, count }`, or null. */
export function mostWool(items) {
    const counts = new Map();
    for (const { name, count } of items) if (name.endsWith('_wool')) counts.set(name, (counts.get(name) ?? 0) + count);
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)[0] ?? null;
}

/**
 * @param {object} facts
 * @param {{name: string, count: number}[]} facts.items - what the bot carries
 * @param {number} facts.time - the time of day, in ticks
 * @param {string|null} [facts.sheep] - where sheep were last seen, in words
 * @param {boolean} [facts.company] - whether others play in the world
 * @param {string|null} [facts.has] - where a bed of its own stands that is too far for a night, in a sentence
 * @returns {string}
 */
export function bedNeed({ items, time, sheep = null, company = false, has = null }) {
    const wool = mostWool(items), short = WOOL - (wool?.count ?? 0);
    const wood = items.some(({ name, count }) => (name.endsWith('_planks') && count >= PLANKS) || /_(log|stem)$/.test(name));
    const minutes = Math.max(1, Math.round((NIGHT_FALLS - time) / TICKS_A_MINUTE));
    const missing = short > 0
        ? `${wool ? `You have ${wool.count} ${plain(wool.name)}: ${short} more of that color` : `It takes ${WOOL} wool of one color`}${wood ? '' : `, and ${PLANKS} planks`}. A sheep drops one when you kill it. `
            + (sheep ? `Sheep you know of: ${sheep}.` : 'You know of no sheep: look for some in grassland, where you have not been yet.')
        : `You have the wool${wood ? ' and the wood' : `, and need ${PLANKS} planks`}: craft the bed now, at a crafting table.`;
    if (has) return `${has} That is a long way to go for a night, and you carry none. ${missing}`;
    return `${time >= LATE ? `It is dark in about ${minutes} min and you still have no bed` : 'You have no bed'}. Get one before you mine, build or explore any further: only danger, food and the first simple tools come before it. `
        + `Without one you lose every night shut in a hole. ${missing}`
        + (company ? ' The night is skipped only when everybody sleeps, so each of you needs a bed of their own.' : '');
}
