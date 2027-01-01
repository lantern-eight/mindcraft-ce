// SPDX-License-Identifier: CC0-1.0
// What fetching the things the bot dropped when it died takes, and what speaks against it: plain code over what the bot
// itself knows. The words are facts, and whoever reads them decides.
//
// Drops lie where the bot died for five minutes, and then they are gone. Going back is worth it only when they are
// there to get and the way back doesn't cost the bot its next life too. What speaks against it:
//   - nothing was dropped (an empty bag, or a world that keeps it);
//   - they lie in another dimension;
//   - they would be gone before it could be there with half a minute to spare;
//   - it is night, and a mob killed it there, or it has nothing to fight with, whatever killed it;
//   - it died there on its way back to what it had lost before: two lives are enough;
//   - it died near there not long before: the place itself is the danger.
export const DESPAWN_MS = 300_000;
export const SPARE_MS = 30_000;
/** Blocks a second on the way, along the straight line it is measured by: trees, hills and water make the real one longer. */
export const PACE = 1.6;
export const SAME_PLACE = 16;
export const REPEAT_MS = 600_000;

export const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const cell = p => `${Math.floor(p.x)}, ${Math.floor(p.y)}, ${Math.floor(p.z)}`;
const count = lost => Object.values(lost).reduce((sum, n) => sum + n, 0);

/** Time in words, for the model: "2 min 40 s". */
export function inWords(ms) {
    const seconds = Math.max(0, Math.round(ms / 1000));
    return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} s` : ''}`;
}

/** How long a way is, in milliseconds. */
export const wayMs = blocks => blocks / PACE * 1000;

/** The same in words, to ten seconds: "about 1 min 10 s on foot". */
export const onFoot = blocks => `about ${inWords(Math.max(1, Math.round(wayMs(blocks) / 10_000)) * 10_000)} on foot`;

/**
 * What a death took: what was in the bag before it and isn't after.
 * @param {Record<string, number>} before - items by name
 * @param {Record<string, number>} after
 * @returns {Record<string, number>}
 */
export function lostItems(before, after) {
    const lost = {};
    for (const [name, had] of Object.entries(before)) if (had > (after[name] ?? 0)) lost[name] = had - (after[name] ?? 0);
    return lost;
}

/**
 * @typedef {object} Death
 * @property {number} at - when, in milliseconds
 * @property {{x: number, y: number, z: number}} spot
 * @property {string} dimension
 * @property {string|null} mob - the mob that had a hand in it, in words ("zombie"), or null
 * @property {Record<string, number>} lost - what it dropped, by name
 */

/**
 * @param {object} options
 * @param {Death} options.death - the death to go back for
 * @param {Death[]} [options.others] - the bot's other deaths, before it and after
 * @param {boolean} [options.diedGoingBack] - whether the bot knew of drops it could fetch and died before it got there
 * @param {number} options.now
 * @param {{x: number, y: number, z: number}} options.here - where the bot is
 * @param {string} options.dimension - and in which dimension
 * @param {boolean} options.night
 * @param {boolean} options.emptyHanded - whether it carries nothing to fight with
 * @returns {{go: boolean, why: string, leftMs: number}} `go`: whether nothing speaks against it. `why`: in sentences, what it
 *   takes and what does
 */
export function decide({ death, others = [], diedGoingBack = false, now, here, dimension, night, emptyHanded }) {
    const leftMs = death.at + DESPAWN_MS - now, left = inWords(leftMs);
    const no = why => ({ go: false, why, leftMs });
    if (!count(death.lost)) return no('Nothing was dropped: your bag was empty, or this world keeps what you carry.');
    if (leftMs <= 0) return no('It is gone by now: what is dropped lies there for 5 minutes.');
    if (death.dimension !== dimension) return no(`It lies there for ${left} more, and you are in another dimension (${dimension}).`);
    const blocks = Math.round(apart(here, death.spot)), way = `It is ${blocks} blocks away, ${onFoot(blocks)}`;
    if (wayMs(blocks) + SPARE_MS > leftMs) return no(`${way}, and gone in ${left}, before you could be there.`);
    const against = [];
    const byNight = night ? [death.mob && `you died there to a mob (${death.mob})`, emptyHanded && 'you carry nothing to fight with'].filter(Boolean) : [];
    if (byNight.length) against.push(`It is night, ${byNight.length > 1 ? `${byNight[0]}, ` : ''}and ${byNight.at(-1)}.`);
    if (diedGoingBack) against.push('You died there on your way back to what you had lost before.');
    if (others.some(other => other !== death && other.dimension === death.dimension
        && Math.abs(other.at - death.at) <= REPEAT_MS && apart(other.spot, death.spot) <= SAME_PLACE)) against.push('You have died there twice within 10 minutes.');
    const lies = `${way}, and lies there for ${left} more`;
    return against.length ? no([`${lies}.`, ...against].join(' ')) : { go: true, why: `${lies}, so there is time.`, leftMs };
}

