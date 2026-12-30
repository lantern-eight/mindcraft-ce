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
import { lookAround } from '../perception/look_around.js';
import { reportSkillProgress } from '../skill_progress.js';
import { extentFrom, footing, isIn, likely, partsWithin, sidesOf, spotsIn } from './extent.js';
import { movementsForTrip, walkAsBuilder } from './climb.js';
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
const BEHIND_DOOR = 40;     // what a doorway is worth with a room behind it that the bot knows nothing of, and the head of a ladder with one round it
const AHEAD_MS = 1500;      // for finding a way to a place, before it is gone to
const AHEAD_INSIDE_MS = 4000; // the same into a room: the way there may lead all round the house
const LONGER = 4;           // times as long when nothing else is left, for the places it didn't get to at first
const WALK_MS = 60_000;     // for one walk: something in the way can keep it going to and fro
const WHILE_INSIDE = 4;     // how much more a place in the building is worth to a bot that is in it: it needn't come in again
const ROUND_ABOUT = 40;     // blocks longer than the straight way a walk may be: round the house to its door
const BESIDE = 2;           // blocks round a place there is no way to
const AT_ITS_FEET = -0.9;   // radians: far enough down to see the ground it could step onto, below an edge too
const DEEP = 8;             // blocks a building may stand in the ground
const A_LAYER = 4096;       // spots read before others get a turn

const LIQUIDS = /^(water|lava|bubble_column|flowing_water|flowing_lava)$/;
const HUNG = /torch$|_sign$|lantern$|_button$|_banner$|^lever$|^ladder$|trapdoor$|_carpet$|^flower_pot$|^potted_|candle|^bell$|_head$|_skull$|^tripwire|^scaffolding$|pressure_plate$/;
const WAYS = /_fence$|_fence_gate$|_wall$|^dirt_path$|^grass_path$|^farmland$|rail$|^(wheat|carrots|potatoes|beetroots|sugar_cane|bamboo|cactus|melon|pumpkin|sweet_berry_bush|kelp|kelp_plant)$|_stem$|_sapling$|^redstone_wire$/;

const at = ({ x, y, z }) => new Vec3(x, y, z);
const middle = ({ x, y, z }) => new Vec3(x + 0.5, y + 0.5, z + 0.5);
const isWhole = ({ shapes }) => shapes?.length === 1 && shapes[0].every((edge, i) => edge === (i < 3 ? 0 : 1));
const BESIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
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
            known.set(key, { name: mc.isAir(block.name) ? 'air' : mc.javaNameOf(block.name), states, live, body: block.boundingBox !== 'empty', whole: isWhole(block) });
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

/** The places to look from, by what is known: every spot round the building and in it where a player can stand, but for treetops, thinned out. */
function placesIn(box, seen) {
    const { x: wide, z: long } = sidesOf(box), step = Math.max(2, Math.ceil(Math.max(wide, long) / 8)), places = [];
    for (const { x, y, z } of spotsIn(grown(box, ROUND, 5, 1))) {
        if (isIn(box, { x, y, z }) ? (x + z) % 2 : (x % step || z % step)) continue;
        if (seen.isFloor(x, y - 1, z) && seen.isOpen(x, y, z) && seen.isOpen(x, y + 1, z) && seen.kindAt(x, y - 1, z) !== 'tree') places.push({ x, y, z });
    }
    return places;
}

/**
 * @param {object} bot
 * @param {{from?: object, box?: {min: object, max: object}, most: number}} what - from: a block of the building, whose end is looked
 *   for. box: what to look over, when somebody said where it ends. most: how long a side may be
 * @returns {Promise<{blocks?: object[], box?: object, unknown?: object[], guessed?: number, none?: boolean, tooLarge?: boolean, noWay?: boolean, stopped?: boolean}>}
 *   blocks: `{ x, y, z, name, states }` with Java's names, `states` null when nobody saw how it is turned. unknown: the spots in the
 *   box that it couldn't see and can't say, but for those in the ground. guessed: how many of the blocks nobody can see, and are
 *   taken to be like those beside or over them. noWay: it got to no place to look from but the one it stood in
 */
