// SPDX-License-Identifier: CC0-1.0
// Cave openings: a way into the rock, found in what the bot sees of it from outside.
//
// A bot that looks into a cave sees floor and walls under natural ground, and that it gets dark in there. So that is what is
// looked for, in the open cells a look round saw for the first time: ground the bot remembers over them, and little
// daylight left in them. Daylight fades by one of its 15 with each block from the sky, so how dark it is tells how
// far in that is, and an overhang, a hollow or a house is no cave. A bot that is in the dark itself is in the cave, and
// looks for no way into it.
//
// An opening is kept with the places (places.js), where one this near is the same one, and told of once (sights.js).
import { boxOf, gapTo, growBox, together } from './boxes.js';
import { OWN_BLOCK_TAGS } from './cells.js';

const ROOF = 24;      // blocks over a cell that ground is looked for in
const SKY = 15;       // daylight under the open sky
const OUTSIDE = 9;    // daylight where the bot is: less, and it is in the cave itself
const DEEP = 8;       // daylight, or less, that is this far in: seven blocks from the open sky
const ENOUGH = 6;     // cells that far in the bot has to have seen: fewer is a crack in the rock
const TOGETHER = 4;   // blocks between two of them on the same way in
const MOUTH = 10;     // blocks from them in which the mouth is looked for
const LOWER = 3;      // blocks below the mouth where it goes down
const MOST_KEPT = 4096; // cells under ground: past that the ones seen longest ago are let go
const AT_ONCE = 64;   // cells gone over between two looks at the clock

const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z));

/**
 * @param {object} memory - from openMemory
 * @param {object} options
 * @param {(x: number, y: number, z: number) => number|null} options.skyAt - the daylight in a cell, 0 to 15, or null where that isn't known
 * @param {(name: string) => boolean} options.isSolid - whether a block of this name fills its cell
 * @param {(name: string) => boolean} options.isGround - whether it is ground the world made
 * @param {(opening: {x, y, z, down: boolean}) => void} options.onFound - told of each opening not known before
 */
export function createCaveOpenings({ cells, places }, { skyAt, isSolid, isGround, onFound }) {
    let seen = [];       // looks that have ended, still to be gone over
    let inside = [];     // cells under ground that were seen from outside, each with its daylight
    const caves = [];    // boxes round what was seen of each cave that has its opening: more of it is no other
    const isDug = ({ x, y, z }) => cells.tagOf(x, y, z) === 'dug';

    /** Whether the bot remembers natural ground over a cell, and nothing else under that. */
    function isUnderGround({ x, y, z }) {
        const roof = cells.firstOver(x, y, z, ROOF, isSolid);
        return Boolean(roof) && isGround(roof.name) && !OWN_BLOCK_TAGS.has(cells.tagOf(x, roof.y, z));
    }

    const hasFloor = ({ x, y, z }) => isSolid(cells.read(x, y - 1, z) ?? 'air');
    /** Where one would go in: the brightest cell near what is deep in, on a floor if there is one; or null when the mouth was out of view. */
    function mouthOf(deep, cave) {
        const brightness = cell => cell.sky + (hasFloor(cell) ? 2 : 0);
        return inside.filter(cell => cell.sky > DEEP && gapTo(cave, cell) <= MOUTH && deep.some(other => apart(cell, other) <= MOUTH))
            .reduce((best, cell) => (best && brightness(best) >= brightness(cell) ? best : cell), null);
    }

    /** Whether a cell is deep in a cave whose opening is known. That is then seen to reach this far. */
    function isInKnownCave(cell) {
        const cave = cell.sky <= DEEP && caves.find(box => gapTo(box, cell) <= TOGETHER);
        if (cave) growBox(cave, boxOf(cell));
        return Boolean(cave);
    }

    /** What the cells seen so far come to. */
    function judge() {
        for (const deep of together(inside.filter(({ sky }) => sky <= DEEP), TOGETHER)) {
            const cave = deep.reduce((box, cell) => growBox(box, boxOf(cell)), boxOf(deep[0]));
            const mouth = deep.length < ENOUGH ? null : mouthOf(deep, cave);
            if (!mouth) continue;
            const { x, y, z } = mouth;
            const opening = { x, y, z, down: Math.min(...deep.map(cell => cell.y)) <= y - LOWER };
            if (places.noteOpening(opening).isNew) onFound(opening);
            caves.push(cave);
            inside = inside.filter(cell => !isInKnownCave(cell));
        }
    }

    /** Goes over some of a look's cells: first which are under ground, then the daylight in those. After the last it judges what it saw. */
    function step(look) {
        const { eye, open, under, lit } = look;
        if (look.next < open.length) {
            for (const end = Math.min(open.length, look.next + AT_ONCE * 3); look.next < end; look.next += 3) {
                const cell = { x: open[look.next], y: open[look.next + 1], z: open[look.next + 2] };
                if (isUnderGround(cell) && !isDug(cell)) under.push(cell);
            }
            return;
        }
        // On Bedrock the daylight is worked out, so it is asked for only here, where there is ground overhead.
        if (under.length && (skyAt(Math.floor(eye.x), Math.floor(eye.y), Math.floor(eye.z)) ?? 0) >= OUTSIDE) {
            lit.push(...under.splice(0, AT_ONCE).map(cell => ({ ...cell, sky: skyAt(cell.x, cell.y, cell.z) ?? SKY })));
            if (under.length) return;
            inside = [...inside, ...lit.filter(cell => !isInKnownCave(cell))].slice(-MOST_KEPT);
            judge();
        }
        seen.shift();
    }

    return {
        /** A look round has ended: where it was from, and the cells it saw to be open that were never seen before, as x, y, z in turn. */
        looked(eye, open) { if (open.length) seen.push({ eye, open, next: 0, under: [], lit: [] }); },

        /** Whether there are looks left to go over. */
        get busy() { return seen.length > 0; },

        /** Goes over what the looks saw, for as long as `hasTime` says so, and a little in any case. */
        work(hasTime) {
            do {
                if (!seen.length) return;
                step(seen[0]);
            } while (hasTime());
        },
    };
}
