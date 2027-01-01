// SPDX-License-Identifier: CC0-1.0
// Stuck recovery as a module of the agent: when it is on, and what it sets up.
//
// It is behind its own setting (`stuck_recovery`) and needs nothing else from this fork. It answers the
// walk's last resorts (the LAST_RESORTS slot, library/points.js), which every walk in skills.js is made through.
// With fair play on, the routes they open are planned by fair legs like any other, and a place the bot backed out of is one
// its legs go round for a while.
import { ask, defineModule, runAlone } from '../framework/index.js';
import { DIG } from '../body/points.js';
import { editionOf } from '../edition/index.js';
import { javaNameOf } from '../../utils/mcdata.js';
import { knownBlockAt } from '../library/look_first.js';
import { readyToDig } from '../library/dig_tool.js';
import { timedDig } from '../library/mining.js';
import { isNaturalTerrain } from '../library/natural_blocks.js';
import { LAST_RESORTS } from '../library/points.js';
import { isWaterBlock } from '../library/skills.js';
import { fairLegsOf } from '../legs/points.js';
import { PROTECTOR } from '../neighbor/points.js';
import { createHandDig, isWithoutTool, PLAIN_ROCK } from './hand_dig.js';
import { allowFall, fallsFor } from './drops.js';
import { createLadder } from './ladder.js';
import { heldInBy } from './pocket.js';
import convoManager from '../conversation.js';
import Vec3 from 'vec3';
import { stuckHolder } from '../action/stuck_hold.js';

// What the model is told of a block it built itself and may not break so: the order that does, and how a bot shut in gets out.
const WALK_OUT = 'If it shuts you in, just walk out (!goToSurface, or !goToCoordinates to a place outside): a walk that finds no other way takes down what it must.';
const OWN_HINT = `You built it yourself: to take down that one block, use !breakBlockAt. Otherwise leave it standing, or go another way. ${WALK_OUT}`;
// The same of a block built for another bot, and for a player.
const BOTS_HINT = ({ owner }) => `It is ${owner}'s: leave it standing, or go another way. ${WALK_OUT}`;
const PLAYERS_HINT = ({ owner, x, y, z }) => `It is ${owner}'s: leave it standing, or ask them (they can let you break it by typing !allowBreak ${x}, ${y}, ${z}), or go another way. ${WALK_OUT}`;

const DROP_MS = 800; // how long what the lid drops takes to fall into the bot's hands

