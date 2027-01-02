// SPDX-License-Identifier: CC0-1.0
// A pickaxe for digging rock, and the iron one kept out of it.
//
// A stone pickaxe costs three stones and two sticks and digs 131 blocks; an iron one costs three ingots, digs 250, and
// is what gold, redstone and diamonds take. A player digging stairs down watches the stone one wear out, makes the next
// one on the spot, and stops when there is nothing to make it from. So here, before each step of such a job (the DIG_TOOL
// slot, src/agent/library/points.js):
//   - with a cheap pickaxe in the bag that isn't nearly worn, or a dear one with plenty of uses, it digs on;
//   - else a new stone one is made, when the bag holds what it takes. A job after those very blocks, with a good iron one and
//     none worn out, makes it only from wood it can spare: the last planks may be for what the bot is to make next;
//   - else a way through rock ends there, and says why and what the bag is short of. Asked for again at that place, it goes on
//     with the iron one: whoever asks knows now what it costs. A job after those very blocks does so at once. Both stop
//     before it breaks.
// A walk, and a dig up to the surface, never ask: they use whatever there is. Stuck recovery asks before it digs rock by hand.
import { countsOf, craftTool, tableNear } from '../storage/craft_tool.js';
import { craftPlan, isLog, isMaking, isPlanks } from '../storage/tool_kit.js';
import { dropsOf } from '../library/bag_room.js';
import { knownBlockAt } from '../library/look_first.js';
import { timedDig } from '../library/mining.js';
import { isNaturalTerrain } from '../library/natural_blocks.js';
import { goToPosition, log } from '../library/skills.js';
import { setTripWay, tripIsCareful, tripWayOf } from '../library/trip_way.js';
import { getNearestFreeSpace } from '../library/world.js';
import { javaNameOf } from '../../utils/mcdata.js';
import { isCheap, isKept, isWorn, usesLeft } from './choose.js';

const KIND = 'pickaxe', MATERIAL = 'stone', NEW = `${MATERIAL}_${KIND}`;
const ENOUGH = 64; // of one thing, to see what else a pickaxe is short of
const FAILED_MS = 60000; // how long a craft that didn't come out is not tried again
const SPARE_PLANKS = 16; // of planks, or logs for them: with this much wood left over, some can be spared
const STONES_FROM = 6; // the most steps dug with what there is to get the stones for a new one
const AGAIN_MS = 300000, AGAIN_NEAR = 16; // within what time and distance a dig that ended is the same one asked for again
const TABLE_SPACE = 3; // how near an open cell has to be for a table to go there: one further off may be behind rock
const BESIDE = [[1, 0], [-1, 0], [0, 1], [0, -1]];

const GO_ON = Object.freeze({ stop: null, made: false });

/** What a new pickaxe is short of: stones and wood, each in words, or null when the bag has enough of it. */
function shortOf(bot, near) {
    const counts = countsOf(bot), table = near(bot);
    const woodless = Object.fromEntries(Object.entries(counts).filter(([name]) => !isPlanks(name) && !isLog(name)));
    const lacks = have => craftPlan(KIND, MATERIAL, have, {}, { table }).missing;
    const missing = more => lacks({ ...counts, ...more });
    return {
        stones: missing({ oak_planks: ENOUGH }), wood: missing({ cobblestone: ENOUGH }),
        /** Whether it takes no planks, or plenty are left. */
        sparesWood: !lacks(woodless) || !missing({ oak_planks: (counts.oak_planks ?? 0) - SPARE_PLANKS }),
        /** Whether what this block drops is all that is short. */
        isGivenBy: block => dropsOf(bot, block).some(name => !missing({ [name]: ENOUGH })),
    };
}

/** A list in words: "a", "a and b". */
const both = parts => parts.filter(Boolean).join(' and ');
const isOre = block => /_ore$/.test(block.name);
const isOrAre = list => (list.length === 1 ? 'is' : 'are');
const withUses = item => `${item.name} (${usesLeft(item)} ${usesLeft(item) === 1 ? 'use' : 'uses'} left)`;

/** What the bag holds of pickaxes, and why none of them digs on. */
function aboutPickaxes(pickaxes) {
    const worn = pickaxes.filter(isWorn), kept = pickaxes.filter(item => !isWorn(item));
    const named = list => both(list.map(withUses));
    return both([
        worn.length && `your ${named(worn)} ${isOrAre(worn)} nearly worn out`,
        kept.length && `your ${named(kept)} ${isOrAre(kept)} kept for the ore that needs ${kept.length === 1 ? 'it' : 'them'}`,
    ]);
}

/** What the same dig does when it is asked for again: a dear pickaxe that isn't worn is used after all. */
function aboutAsking(pickaxes) {
    const kept = pickaxes.filter(item => !isWorn(item));
    return kept.length ? `. Asked for again, the dig goes on with your ${both(kept.map(item => item.name))}` : '';
}

/** What a new one takes that the bag doesn't have, beside what it has. */
function aboutMakings(bot, short) {
    const carried = Object.entries(countsOf(bot)).filter(([name]) => isMaking(name, MATERIAL)).map(([name, count]) => `${count} ${name}`);
    return `A new ${NEW} takes ${both([short.stones, short.wood])}; you carry ${carried.join(', ') || 'nothing it is made of'}`;
}

/**
 * @param {object} bot
 * @param {object} [env] - `actions()`: how many of the bot's actions are over, which tells a dig asked for again from the
 *   same one going on. And stand-ins for the game: `craft` and `tableNear` as for craftTool, and `goBack(bot, spot)`
 * @returns {(blocks: object[], what: {wanted: boolean}) => Promise<{stop: string|null, made: boolean}>} the DIG_TOOL answer
 */
