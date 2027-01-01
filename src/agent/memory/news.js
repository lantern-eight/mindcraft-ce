// SPDX-License-Identifier: CC0-1.0
// What world memory has to tell the models in passing (NEWS, src/agent/turn/points.js): the places that are not as the bot
// remembers them (changes.js), and what came into its view that a player would remark on (sights.js).

const CHANGE = 11; // how rare a change is beside what comes into view, 1 to 10 (sight_kinds.js): it goes before all of that

/** A change note as a note of NEWS. Each is a line of its own, and `!recall("changes")` has those there was no room for. */
function changeNews({ text, where }) {
    const distance = here => (where ? Math.hypot(where.x - here.x, where.y - here.y, where.z - here.z) : 0);
    return { what: text, rarity: CHANGE, name: 'changes', line: (_whats, here) => ({ text, distance: distance(here) }) };
}

/**
 * The notes that have come up since this was last asked, each handed out once.
 * @param {object|null} memory - the memory open now
 * @param {object|null} recorder - the recorder filling it
 */
export const newsOf = (memory, recorder) => [...memory?.changes.fresh().map(changeNews) ?? [], ...recorder?.sights.fresh() ?? []];
