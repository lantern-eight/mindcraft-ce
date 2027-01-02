// SPDX-License-Identifier: CC0-1.0
// Whose the beds are that the bot knows, which it lies down in first, and what it is told of the one it has. Its own come
// first, then the nearest that is nobody's it knows of, one that somebody has put there, and last those it knows for
// somebody's: in a village, most likely a villager's, and a player's. Plain code, no game.
import { whereFrom } from '../library/where.js';

const FROM_VILLAGER = 16; // blocks along the ground from a villager to its bed, at most
const FROM_BELL = 32;     // and from the bell its village meets at

const same = (a, b) => a.x === b.x && a.y === b.y && a.z === b.z;
const along = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * @typedef {object} Known - what the bot knows round the beds
 * @property {{x: number, y: number, z: number}|null} [home] - the bed the bot comes back at when it dies
 * @property {(cell: object) => boolean} [own] - whether the bot set this block up itself, and for itself
 * @property {object[]} [villagers] - where villagers are, or were when last seen
 * @property {object[]} [bells]
 * @property {(cell: object) => boolean} [players] - whether it knows a player or another bot for the one this bed belongs to
 * @property {(cell: object) => boolean} [putThere] - whether it knows that somebody else put it there, and not who
 */

/**
 * @param {{x: number, y: number, z: number}[]} cells - a bed's two cells
 * @param {Known} known
 * @returns {'home'|'own'|'other'|'put there'|'players'|'village'}
 */
export function standingOf(cells, { home = null, own = () => false, villagers = [], bells = [], players = () => false, putThere = () => false }) {
    if (home && cells.some(cell => same(cell, home))) return 'home';
    if (cells.some(own)) return 'own';
    if (cells.some(players)) return 'players';
    if (villagers.some(at => along(at, cells[0]) <= FROM_VILLAGER) || bells.some(at => along(at, cells[0]) <= FROM_BELL)) return 'village';
    return cells.some(putThere) ? 'put there' : 'other';
}

const RANK = { home: 0, own: 1, other: 2, 'put there': 3, players: 4, village: 4 };

/**
 * @param {{x: number, y: number, z: number}[][]} beds - each bed as its two cells, nearest first
 * @param {Known} known
 * @returns {number[]} the places in `beds`, the bed to try first at the front
 */
export function bedOrder(beds, known) {
    return beds.map((cells, i) => ({ i, rank: RANK[standingOf(cells, known)] })).sort((a, b) => a.rank - b.rank || a.i - b.i).map(({ i }) => i);
}

/**
 * @typedef {object} Bed
 * @property {'bag'|'own'|'last'|'other'} kind - carried; its own, standing; the one it slept in last; any other
 * @property {number} [x] - where, of all but one it carries
 * @property {number} [y]
 * @property {number} [z]
 * @property {string|null} [whose] - whose it is, in a few words ("a villager's"), where the bot knows that it is somebody's
 */

const BEGINS = { own: 'You have a bed', last: 'The bed you slept in last is', other: 'There is a bed' };

/** A bed in a sentence. A fact: what the bot does about its night is for whoever decides. */
export function bedWords(bed, here) {
    if (bed.kind === 'bag') return 'You carry a bed.';
    return `${BEGINS[bed.kind]} ${whereFrom(here, bed)}, at ${Math.floor(bed.x)}, ${Math.floor(bed.y)}, ${Math.floor(bed.z)}${bed.whose ? `: ${bed.whose}` : ''}.`;
}
