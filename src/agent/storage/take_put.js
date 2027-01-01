// SPDX-License-Identifier: CC0-1.0
// Which chests the bot may take things out of, or put things into, when it puts away or fetches.
//
// The rule a player in a shared base would expect, from what the chest book was told:
//
//   | Chest                  | Taking out                         | Putting in                              |
//   |------------------------|------------------------------------|-----------------------------------------|
//   | The bot's own, shared  | Free                               | Free                                    |
//   | A mate's that shares it| Free                               | Free                                    |
//   | A player's             | When a player asks                 | When a player asks for that player's    |
//   | Loot (a player said so)| Free                               | No: a found chest is never filled       |
//   | Nobody has said        | No: it may be someone's            | No: it may be someone's                 |
//
// A player's chest may be taken from when any player asks, the way a friend fetching something for
// you would open another friend's chest: with good intentions, and saying whose it was. The asker's
// own chests come first, then other players'. Putting away is narrower: "put your things away" fills
// the bot's own and the shared chests, and a player's only when the request names that player, so a
// neighbour's chest never fills with the bot's cobblestone. A mate is another bot that shares the chests it
// put down itself (mates.js): those are as good as shared ones.
//
// A chest nobody has said anything about is left alone by both. It may be loot out in the world, free
// to take, or it may be in somebody's base, and the bot does not tell the two apart by itself: a wrong
// guess would loot someone's base. A player says which chests are loot, and the bot asks. Loot is taken
// from like the bot's own, after the asker's chests and before other players'. It is never put away
// into: "put your things away" must not fill a shipwreck's chest with cobblestone.
//
// One chest a request names by where it is follows the same rule, read for that chest alone (useOne):
//
//   | Chest                  | A player asked (or nobody can tell)      | The bot's own idea              |
//   |------------------------|------------------------------------------|---------------------------------|
//   | The bot's own, shared  | Taking and putting                       | Taking and putting              |
//   | A mate's that shares it| Taking and putting                       | Taking and putting              |
//   | Loot                   | Taking and putting: the player named it  | Taking only                     |
//   | A player's             | Taking and putting, saying whose it is   | No: ask that player             |
//   | Nobody has said        | This once, with a word about it          | No: ask whether it may          |
//
// A player who names a chest has said which chest they mean, so the bot uses it and says what it knows of
// it. Using an unclaimed chest once does not make it loot: only a player saying so does.
//
// These are pure functions: the chests, the book and the request in, a decision out.
import { isFree, LOOT, ME, sameOwner } from './chest_book.js';

/** The word for "the bot's own chests, then the shared ones and its mates'". */
export const ANY = 'any';

// The order chests are taken from: the ones that are free to use (the bot's own, the shared ones, its mates'), then the
// asker's, then loot, then other players'.
const FREE = 0, ASKERS = 1, FOUND = 2, OTHERS = 3;

/**
 * The chests the bot may take things out of, and why the others are left.
 * @param {object[]} chests - chests as found (see chestsFrom)
 * @param {object} book - the chest book
 * @param {object} [request]
 * @param {boolean|null} [request.asked] - false when the bot knows no player is behind it; null when it cannot tell
 * @param {string|null} [request.by] - the player who asked, when known
 * @returns {{usable: {chest: object, owner: string, rank: number}[], left: {chest: object, owner: string|null, why: string}[]}}
 *   `rank` orders the usable ones (lower first). `why` is "unknown" (nobody has said whose it is) or
 *   "not_asked" (a player's chest, and no player asked)
 */
export function takeFrom(chests, book, { asked = null, by = null } = {}) {
    const usable = [], left = [];
    for (const chest of chests ?? []) {
        const owner = book.ownerOf(chest);
        if (owner === null) left.push({ chest, owner, why: 'unknown' });
        else if (isFree(owner)) usable.push({ chest, owner, rank: FREE });
        else if (owner === LOOT) usable.push({ chest, owner, rank: FOUND });
        // A player's chest: when a player is behind the request, or when nobody can tell (a player is never refused on a guess).
        else if (asked === false) left.push({ chest, owner, why: 'not_asked' });
        else usable.push({ chest, owner, rank: by && sameOwner(owner, by) ? ASKERS : OTHERS });
    }
    return { usable, left };
}

/**
 * The chests the bot may put things into, and why the others are left.
 * @param {object[]} chests
 * @param {object} book
 * @param {object} [request]
 * @param {string} [request.whose] - ANY (the bot's own, then shared ones and its mates'), ME, SHARED, or a name
 * @param {boolean|null} [request.asked]
 * @returns {{usable: {chest: object, owner: string, rank: number}[], left: {chest: object, owner: string|null, why: string}[]}}
 *   `rank`: the bot's own before the others, for ANY. `why`: "unknown", "loot" (a found chest, never filled),
 *   "other" (not whose was asked for), or "not_asked" (a player's chests, and no player asked)
 */
export function putInto(chests, book, { whose = ANY, asked = null } = {}) {
    const usable = [], left = [];
    const any = sameOwner(whose, ANY);
    for (const chest of chests ?? []) {
        const owner = book.ownerOf(chest);
        if (owner === null) left.push({ chest, owner, why: 'unknown' });
        else if (owner === LOOT) left.push({ chest, owner, why: 'loot' });
        else if (any ? !isFree(owner) : !sameOwner(owner, whose)) left.push({ chest, owner, why: 'other' });
        else if (!isFree(owner) && asked === false) left.push({ chest, owner, why: 'not_asked' });
        else usable.push({ chest, owner, rank: owner === ME ? 0 : isFree(owner) ? 1 : 2 });
    }
    return { usable, left };
}

/**
 * Whether the bot may use one chest that a request names by where it is.
 * @param {string|null} owner - what the chest book says of the chest: ME, SHARED, LOOT, a mate's (`isMates`), a player's
 *   name, or null when nobody has said
 * @param {object} [request]
 * @param {boolean|null} [request.asked] - false when the bot knows no player is behind it; null when it cannot tell
 * @param {'take'|'put'} [way]
 * @returns {{ok: true, note: 'players'|'unclaimed'|null}|{ok: false, why: 'not_asked'|'unknown'|'loot'}}
 *   `note` is what to say with the result: the chest is another player's, or nobody has said whose it is.
 *   `why` is as for takeFrom and putInto
 */
export function useOne(owner, { asked = null } = {}, way = 'take') {
    if (isFree(owner)) return { ok: true, note: null };
    if (owner === LOOT) return way === 'take' || asked !== false ? { ok: true, note: null } : { ok: false, why: 'loot' };
    if (asked === false) return { ok: false, why: owner === null ? 'unknown' : 'not_asked' };
    return { ok: true, note: owner === null ? 'unclaimed' : 'players' };
}
