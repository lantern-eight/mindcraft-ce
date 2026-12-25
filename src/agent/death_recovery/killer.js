// SPDX-License-Identifier: CC0-1.0
// Which mob had a hand in a death, from what the server says of it.
//
// Both editions word it alike: "Bob was slain by Zombie", "Bob was shot by Skeleton using Bow", "Bob hit the ground too
// hard while trying to escape Creeper". A Bedrock server names the mob by its key ("%entity.zombie.name"). The name
// after the verb is a mob's when the game has a mob of that name; a player's, or a mob's name tag, is not.
const WHO = /\b(?:by|escape|fighting|hurt|because of|due to|as)\s+(.+?)(?:\s+(?:using|with|wielding)\b.*)?$/i;

/**
 * @param {string} message - the death message, in English
 * @param {(name: string) => boolean} isMob - whether the game has a mob of this name (`cave_spider`)
 * @returns {string|null} the mob's name in words ("cave spider"), or null
 */
export function mobIn(message, isMob) {
    const said = String(message ?? '').replace(/%entity\.(?:minecraft:)?([\w.]+?)\.name/g, (_, name) => name);
    const who = WHO.exec(said)?.[1]?.trim().replace(/[.!]$/, '');
    if (!who) return null;
    const name = who.toLowerCase().replace(/^(?:an?|the) /, '').replace(/[\s-]+/g, '_');
    return isMob(name) ? name.replaceAll('_', ' ') : null;
}
