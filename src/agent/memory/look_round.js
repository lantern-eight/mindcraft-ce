// SPDX-License-Identifier: CC0-1.0
// What a look round tells out of memory (LOOK_ROUND, src/agent/perception/points.js): what stands about that the bot has just
// seen, and the ways into a cave.
//
// Each answers its line, and as `spots` what that line tells of, which is then no news any more to whoever reads it (sights.js
// `answered`). A place no search would find again, a village or a cave, is told with where it is.
import { middleOf } from './boxes.js';
import { CAVE, VILLAGE } from './sight_kinds.js';
import { isVillage } from './villages.js';
import { kindsInWords, nearestKinds, whereFrom, whereWithHeight } from '../library/where.js';

// Ores and doors are left out, which there can be a great many of. A door still tells of the village it is in.
const LANDMARKS = ['container', 'workstation', 'bed', 'portal', 'spawner'], OF_HOUSES = ['passage', 'sign'];
const KINDS = 5, VILLAGES = 2, OPENINGS = 3; // the most told of each, the nearest first

const isLandmark = ({ kind }) => LANDMARKS.includes(kind);
const distanceTo = (here, { position }) => Math.hypot(position.x - here.x, position.y - here.y, position.z - here.z);

/** The villages among things, the nearest first, each as the things seen of it, and the things that are in none. */
function villagesIn(memory, here, things) {
    const known = new Map(); // place id -> whether that is a village
    const villageOf = thing => {
        const place = memory.places.at(thing, { margin: 0 });
        if (place && !known.has(place.id)) known.set(place.id, isVillage(memory, place));
        return place && known.get(place.id) ? place.id : null;
    };
    const groups = Map.groupBy([...things].sort((a, b) => distanceTo(here, a) - distanceTo(here, b)), villageOf), loose = groups.get(null) ?? [];
    groups.delete(null);
    return { loose, villages: [...groups.values()] };
}

/**
 * What stands about that the bot has seen since a look round began: villages, and outside them chests, workplaces, beds, portals.
 * @param {object} memory - from openMemory
 * @param {{x: number, y: number, z: number}} here
 * @param {number} since
 * @returns {{text: string, spots: object[]}|null}
 */
export function landmarksSeen(memory, here, since) {
    const seen = memory.things.list({ kinds: [...LANDMARKS, ...OF_HOUSES] }).filter(thing => thing.lastSeen >= since);
    const { loose, villages } = villagesIn(memory, here, seen.map(thing => ({ ...thing, position: middleOf(thing) })));
    const told = villages.slice(0, VILLAGES), kinds = nearestKinds(loose.filter(isLandmark), here, KINDS);
    if (!told.length && !kinds.length) return null;
    const lines = told.map(([{ x, y, z, position }]) => `a village at ${x}, ${y}, ${z}, ${whereFrom(here, position)}`);
    if (kinds.length) lines.push(kindsInWords(kinds, here));
    return { text: `Standing there: ${lines.join('; ')}.`,
        spots: [...told.flat().map(thing => ({ ...thing, as: VILLAGE })), ...kinds.flatMap(([, things]) => things)] };
}

/** The ways into a cave the bot has seen since then, as `landmarksSeen` tells of the rest. */
export function openingsSeen(memory, here, since) {
    const seen = memory.places.openingsNear(here).filter(({ lastSeen }) => lastSeen >= since).slice(0, OPENINGS);
    if (!seen.length) return null;
    const lines = seen.map(opening => `at ${opening.x}, ${opening.y}, ${opening.z}, ${whereWithHeight(here, middleOf(opening))}${opening.down ? ', going down' : ''}`);
    return { text: `Cave openings: ${lines.join('; ')}.`, spots: seen.map(opening => ({ ...opening, as: CAVE })) };
}
