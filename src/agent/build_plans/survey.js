// SPDX-License-Identifier: CC0-1.0
// Looks a building over, outside and in, and says what it is made of.
//
//   survey(bot, { from, box, most })   walks round it and through it, and gives its blocks as it saw them
//
// The bot knows only what it has seen, and a house seen from the road is one wall and half a roof. So it goes from place to
// place, each time to the one it sees the most from of what it hasn't seen yet, by the line of sight through what it knows
// (stand.js), looks there, and is done when no place shows it more. Where the building ends is asked again after each look
// (extent.js), since a wall it finds behind the house is part of it. It digs nothing, puts nothing down, and goes in by the door.
//
// What it only remembers it looks at again: a creeper may have been there since. How a block is turned is noted as it is
// seen, because memory keeps the kind of an ordinary block and not that.
import Vec3 from 'vec3';
import pf from 'mineflayer-pathfinder';
import * as skills from '../library/skills.js';
import * as mc from '../../utils/mcdata.js';
import { assertActionOwner } from '../action_context.js';
import { editionOf } from '../edition/index.js';
import { ask } from '../framework/index.js';
import { isCanopy, isNaturalTerrain, isTrunk } from '../library/natural_blocks.js';
import { setTripWay, tripIsCareful, tripWayOf } from '../library/trip_way.js';
import { EYE_HEIGHT } from '../library/turned_blocks.js';
import { WORLD_MEMORY } from '../memory/points.js';
import { createTreeJudge } from '../neighbor/trees.js';
import { reportSkillProgress } from '../skill_progress.js';
import { extentFrom, isIn, partsWithin, sidesOf, spotsIn } from './extent.js';
import { keyOf } from './plan.js';
import { seenAt } from './build.js';
import { isClearLine } from './stand.js';

const ROUND = 6;            // blocks round the building the bot may stand in to look at it
const FAR = 24;             // blocks: a wall further off isn't looked at from there
const WALKS = 40;           // from one place to the next, for the largest building
const LOOKS = 14;           // from one place
const TAKEN_IN = 0.94;      // cosine of the angle round a look (20 degrees) in which anything in view has been seen
const SAMPLE = 240;         // spots a place is judged by, when more are left
const PLACES = 90;          // places judged at a time, the nearest first
const MISSES = 3;           // looks at a spot that didn't show it, before it is let be
const BEHIND_DOOR = 40;     // what a doorway is worth with a room behind it that the bot knows nothing of
const A_LAYER = 4096;       // spots read before others get a turn

const LIQUIDS = /^(water|lava|bubble_column|flowing_water|flowing_lava)$/;
const HUNG = /torch$|_sign$|lantern$|_button$|_banner$|^lever$|^ladder$|trapdoor$|_carpet$|^flower_pot$|^potted_|candle|^bell$|_head$|_skull$|^tripwire|^scaffolding$|pressure_plate$/;
const WAYS = /_fence$|_fence_gate$|_wall$|^dirt_path$|^grass_path$|^farmland$|rail$|^(wheat|carrots|potatoes|beetroots|sugar_cane|bamboo|cactus|melon|pumpkin|sweet_berry_bush|kelp|kelp_plant)$|_stem$|_sapling$|^redstone_wire$/;

const at = ({ x, y, z }) => new Vec3(x, y, z);
const middle = ({ x, y, z }) => new Vec3(x + 0.5, y + 0.5, z + 0.5);
const isDoorway = ({ name, states }) => /_door$/.test(name) && states?.half !== 'upper';
const grown = ({ min, max }, by, down = by, up = by) => ({ min: { x: min.x - by, y: min.y - down, z: min.z - by }, max: { x: max.x + by, y: max.y + up, z: max.z + by } });