// What a list of lost items names, the rest counted: a full bag is thirty kinds of things.
const NAMED = 12;
const WORTH = [/netherite/, /diamond/, /totem|elytra|trident|enchanted/, /iron|gold/, /_(pickaxe|sword|axe|helmet|chestplate|leggings|boots)$|bow$|shield/, /bed$|bucket/];
// What lies about everywhere, and is had again in a minute. A name that is not here may be worth the way.
const EVERYWHERE = [
    /^(coarse_|rooted_)?dirt$|^grass_block$|^podzol$|^mud$|^gravel$|^flint$|^(red_)?sand$|^snow(ball)?$|^netherrack$/,
    /^(smooth_)?stone$|^(mossy_)?cobblestone$|^(cobbled_)?deepslate$|^(granite|diorite|andesite|tuff|calcite|basalt|blackstone)$|sandstone$/,
    /_(log|wood|planks|leaves|sapling|propagule)$|^(stick|crafting_table|leaf_litter)$/,
    /_seeds$|^(short_grass|tall_grass|fern|large_fern|dead_bush|vine|seagrass|kelp|cactus|bamboo)$|^(red|brown)_mushroom$/,
    /_tulip$|^(dandelion|poppy|blue_orchid|allium|azure_bluet|oxeye_daisy|cornflower|lily_of_the_valley|sunflower|lilac|rose_bush|peony|wildflowers|pink_petals)$/,
    /^(feather|bone|rotten_flesh|egg)$/,
];
/** Whether there is anything among lost items that takes more than a minute to get again. */
export const worthTheWay = lost => Object.keys(lost).some(name => !EVERYWHERE.some(rule => rule.test(name)));
const worth = name => { const at = WORTH.findIndex(rule => rule.test(name)); return at < 0 ? WORTH.length : at; };

/** Lost items in words, the ones hardest to get again first. */
export function itemsInWords(lost) {
    const sorted = Object.entries(lost).sort(([a, n], [b, m]) => worth(a) - worth(b) || m - n);
    const named = sorted.slice(0, NAMED).map(([name, n]) => `${n} ${name}`);
    const rest = sorted.length - named.length;
    return named.join(', ') + (rest > 0 ? ` and ${rest} more kinds of things` : '');
}

/**
 * What the Brain is told about a run of deaths.
 * @param {Death} death - the one that took the most
 * @param {{why: string}} answer - from `decide`
 * @param {object} [options]
 * @param {{bed: object, at: object}|null} [options.missedBed] - the bed the bot should have come back at and didn't,
 *   and where it did
 * @param {string} [options.now] - how the bot stands now, in words
 * @returns {string}
 */
export function advice(death, { why }, { missedBed = null, now = '' } = {}) {
    const dropped = count(death.lost) > 0;
    return [
        dropped ? `What you lost: ${itemsInWords(death.lost)}. It was dropped at ${cell(death.spot)} (${death.dimension}).` : null,
        dropped && !worthTheWay(death.lost) ? `${why} Nothing in it is hard to get again.` : why,
        missedBed ? `You did not come back at your bed at ${cell(missedBed.bed)}, but at ${cell(missedBed.at)}: the bed is gone, or something is in the way there. `
            + 'You come back here each time now, until you sleep in a bed again.' : null,
        now || null,
    ].filter(Boolean).join('\n');
}
