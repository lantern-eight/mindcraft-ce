// SPDX-License-Identifier: CC0-1.0
// What a player reads off the locator bar: which way another player is, roughly how far, and whether well above or below.
// Plain code over the marks the edition seam gives (`locatorWatch`), no game.
//
// The server sends more than the bar shows. A mark is often a block position, and what is said of it here is only what
// the bar would tell: the way to the dot, the size of the dot, and the arrow over or under it.
import { describeDirection } from '../perception/perception.js';

const EYES = 1.62;
// An arrow shows when the player is this far over or under level (Bedrock's 30 degrees; Java draws it once they are off a
// level screen, which is 35 at its usual field of view).
const ARROW_DEGREES = 30;
// Where the dot changes: a square, a circle, a small square, a small circle.
const SIZES = [[179, 'within 180 blocks'], [230, 'about 200 blocks away'], [281, 'about 250 blocks away'], [Infinity, 'over 280 blocks away']];
const FAR = 400; // blocks: a mark that is only a heading is farther than this side of it says

/**
 * @typedef {object} Mark - a player on the bar, as the edition seam gives it
 * @property {string} name
 * @property {number} [x]
 * @property {number|null} [y] - null where only the chunk is known
 * @property {number} [z]
 * @property {number} [heading] - for one so far off that only the way is known, in radians: 0 is south, a quarter turn west
 */

/** The point a mark stands for, `y` null when its height isn't known. A heading gives a point `along` blocks that way. */
export function pointOf(mark, here, along = FAR) {
    if (mark.heading === undefined) return { x: mark.x, y: mark.y ?? null, z: mark.z };
    return { x: here.x - Math.sin(mark.heading) * along, y: null, z: here.z + Math.cos(mark.heading) * along };
}

/** How far across the ground a mark is. */
export const across = (mark, here) => { const to = pointOf(mark, here); return Math.hypot(to.x - here.x, to.z - here.z); };

/** The arrow by a mark's dot, seen from the bot's feet at `here`: `above`, `below` or null. */
export function arrowOf(mark, here) {
    const to = pointOf(mark, here);
    if (to.y === null) return null;
    const degrees = Math.atan2(to.y - here.y, across(mark, here)) * 180 / Math.PI;
    return Math.abs(degrees) < ARROW_DEGREES || Math.abs(to.y - here.y) < EYES ? null : degrees > 0 ? 'above' : 'below';
}

/** What the bar says of a mark: "north-east, above you, within 180 blocks". */
export function readMark(mark, here) {
    const to = pointOf(mark, here), arrow = arrowOf(mark, here);
    const size = SIZES.find(([most]) => Math.hypot(across(mark, here), to.y === null ? 0 : to.y - here.y) < most)[1];
    if (across(mark, here) < 1.5) return arrow ? `straight ${arrow} you, ${size}` : 'right where you are';
    const { direction } = describeDirection({ ...here, y: 0 }, { ...to, y: 0 });
    return [direction, ...(arrow ? [`${arrow} you`] : []), size].join(', ');
}