/** What the bot knows of the spots round a building, each block with how it is turned as far as that was seen. */
function noticing(bot) {
    const known = new Map(), edition = editionOf(bot.registry), memory = ask(bot, WORLD_MEMORY);
    const read = (x, y, z) => { const spot = known.get(keyOf({ x, y, z })); return spot && { name: spot.name, placedLeaves: spot.states ? spot.states.persistent === 'true' : null }; };
    const trees = createTreeJudge({ read, own: (x, y, z) => Boolean(memory?.tagOf?.(x, y, z)) });
    return {
        /** Reads one spot, unless it was seen already. Whether it is seen now. */
        note(spot) {
            const key = keyOf(spot), before = known.get(key);
            if (before?.live) return true;
            const block = seenAt(bot, spot);
            if (!block) return false;
            const live = block.rememberedAt === undefined, turned = live || block.stateRemembered !== false;
            const states = turned ? Object.fromEntries(Object.entries(edition.builderProps(block)).map(([key, value]) => [key, String(value)])) : null;
            known.set(key, { name: mc.isAir(block.name) ? 'air' : mc.javaNameOf(block.name), states, live, body: block.boundingBox !== 'empty' });
            return live;
        },
        of: spot => known.get(keyOf(spot)) ?? null,
        isLive: spot => known.get(keyOf(spot))?.live === true,
        /** Whether nothing is seen through a spot: a block fills it, or nobody knows what does. A door is opened. */
        isBlocked(x, y, z) { const spot = known.get(keyOf({ x, y, z })); return !spot || (spot.body && !/glass|_pane$|_door$|_fence|leaves$|^iron_bars$|^ladder$|chain$/.test(spot.name)); },
        /** Whether a player's body goes through there. */
        isOpen(x, y, z) { const spot = known.get(keyOf({ x, y, z })); return Boolean(spot) && (!spot.body || /_door$/.test(spot.name)) && !LIQUIDS.test(spot.name); },
        isFloor(x, y, z) { return known.get(keyOf({ x, y, z }))?.body === true; },
        /** What a spot is to a building (extent.js). */
        kindAt(x, y, z) {
            const spot = known.get(keyOf({ x, y, z }));
            if (!spot) return null;
            const { name, body } = spot;
            if (name === 'air' || LIQUIDS.test(name)) return 'open';
            if (isTrunk(name)) return trees.isTree(x, y, z, name) ? 'tree' : 'made';
            if (isCanopy(name) && name.endsWith('_leaves')) return spot.states?.persistent === 'true' ? 'made' : 'tree';
            if (isNaturalTerrain(name)) return memory?.belongsToSomeone?.(x, y, z) && body ? 'made' : body ? 'land' : 'open';
            return HUNG.test(name) ? 'hung' : WAYS.test(name) ? 'way' : 'made';
        },
    };
}

/** The places to look from, by what is known: every spot round the building and in it where a player can stand, thinned out. */
function placesIn(box, seen) {
    const { x: wide, z: long } = sidesOf(box), step = Math.max(2, Math.ceil(Math.max(wide, long) / 8)), places = [];
    for (const { x, y, z } of spotsIn(grown(box, ROUND, 5, 1))) {
        if (isIn(box, { x, y, z }) ? (x + z) % 2 : (x % step || z % step)) continue;
        if (seen.isFloor(x, y - 1, z) && seen.isOpen(x, y, z) && seen.isOpen(x, y + 1, z)) places.push({ x, y, z });
    }
    return places;
}

/**
 * @param {object} bot
 * @param {{from?: object, box?: {min: object, max: object}, most: number}} what - from: a block of the building, whose end is looked
 *   for. box: what to look over, when somebody said where it ends. most: how long a side may be
 * @returns {Promise<{blocks?: object[], box?: object, unknown?: object[], none?: boolean, tooLarge?: boolean, stopped?: boolean}>}
 *   blocks: `{ x, y, z, name, states }` with Java's names, `states` null when nobody saw how it is turned. unknown: the spots in the
 *   box that it couldn't see
 */
