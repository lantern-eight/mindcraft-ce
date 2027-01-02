// SPDX-License-Identifier: CC0-1.0
// Telling a village from a lone house or someone's camp, by what the bot remembers seeing there.
import { OWN_BLOCK_TAGS } from './cells.js';
import { startsPlace } from './kinds.js';
import { javaName } from '../edition/java_names.js';

const AROUND = 16;      // blocks past the houses that the people who live there walk about in
const HOUSEHOLD = 3;    // doors, beds, workplaces: fewer than this is a hut
const PEOPLE = 2;       // villagers: one alone may be on a walk

/**
 * Whether a place is a village: houses, with the bell a village meets at, or with villagers about.
 * @param {{things: object, cells: object}} memory - from openMemory
 * @param {{min: {x, y, z}, max: {x, y, z}}} place
 * @param {{x, y, z}[]} [without] - cells to leave out, whatever stands there: was it one before those were seen?
 */
export function isVillage({ things, cells }, { min, max }, without = []) {
    const around = [{ x: min.x - AROUND, y: min.y - AROUND, z: min.z - AROUND }, { x: max.x + AROUND, y: max.y + AROUND, z: max.z + AROUND }];
    // A door or a bed has two cells, and either may be the one that was seen.
    const isLeftOut = ({ x, y, z }) => without.some(cell => Math.abs(cell.x - x) + Math.abs(cell.y - y) + Math.abs(cell.z - z) <= 1);
    const theirs = things.within(...around).filter(thing => startsPlace(thing.kind) && !OWN_BLOCK_TAGS.has(cells.tagOf(thing.x, thing.y, thing.z)) && !isLeftOut(thing));
    if (theirs.length < HOUSEHOLD) return false;
    if (theirs.some(({ name }) => javaName(name) === 'bell')) return true;
    const middle = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
    const reach = Math.hypot(max.x - middle.x, max.y - middle.y, max.z - middle.z) + AROUND;
    return things.herdsNear(middle, { kind: 'villager', maxDistance: reach }).reduce((n, { count }) => n + count, 0) >= PEOPLE;
}
