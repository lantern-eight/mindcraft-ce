// SPDX-License-Identifier: CC0-1.0
// Sheep by their wool. A bed takes three wool of one color, and a player sees the color of a sheep at a glance, so what the
// bot is told of sheep has it, and a search for them can name one: "white sheep".
import { editionOf } from '../edition/index.js';
import { DYE_COLORS } from '../edition/dyes.js';

const SHORN = 'shorn';

/** What a player sees of a sheep's wool: its color, or 'shorn'. Null for any other mob. */
export const woolOf = (bot, entity) => (entity?.name === 'sheep' ? editionOf(bot.registry).woolOf(bot.registry, entity) : null);

/** A mob by its name, a sheep with what its wool looks like: "white sheep". */
export function lookOf(bot, entity) {
    const wool = woolOf(bot, entity);
    return wool ? `${wool} ${entity.name}` : entity.name;
}

/**
 * The mob a search is for, by the words it was asked with: "cow", "sheep", "white sheep", "light gray sheep".
 * @returns {{kind: string, wool: string|null}} the mob's name, and the wool it is to have
 */
export function mobAsked(words) {
    const [, looks] = /^(.+)[ _]sheep$/i.exec(String(words).trim()) ?? [];
    const wool = looks?.toLowerCase().replaceAll(' ', '_').replace('grey', 'gray');
    return wool === SHORN || DYE_COLORS.includes(wool) ? { kind: 'sheep', wool } : { kind: words, wool: null };
}

/** Whether a mob is one of those a search is for (mobAsked). */
export const isAsked = (bot, { kind, wool }, entity) => entity.name === kind && (!wool || woolOf(bot, entity) === wool);

/** How many sheep have which wool, as "3 white, 1 shorn", the most first; or "white" when they all look alike. */
export function woolCounts(wool) {
    const looks = Object.entries(wool).sort(([, a], [, b]) => b - a);
    return looks.length === 1 ? looks[0][0] : looks.map(([look, count]) => `${count} ${look}`).join(', ');
}

/** The wool of these mobs, counted: `{ white: 3, shorn: 1 }`, or null when none is a sheep. */
export function woolAmong(bot, entities) {
    const wool = {};
    for (const look of entities.map(entity => woolOf(bot, entity)).filter(Boolean)) wool[look] = (wool[look] ?? 0) + 1;
    return Object.keys(wool).length ? wool : null;
}