export async function survey(bot, { from, box: given, most }) {
    const seen = noticing(bot), missed = new Map(), been = new Set(), said = bot.output ?? '';
    const before = tripWayOf(bot), careful = tripIsCareful(bot);
    let box = given ?? { min: from, max: from }, found = given ? { box: given } : null;

    /** Reads what is in sight now of the building and round it, and works out anew how far it goes. */
    async function takeIn() {
        for (let grew = true; grew;) {
            let count = 0;
            for (const spot of spotsIn(grown(box, ROUND, 5, 3))) {
                seen.note(spot);
                if (++count % A_LAYER === 0) await new Promise(resolve => setImmediate(resolve));
            }
            assertActionOwner(bot);
            if (given) return;
            found = extentFrom(from, seen.kindAt, most);
            if (found.none || found.tooLarge) return;
            grew = !['min', 'max'].every(end => isIn(box, found.box[end]));
            box = found.box;
        }
    }
    /** What is still to be looked at: spots not seen on this walk, but for those no look has shown and those walled in on every side. */
    const toSee = () => [...spotsIn(grown(box, 1, 0))].filter(spot => !seen.isLive(spot) && (missed.get(keyOf(spot)) ?? 0) < MISSES);
    const seesFrom = eye => spot => { const aim = middle(spot); return eye.distanceTo(aim) <= FAR && isClearLine(eye, aim, seen.isBlocked); };

    /** The best place to go to next, or null when none shows more. */
    function nextPlace(left) {
        const sample = left.length > SAMPLE ? left.filter((_, i) => i % Math.ceil(left.length / SAMPLE) === 0) : left, here = bot.entity.position;
        const places = placesIn(box, seen).filter(place => !been.has(keyOf(place))).map(place => ({ place, off: here.distanceTo(at(place)), gain: 0 }));
        for (const spot of spotsIn(box)) {
            const door = seen.of(spot);
            if (!door || !isDoorway(door) || been.has(keyOf(spot))) continue;
            const isUnknown = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => !seen.of({ x: spot.x + dx, y: spot.y, z: spot.z + dz }));
            if (isUnknown) places.push({ place: spot, off: here.distanceTo(at(spot)), gain: BEHIND_DOOR });
        }
        let best = null;
        for (const each of places.sort((a, b) => b.gain - a.gain || a.off - b.off).slice(0, PLACES)) {
            const eye = at(each.place).offset(0.5, EYE_HEIGHT, 0.5);
            const worth = (each.gain + sample.filter(seesFrom(eye)).length) / (8 + each.off);
            if (worth > (best?.worth ?? 0)) best = { ...each, worth };
        }
        return best?.place ?? null;
    }

    /** Turns to what is left to see from here, a part of it at a time. */
    async function lookRound() {
        const eye = bot.entity.position.offset(0, bot.entity.eyeHeight ?? EYE_HEIGHT, 0);
        let left = toSee().filter(seesFrom(eye));
        for (let look = 0; look < LOOKS && left.length && !bot.interrupt_code; look++) {
            const aim = middle(left[0]);
            await bot.lookAt(aim);
            assertActionOwner(bot);
            const way = aim.minus(eye).normalize(), isTaken = (spot, i) => i === 0 || middle(spot).minus(eye).normalize().dot(way) > TAKEN_IN;
            for (const spot of left.filter(isTaken)) if (!seen.note(spot)) missed.set(keyOf(spot), (missed.get(keyOf(spot)) ?? 0) + 1);
            left = left.filter((spot, i) => !isTaken(spot, i));
        }
    }

    try {
        setTripWay(bot, 'walk', { careful });
        await bot.lookAt(middle(from ?? { x: (box.min.x + box.max.x) / 2, y: box.min.y, z: (box.min.z + box.max.z) / 2 }));
        await takeIn();
        for (let walk = 0; walk < WALKS && !found.none && !found.tooLarge && !bot.interrupt_code; walk++) {
            await lookRound();
            await takeIn();
            const place = found.none || found.tooLarge ? null : nextPlace(toSee());
            if (!place) break;
            been.add(keyOf(place));
            try {
                await skills.goToGoal(bot, new pf.goals.GoalNear(place.x, place.y, place.z, seen.of(place)?.name.endsWith('_door') ? 0 : 1));
            } catch (error) {
                assertActionOwner(bot);
                if (bot.interrupt_code) throw error; // no way there: it looks from where it got to
            }
            reportSkillProgress(bot, 'Looking the building over');
        }
    } finally {
        setTripWay(bot, before, { careful });
        bot.output = said;
    }
    if (found.none || found.tooLarge) return found;
    if (bot.interrupt_code) return { stopped: true };
    const { own, unknown } = partsWithin(box, seen.kindAt);
    return { box, unknown, blocks: own.map(spot => { const { name, states } = seen.of(spot); return { ...spot, name, states }; }) };
}
