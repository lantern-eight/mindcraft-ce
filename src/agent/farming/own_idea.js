// SPDX-License-Identifier: CC0-1.0
// When the bot tends a field on its own idea: the decision alone, pure, from what the caller measured.
//
// A player who farms goes back to their field when they remember it was mostly ripe, or sooner when their
// food runs low and something there was ripe. The bot does the same from what world memory says it last saw
// (how many plants of a field, how many ripe), and only for a field it may tend unasked: its own, a shared
// one, or one whose owner said "always". It goes by memory alone to choose the field; the round itself cuts
// only what it then sees is ripe.
//
// A try is not repeated on a beat: a field it went to is left for a while, longer when the round failed,
// so a field it can't reach doesn't pull it back every few seconds (the backoff lesson of the asanrivas
// food decisions, see ATTRIBUTION.md).

/** A field is mostly ripe when at least this share of its plants was ripe when last seen. */
export const MOSTLY_RIPE = 0.5;
/** Fewer plants than this aren't worth the walk unless food is low. */
export const MIN_PLANTS = 4;
/** Food points in the bag below which any ripe plant of a field is worth going for. */
export const LOW_FOOD = 20;
/** How far away a remembered field may be. */
export const OWN_IDEA_RANGE = 48;
/** How long a field is left after the bot went to it, and after a round there failed. */
export const AGAIN_MS = 5 * 60_000, AFTER_FAILURE_MS = 20 * 60_000;

// Items the bot carries that don't count as food to live on: they poison, or are raw and risky.
const NOT_FOOD = new Set(['rotten_flesh', 'spider_eye', 'poisonous_potato', 'pufferfish', 'chicken', 'suspicious_stew']);

/**
 * The food points the bag holds.
 * @param {Object<string, number>} bag - item counts by name
 * @param {Object<string, {foodPoints?: number}>} foods - the game's food table (edition seam `foodsOf`)
 */
export function foodPoints(bag, foods) {
    let points = 0;
    for (const [name, count] of Object.entries(bag ?? {})) {
        if (NOT_FOOD.has(name) || !(count > 0)) continue;
        const each = Number(foods?.[name]?.foodPoints);
        if (each > 0) points += each * count;
    }
    return points;
}

/** The key a remembered field is known by between tries. */
export const fieldKey = field => `${field.cx},${field.cy},${field.cz}|${field.crop}`;

/**
 * The field to tend now, if any.
 * @param {object} s
 * @param {object[]} s.fields - world memory's fields near the bot (`fieldsNear`): `count`, `ripe`, `distance`
 * @param {(field: object) => boolean} s.mayTend - whether the bot may tend that field unasked
 * @param {number} s.food - food points in the bag (`foodPoints`)
 * @param {number} s.now - the time now, in ms
 * @param {Map<string, {at: number, failed: boolean}>} [s.tried] - the last try at each field
 * @returns {{field: object, why: 'ripe'|'food'}|null} nearest mostly ripe field first; with food low, the
 *   nearest with any ripe plant
 */
export function fieldToTend({ fields = [], mayTend, food = Infinity, now, tried = new Map() }) {
    const open = fields.filter(field => {
        if (!(field.ripe > 0) || !(field.distance <= OWN_IDEA_RANGE)) return false;
        const last = tried.get(fieldKey(field));
        if (last && now - last.at < (last.failed ? AFTER_FAILURE_MS : AGAIN_MS)) return false;
        return mayTend(field);
    }).sort((a, b) => a.distance - b.distance);
    const ripe = open.find(field => field.count >= MIN_PLANTS && field.ripe / field.count >= MOSTLY_RIPE);
    if (ripe) return { field: ripe, why: 'ripe' };
    if (food < LOW_FOOD && open.length) return { field: open[0], why: 'food' };
    return null;
}
