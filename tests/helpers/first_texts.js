// SPDX-License-Identifier: CC0-1.0
// What the first walk to end at each new place said, for a route trip's record.
//
// A trip that sticks somewhere makes hundreds of walks there, and its record keeps the last six texts. What the
// bot tried when it first got to the place (it looked round, backed out, dug by hand) is said by the first walks
// there, and why a walk that was digging found no path is said by the first one that did.

export const SAME_PLACE = 6;    // blocks: how near two walks end to count as the one place
export const TEXTS_KEPT = 3;    // the first texts kept at each place
export const PLACES_KEPT = 12;  // the places kept in one trip

/**
 * Notes a walk's text if it is among the first to end at its place.
 * @param {Array<{at: number[], texts: Array<{t: number, text: string}>}>} places - the trip's places so far, added to
 * @param {{x: number, y: number, z: number}} position - where the walk ended
 * @param {string} text - what the walk said
 * @param {number} t - seconds into the trip
 * @returns {boolean} whether the text was kept
 */
export function noteFirstText(places, position, text, t) {
    let place = places.find(p => Math.hypot(p.at[0] - position.x, p.at[1] - position.y, p.at[2] - position.z) <= SAME_PLACE);
    if (!place) {
        if (places.length >= PLACES_KEPT) return false;
        place = { at: [Math.round(position.x), Math.round(position.y), Math.round(position.z)], texts: [] };
        places.push(place);
    }
    if (place.texts.length >= TEXTS_KEPT) return false;
    place.texts.push({ t, text });
    return true;
}