// Where what a lid holds back would come in from: over it, and from beside it.
const ROUND_A_LID = [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
/** Whether water or lava, as far as the bot knows, would run in where a lid is opened, or something fall in from over it. */
function holdsBack(bot, lid) {
    return ROUND_A_LID.some(([x, y, z]) => {
        const block = knownBlockAt(bot, lid.position.offset(x, y, z));
        if (!block) return false;
        return isWaterBlock(block) || ['water', 'lava'].includes(javaNameOf(block.name)) || (y > 0 && editionOf(bot.registry).fallsUnheld(block));
    });
}

// The most open cells of a hole that is only a hole: a pit dug down by a few steps, and less than the smallest room to walk about in.
const HOLE_CELLS = 6;
const NEXT_TO = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
/** Whether the bot is in a small hole with solid blocks all round it, as far as it knows. */
function isInHole(bot) {
    const feet = bot.entity.position.offset(0, 0.01, 0).floored();
    const open = [feet, feet.offset(0, 1, 0)], seen = new Set(open.map(String));
    for (const cell of open) for (const [x, y, z] of NEXT_TO) {
        const next = cell.offset(x, y, z);
        if (seen.has(String(next)) || knownBlockAt(bot, next)?.boundingBox === 'block') continue;
        if (open.length === HOLE_CELLS) return false;
        seen.add(String(next));
        open.push(next);
    }
    return true;
}

const GROUND_OVER = 24; // blocks over the bot that are looked at for the land it is under
/**
 * Whether the bot is deep in the land's own rock, in a cave or in a stair it dug: with no daylight near, as its legs have
 * it. One that was so still is for as long as it knows of the land's ground over its head, rock or the soil on it: the last
 * steps of its way out, which have rock beside them yet.
 */
function isUnderRock(bot, was = false) {
    if (fairLegsOf(bot)?.underground?.() != null) return true;
    if (!was) return false;
    const head = bot.entity.position.offset(0, 1.01, 0).floored();
    for (let up = 1; up <= GROUND_OVER; up++) {
        const block = knownBlockAt(bot, head.offset(0, up, 0));
        if (block?.boundingBox === 'block' && isNaturalTerrain(javaNameOf(block.name))) return true;
    }
    return false;
}

/**
 * Digs the block right over the head of a bot in a closed hole, when the walk may take it down: the
 * bot's own, set there on nobody's asking, or another bot's once nothing else led out. A bot with room about it is not held in by its roof, and what holds water, lava or sand
 * back stays.
 * What it drops comes down on the bot, which may need it to climb on. A dig refused or cut short leaves the rest to the
 * walk.
 */
async function openLid(bot, handDig) {
    const whose = cell => ask(bot, PROTECTOR)?.whose?.(cell) ?? {};
    await handDig.digFor(bot, async () => {
        const lid = knownBlockAt(bot, bot.entity.position.offset(0, 2, 0));
        if (lid?.boundingBox !== 'block' || !isInHole(bot) || holdsBack(bot, lid) || !handDig.takesDown(bot, { ...lid.position, ...whose(lid.position) })) return;
        try {
            await bot.tool?.equipForBlock?.(lid);
            await timedDig(bot, lid, true);
            await new Promise(resolve => setTimeout(resolve, DROP_MS));
        } catch (error) {
            if (bot.interrupt_code) return;
            console.warn('[stuck recovery] The lid over the bot would not open:', error.message);
        }
    });
}

/**
 * Makes a pickaxe for the rock around the bot, when it has none to spare and the bag holds what one takes. With `ifNone`, only
 * where the walk would dig some of that rock by hand, and not in water: what it puts down there, a table too, may be washed away.
 */
async function makePickaxe(bot, { ifNone = false } = {}) {
    const feet = bot.entity.position.offset(0, 0.01, 0).floored();
    const around = [feet, feet.offset(0, 1, 0)].flatMap(cell => NEXT_TO.map(([x, y, z]) => knownBlockAt(bot, cell.offset(x, y, z))));
    if (ifNone && (bot.entity.isInWater || !around.some(block => PLAIN_ROCK.has(javaNameOf(block?.name ?? '')) && isWithoutTool(bot, block)))) return false;
    return (await readyToDig(bot, around, { wanted: true })).made;
}

/** Stuck recovery, as a module of the agent (docs/framework.md). */
export const stuckRecovery = defineModule({
    name: 'stuck_recovery',
    about: 'What a walk tries when it is stuck or shut in',
    enabled: config => config.stuck_recovery === true,
    settings: ['stuck_recovery'],
    follows: ['good_neighbor'],
    setup,
});

/**
 * Sets stuck recovery up on an agent by hand: a test, a live scene, a host of its own.
 * @param {object} agent
 * @param {object} [options] - the module's options (see `setup`), and `config`, the settings to go by
 * @returns {object|null} what `setup` returns, or null when the settings leave it off
 */
export const installStuckRecovery = (agent, options) => runAlone(stuckRecovery, agent, options);

/**
 * @param {object} ctx - the module's context
 * @returns {{handDig: object, ladder: object}} what was set up
 */
function setup(ctx) {
    const isBot = name => convoManager.isOtherAgent(name);
    /** What others placed that holds the bot in on every side (pocket.js). Without good-neighbor rules nothing is held back from a walk. */
    const heldIn = bot => {
        const protector = ask(bot, PROTECTOR);
        if (!protector?.refusal) return null;
        const { x, y, z } = bot.entity.position.offset(0, 0.01, 0).floored();
        return heldInBy({ feet: { x, y, z }, blockAt: (...cell) => knownBlockAt(bot, new Vec3(...cell)), refusal: protector.refusal, isBot, anyones: protector.breaksOut?.() === true });
    };
    const handDig = createHandDig({ javaNameOf, isUnderRock, whose: (bot, cell) => ask(bot, PROTECTOR)?.whose?.(cell) ?? null });
    const ladder = createLadder({ handDig, openLid: bot => openLid(bot, handDig), heldIn, falls: fallsFor, allowFall, makePickaxe, shun: (bot, spot) => fairLegsOf(bot)?.shun?.(spot.x, spot.y, spot.z), holdStuck: stuckHolder(ctx.agent) });
    ctx.provide(LAST_RESORTS, {
        walk: (bot, goal, log, go) => ladder.walk(bot, goal, log, go),
        digPrice: (bot, block) => handDig.price(bot, block),
        digsByHand: (bot, goal, block) => ladder.digsUnderRock(bot, goal, block),
    });
    // Good-neighbor rules keep what the bot built standing. On a walk out of a place it is shut in by, its own may go.
    ctx.at('plugins', life => {
        const protector = ctx.ask(PROTECTOR);
        if (protector) life.own(protector.permit(cell => {
            if (handDig.takesDown(ctx.bot, cell)) return { ok: true };
            if (cell.own === 'kept' && !cell.owner) return { hint: OWN_HINT };
            if (cell.owner && isBot(cell.owner)) return { hint: BOTS_HINT(cell) };
            return cell.owner && protector.breaksOut?.() ? { hint: PLAYERS_HINT(cell) } : null;
        }));
    });
    if (typeof ctx.bot?.on === 'function') ctx.listen(ctx.bot, 'diggingCompleted', block => handDig.noteDug(ctx.bot, block?.position));
    ctx.observe(DIG, ({ outcome, args: [block] }) => { if (outcome === 'done') handDig.noteByHand(ctx.bot, block); });
    return { handDig, ladder };
}