export async function survey(bot, { from, box: given, most }) {
    const seen = noticing(bot), missed = new Map(), been = new Set(), said = bot.output ?? '';
    const before = tripWayOf(bot), careful = tripIsCareful(bot), stood = new Set();
    let tried = 0, reached = 0, patience = 1;
    const failed = []; // the places it didn't get to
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
    /** What is still to be looked at: spots not seen on this walk, but for those that look after look didn't show. */
    const toSee = () => [...spotsIn(grown(box, 1, 0))].filter(spot => !seen.isLive(spot) && (missed.get(keyOf(spot)) ?? 0) < MISSES);
    const seesFrom = eye => spot => { const aim = middle(spot); return eye.distanceTo(aim) <= FAR && isClearLine(eye, aim, seen.isBlocked); };

    /** The best place to go to next, or null when none shows more. */
    function nextPlace(left) {
        const sample = left.length > SAMPLE ? left.filter((_, i) => i % Math.ceil(left.length / SAMPLE) === 0) : left, here = bot.entity.position, inside = isIn(box, here.floored());
        const places = placesIn(box, seen).filter(place => !been.has(keyOf(place))).map(place => ({ place, off: here.distanceTo(at(place)), gain: 0 }));
        for (const spot of spotsIn(box)) {
            const door = seen.of(spot), isLadder = door?.name === 'ladder', { x, y, z } = spot;
            if (!door || !(isLadder || isDoorway(door)) || been.has(keyOf(spot)) || (isLadder && seen.of({ x, y: y + 1, z })?.name === 'ladder')) continue;
            // From below nobody sees the floor a ladder leads up to, so no place up there is known until the bot has put its head through.
            const behind = BESIDES.map(([dx, dz]) => ({ x: x + dx, y: isLadder ? y + 1 : y, z: z + dz })).find(beside => !seen.of(beside));
            if (behind) places.push({ place: isLadder ? spot : behind, door: spot, off: here.distanceTo(at(spot)), gain: BEHIND_DOOR });
        }
        let best = null;
        for (const each of places.sort((a, b) => b.gain - a.gain || a.off - b.off).slice(0, PLACES)) {
            const eye = at(each.place).offset(0.5, EYE_HEIGHT, 0.5);
            const worth = (each.gain + sample.filter(seesFrom(eye)).length) * (inside && isIn(box, each.place) ? WHILE_INSIDE : 1) / (8 + each.off);
            if (worth > (best?.worth ?? 0)) best = { ...each, worth };
        }
        return best;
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

    /** Goes to a place if there is a way. Without a look ahead a walk to a spot nobody gets to goes on trying for a minute. */
    async function goTo(place, near) {
        const goal = new pf.goals.GoalNear(place.x, place.y, place.z, near), movements = movementsForTrip(bot);
        const isThereAWay = async () => !movements || (await skills.searchPath(bot, movements, goal, patience * (isIn(box, place) ? AHEAD_INSIDE_MS : AHEAD_MS)))?.status === 'success';
        const here = keyOf(bot.entity.position.floored());
        let timer = null;
        try {
            if (!await isThereAWay()) {
                // It has looked at the building and may never have looked at the ground it stands on.
                if (stood.has(here)) return false;
                stood.add(here);
                if (!await lookAround(bot, { since: Date.now(), pitch: AT_ITS_FEET }) || !await isThereAWay()) return false;
            }
            assertActionOwner(bot);
            const start = Date.now();
            timer = setInterval(() => { if (Date.now() - start > WALK_MS) bot.pathfinder.setGoal(null); }, 1000);
            return await skills.goToGoal(bot, goal) !== false;
        } catch (error) {
            assertActionOwner(bot);
            if (bot.interrupt_code) throw error;
            return false;
        } finally {
            clearInterval(timer);
        }
    }

    const endWalks = walkAsBuilder(bot, () => 100), { pathfinder } = bot, far = pathfinder?.searchRadius;
    if (pathfinder) pathfinder.searchRadius = ROUND_ABOUT;
    try {
        setTripWay(bot, 'walk', { careful });
        await bot.lookAt(middle(from ?? { x: (box.min.x + box.max.x) / 2, y: box.min.y, z: (box.min.z + box.max.z) / 2 }));
        await takeIn();
        for (let walk = 0; walk < WALKS && !found.none && !found.tooLarge && !bot.interrupt_code; walk++) {
            await lookRound();
            await takeIn();
            if (found.none || found.tooLarge) break;
            let next = nextPlace(toSee());
            if (!next && failed.length && patience === 1) {
                // It knows more by now, and what stood in the way may have gone on.
                for (const key of failed) been.delete(key);
                patience = LONGER;
                next = nextPlace(toSee());
            }
            if (!next) break;
            const { place, door } = next;
            been.add(keyOf(door ?? place));
            tried++;
            if (await goTo(place, door ? 0 : 1)) reached++;
            else {
                // Where one place can't be got to, as in a neighbor's yard, those right beside it can't either.
                const out = door ? [door] : [...spotsIn(grown({ min: place, max: place }, BESIDE))].filter(near => keyOf(near) === keyOf(place) || !been.has(keyOf(near)));
                for (const each of out) { been.add(keyOf(each)); failed.push(keyOf(each)); }
            }
            reportSkillProgress(bot, 'Looking the building over');
        }
    } finally {
        setTripWay(bot, before, { careful });
        endWalks();
        if (pathfinder) pathfinder.searchRadius = far;
        bot.output = said;
    }
    if (found.none || found.tooLarge) return found;
    if (bot.interrupt_code) return { stopped: true };
    if (tried && !reached && !given) return { noWay: true }; // so how far the building goes is not known either
    const { own, unknown, buried } = partsWithin(box, seen.kindAt), as = new Map(own.map(spot => [keyOf(spot), { spot, like: spot }])); // like: where its block was seen
    const of = spot => { const { name, states } = seen.of(spot); return { name, states }; };
    const bodyAt = spot => { const like = as.get(keyOf(spot))?.like; return like && seen.isFloor(like.x, like.y, like.z) ? JSON.stringify(of(like)) : null; };
    let left = unknown;
    const settle = guesses => { for (const guess of guesses) as.set(keyOf(guess.spot), guess); left = left.filter(spot => !as.has(keyOf(spot))); };
    settle(likely(left, bodyAt));
    settle(footing(left, {
        bodyAt, isWhole: spot => seen.of(as.get(keyOf(spot)).like).whole, isOpen: ({ x, y, z }) => seen.isOpen(x, y, z),
        // Or what lies under such land.
        isGround: ({ x, y, z }) => { let up = y; while (up < y + DEEP && seen.kindAt(x, up, z) === null) up++; return seen.kindAt(x, up, z) === 'land' && !as.has(keyOf({ x, y: up, z })); },
    }));
    return { box, unknown: left.filter(spot => !buried.has(keyOf(spot))), guessed: unknown.length - left.length, blocks: [...as.values()].map(({ spot, like }) => ({ ...spot, ...of(like) })) };
}
