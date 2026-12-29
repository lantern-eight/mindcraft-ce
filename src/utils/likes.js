// SPDX-License-Identifier: CC0-1.0
// What a bot likes doing (`likes` in its profile), and whether something to do is of that kind. A like is one of the kinds
// here, or words of the owner's own, which then have to be in what is to be done.
import { sharedWords } from './telling_words.js';

export const KINDS = {
    scouting: /\b(?:scout|explor|find|look|search|map|discover|survey|locat|travel|village|biome|path|road)/,
    animals: /\b(?:animal|sheep|wool|cow|pig|chicken|horse|wolf|dog|cats?\b|breed|tame|shear|leather|feather|egg|milk|pen\b|barn)/,
    mining: /\b(?:min(?:e|ing)\b|ore|iron|gold|diamond|coal|copper|redstone|lapis|stone|cobble|deepslate|dig|quarry|tunnel|cave|pickaxe)/,
    building: /\b(?:build|wall|roof|floor|house|hut|tower|bridge|door|window|stair|fence|foundation|frame|decorat|plank|brick|glass)/,
    cooking: /\b(?:cook|bake|bread|meat|beef|pork|mutton|stew|cake|pie|food|meal|dinner|feast|kitchen|steak|cookie)/,
    farming: /\b(?:farm|crop|wheat|seed|plant|carrot|potato|beetroot|melon|pumpkin|harvest|field|bone_?meal|hoe)/,
    fishing: /\b(?:fish|cod|salmon|boat|river|sea|ocean)/,
    woodcutting: /\b(?:wood|log|tree|sapling|axe|lumber|forest)/,
    fighting: /\b(?:fight|kill|hunt|monster|zombie|skeleton|creeper|guard|defen|sword|bows?\b|armor|arrow)/,
    trading: /\b(?:trad|villager|emerald)/,
    crafting: /\b(?:craft|tool|furnace|smelt|enchant|brew|torch|chest)/,
};

/**
 * A profile's likes, checked.
 * @param {any} likes
 * @returns {string[]} none when the profile names none
 */
export function readLikes(likes) {
    if (likes === undefined || likes === null) return [];
    if (!Array.isArray(likes) || likes.some(like => typeof like !== 'string' || !like.trim())) throw new Error(`The profile's likes is a list of texts, such as ${Object.keys(KINDS).slice(0, 4).join(', ')}`);
    return likes.map(like => like.trim().toLowerCase());
}

/** The kind a like is, by its own name or one of its words ("mine", "mining"), or null for one in words of the owner's own. */
export const kindOf = like => Object.keys(KINDS).find(kind => kind === like) ?? Object.keys(KINDS).find(kind => KINDS[kind].test(like)) ?? null;

/** How many of the likes something to do is about. */
export function likedBy(likes, text) {
    const plain = String(text).toLowerCase().replace(/_/g, ' ');
    return likes.filter(like => (kindOf(like) ? KINDS[kindOf(like)].test(plain) : sharedWords(like, plain) > 0)).length;
}