export function pickaxeKeeper(bot, { tableNear: near = tableNear, craft, goBack = walkBack, actions = () => 0, now = Date.now } = {}) {
    const gets = (block, type) => Boolean(block.harvestTools?.[type]);
    let failed = null; // { at, why }: the last craft that didn't come out
    let borrowed = 0; // steps dug for the stones of a new one
    let told = null; // { at, spot, action }: where a dig last ended to keep a pickaxe, or went on with it after that

    /** Whether a dig that ended here to keep a pickaxe has been asked for again. What it then does counts as the same dig. */
    function isAskedAgain() {
        const spot = bot.entity.position;
        if (!told || told.action === actions() || now() - told.at > AGAIN_MS || told.spot.distanceTo(spot) > AGAIN_NEAR) return false;
        Object.assign(told, { at: now(), spot: spot.clone() });
        return true;
    }

    /** Makes one, and comes back to the spot: why there is none, or whether it is back. What is said on the way stays out of the result. */
    async function makeOne(had, stay) {
        const from = bot.entity.position.clone(), said = bot.output;
        const { problem, isBack } = await onFoot(bot, async () => {
            if (!near(bot) && !getNearestFreeSpace(bot, 1, TABLE_SPACE)) await makeSpace(bot);
            const problem = await craftTool(bot, KIND, MATERIAL, { craft, tableNear: near });
            return { problem, isBack: Boolean(problem) || stay || await goBack(bot, from) };
        });
        bot.output = said;
        if (bot.interrupt_code) return { problem: null, isBack: true }; // the job ends by itself
        if (problem) failed = { at: now(), why: problem.replace(/\.$/, '') };
        else log(bot, had ? `Your ${had.name} was nearly worn out, so you made a new ${NEW}.` : `You made a ${NEW} for it.`);
        return { problem, isBack };
    }

    return async function ready(blocks, { wanted = false } = {}) {
        const rock = blocks.find(block => gets(block, bot.registry.itemsByName[NEW]?.id) && (wanted || !isOre(block)));
        if (!rock || bot.game?.gameMode === 'creative') return GO_ON;
        const pickaxes = bot.inventory.items().filter(item => item.name.endsWith(`_${KIND}`) && gets(rock, item.type));
        if (pickaxes.some(item => !isWorn(item) && !isKept(item))) { borrowed = 0; told = null; return GO_ON; }

        const short = shortOf(bot, near), isShort = Boolean(short.stones || short.wood);
        const spent = pickaxes.find(item => isWorn(item) && isCheap(item)), isAble = pickaxes.some(item => !isWorn(item));
        if (wanted && isAble && !spent && !short.sparesWood) return GO_ON;
        const isFull = bot.inventory.emptySlotCount?.() === 0;
        let why;
        if (isShort) {
            if (short.isGivenBy(rock) && borrowed++ < STONES_FROM) return GO_ON;
            why = aboutMakings(bot, short);
        } else if (isFull) {
            if (spent) return GO_ON; // it leaves its slot when it breaks
            why = `To make a new ${NEW} you need a free slot in your bag`;
        } else {
            if (!failed || now() - failed.at >= FAILED_MS) {
                const { problem, isBack } = await makeOne(spent, wanted);
                if (!problem) return { stop: isBack ? null : 'there was no way back from the crafting table to where you were digging', made: true };
            }
            why = `Making a new ${NEW} failed: ${failed.why}`;
        }
        if (!pickaxes.length || (wanted && (spent || isAble)) || (isAble && isAskedAgain())) return GO_ON;
        told = { at: now(), spot: bot.entity.position.clone(), action: actions() };
        return { stop: `${aboutPickaxes(pickaxes)}. ${why}${aboutAsking(pickaxes)}`, made: false };
    };
}

/** Digs out a cell beside the bot's feet, for a table, where nothing is open but what the bot stands in: by hand if it has to. */
async function makeSpace(bot) {
    const feet = bot.entity.position.offset(0, 0.01, 0).floored();
    for (const [x, z] of BESIDE) {
        const cell = feet.offset(x, 0, z), block = knownBlockAt(bot, cell);
        if (block?.boundingBox !== 'block' || isOre(block) || !isNaturalTerrain(javaNameOf(block.name))) continue;
        try {
            await bot.tool.equipForBlock(block);
            await timedDig(bot, block, true);
            await bot.lookAt(cell.offset(0.5, 0, 0.5), true); // the ground there, for the table to stand on
            return;
        } catch (error) {
            if (bot.interrupt_code) return;
            console.warn(`[tool care] No place for a table at ${cell}: ${error.message}`);
        }
    }
}

/** Does something whose walks dig and put down nothing: there is no pickaxe yet to dig a way to a table with. */
async function onFoot(bot, act) {
    const way = tripWayOf(bot), careful = tripIsCareful(bot);
    setTripWay(bot, 'walk', { careful });
    try { return await act(); } finally { setTripWay(bot, way, { careful }); }
}

/** Walks back to the spot the bot dug at, when making the pickaxe took it away. */
async function walkBack(bot, spot) {
    const isThere = () => {
        const at = bot.entity.position;
        return Math.floor(at.x) === Math.floor(spot.x) && Math.floor(at.z) === Math.floor(spot.z) && Math.abs(at.y - spot.y) < 2;
    };
    return isThere() || (await goToPosition(bot, spot.x, spot.y, spot.z, 0) && isThere());
}
