// SPDX-License-Identifier: CC0-1.0
// Staying where it stands: the sneak a bot holds, with no movement key held, so as not to come off its footing.
//
// A player holds sneak for two things while they do something else with the camera. Hanging on a ladder or a vine,
// it keeps them from sliding down. And stopping at an edge, it keeps them on the block: a body whose keys are let
// go slides on a little, from a sprint a third of a block, and sneaking stops it at the rim.
//
// This is the one place that holds sneak for either, for a bot whose head is paced (turn_speed.js), and it lets go
// by itself: off the ladder's hold when the turn it was for is over, off the edge's when the bot stands still, off
// both when a movement key is pressed.
//
// One edge is held at with the keys pressed as well: over a fall that would kill, or cost a good part of its health. A walk
// along a ledge cuts a corner by a hand's breadth, a fight chases a pig past the rim, and a player holds sneak there and
// walks on. No route steps off such an edge, so nothing the bot means to do is stopped by it. The same goes for a step down
// at such a speed that the body would fly past the ledge it leads to: sneaking slows it, and slow enough it takes the step. And
// for the end of a vine, which lets a body that slides down it fall.
//
// Whatever else wants the bot sneaking (a skill, the pathfinder bridging) asks for the key as always, and it stays down for as
// long as either wants it.
//
// It hears of each turn of the head, and of each key as it changes: the keys are let go between game ticks as often
// as on one, and the very next move already slides.

import { Vec3 } from 'vec3';
import { editionOf } from '../edition/index.js';
import { isNoGround, javaNameOfBlock } from '../library/no_ground.js';
import { ACTIVATE_BLOCK, ACTIVATE_ENTITY, ACTIVATE_ENTITY_AT, GENERIC_PLACE, PLACE_BLOCK, PLACE_BLOCK_WITH_OPTIONS, USE_ON } from '../body/points.js';
import { EDGE_HOLDER } from '../tick/points.js';

const TICK_MS = 50;
export const MOVE_KEYS = ['forward', 'back', 'left', 'right', 'jump'];

// What a player stays put on by holding sneak: a ladder and the vines, by Java's names. Scaffolding is left out, as
// sneaking on it goes down.
const HELD_BY_SNEAKING = new Set(['ladder', 'vine', 'twisting_vines', 'twisting_vines_plant', 'weeping_vines',
    'weeping_vines_plant', 'cave_vines', 'cave_vines_plant']);

// A body with no key held slides on with the speed it has: each tick on ordinary ground leaves a little over half of
// it, so the whole slide is about 2.2 times the next tick's move. Three times is past where it ends.
const SLIDE = 3;
const GROUND_KEEPS = 0.546, AIR_KEEPS = 0.91;
// Slower than this the game counts a body as standing.
const STANDING = 0.003;
const HALF_WIDTH = 0.3;
// A fall of this many blocks onto good ground does no harm. Each block more costs one health, and a hair's breadth
// more than a block costs as much as the whole.
const SAFE_FALL = 3;
const BAD_FALL = 5;     // health a walk may never lose to one fall
const FALL_LOOK = 24;   // blocks down that a fall is followed. From farther it kills
const AHEAD = 2;        // ticks: how far ahead of a walking body its footing is weighed
const STEP_TICKS = 24;  // and how long a step down is followed: past the time it takes to fall three blocks
const GROUND_PUSH = 0.13; // of a block a tick, that the keys add to a body on the ground at a sprint
const AIR_PUSH = 0.026; // of a block a tick, that a held key adds to a body in the air at a sprint
// What ends a fall without harm, by Java's names, besides what is held by sneaking.
const BREAKS_FALL = new Set(['water', 'bubble_column', 'cobweb', 'scaffolding', 'slime_block', 'seagrass', 'tall_seagrass', 'kelp', 'kelp_plant']);
// What a body falls into, and is hurt by, with nothing solid to stop it first. By Java's names.
const FALLS_INTO = new Set(['lava', 'fire', 'soul_fire', 'powder_snow', 'sweet_berry_bush', 'wither_rose']);
// How long a click waits for a slide to end. On ordinary ground a slide is over in eight ticks, on ice in about forty.
const WAIT_TICKS = 60;

/**
 * @param {object} ctx - the module's context
 * @param {object} options
 * @param {(down: boolean) => void} options.press - sets the sneak key itself, past the keys asked for
 * @param {() => boolean} options.asked - whether anything else has sneak held
 * @param {(ms: number) => Promise<void>} options.wait - waits a game tick
 */
export function createHolds(ctx, { press, asked, wait }) {
    const bot = ctx.bot;
    ctx.provide(EDGE_HOLDER, true); // so nothing else has to
    let turns = 0;            // turns of the head under way
    let onLadder = false;     // held to hang on through a turn
    let atEdge = false;       // held to stay on the block the bot slides on
    let sneaked = false;      // and whether it was, for the last move made
    let placing = false;      // a placement is under way: the edge's hold lasts until its click is out
    let stopped = false;
    let slide = { x: 0, z: 0 }; // the speed the bot is sliding with, a tick

    const held = control => Boolean(bot.getControlState?.(control) ?? bot.controlState?.[control]);
    const setKey = () => press(onLadder || atEdge || asked());

    // ---- On a ladder ----

    const hangs = entity => !entity.onGround && !entity.isInWater && typeof bot.blockAt === 'function'
        && HELD_BY_SNEAKING.has(javaNameOfBlock(bot, bot.blockAt(entity.position.floored())))
        && !held('sneak') && !MOVE_KEYS.some(held);
    const holdLadder = on => {
        if (on === onLadder) return;
        onLadder = on;
        setKey();
    };

    // ---- At an edge ----

    // Is there ground in this column to come down on unhurt? Ground is wide: an open trapdoor or a fence is a solid
    // block too, and leaves most of its cell to fall through.
    const wide = shape => shape[3] - shape[0] >= 0.5 && shape[5] - shape[2] >= 0.5;
    const landsWell = (cx, cz, below) => {
        for (let down = 0; down <= SAFE_FALL; down++) {
            const block = bot.blockAt(new Vec3(cx, below - down, cz));
            if (FALLS_INTO.has(javaNameOfBlock(bot, block)) || isNoGround(bot, block)) return false;
            if (block?.boundingBox === 'block' && (block.shapes?.some(wide) ?? true)) return true;
        }
        return false;
    };
    // The whole footprint, not just a part of it that would hold the body up: a footprint half off the block is the
    // body at an edge, and the slide may carry it a little farther than reckoned.
    const footingAt = (x, y, z) => {
        const below = Math.floor(y - 0.001);
        for (const cx of new Set([Math.floor(x - HALF_WIDTH), Math.floor(x + HALF_WIDTH)]))
            for (const cz of new Set([Math.floor(z - HALF_WIDTH), Math.floor(z + HALF_WIDTH)]))
                if (!landsWell(cx, cz, below)) return false;
        return true;
    };
    // Would a body come down in this column, from the feet at y, with more harm done than a walk may do itself?
    const fallsHard = (cx, cz, y) => {
        const top = Math.floor(y - 0.001), most = SAFE_FALL + Math.min((bot.health ?? 20) - 1, BAD_FALL);
        for (let down = 0; down <= FALL_LOOK; down++) {
            const block = bot.blockAt(new Vec3(cx, top - down, cz));
            if (!block) return false; // a part of the world that has not come yet
            const name = javaNameOfBlock(bot, block);
            if (name === 'lava') return true;
            if (BREAKS_FALL.has(name) || HELD_BY_SNEAKING.has(name) || block.isWaterlogged) return false;
            if (block.boundingBox === 'block' && (block.shapes?.some(wide) ?? true)) return down >= most;
        }
        return true;
    };
    // Is the body about to be over such a fall and nothing else? One column of its footprint that holds it is enough: a walk
    // along a ledge has the rim beside it all the way.
    const overHardFall = ({ x, y, z }, push = { x: 0, z: 0 }) => {
        const atX = x + (slide.x + push.x) * AHEAD, atZ = z + (slide.z + push.z) * AHEAD;
        const across = v => new Set([Math.floor(v - HALF_WIDTH), Math.floor(v + HALF_WIDTH)]);
        let hard = false;
        for (const cx of across(atX)) for (const cz of across(atZ)) {
            if (!fallsHard(cx, cz, y)) return false;
            hard = true;
        }
        return hard;
    };
    // What the keys held add to its speed with the next move. From a stand at the very rim that alone carries it off.
    const keyPush = () => {
        const { yaw = 0 } = bot.entity, ahead = Number(held('forward')) - Number(held('back')), left = Number(held('left')) - Number(held('right'));
        const x = -Math.sin(yaw) * ahead - Math.cos(yaw) * left, z = -Math.cos(yaw) * ahead + Math.sin(yaw) * left, length = Math.hypot(x, z);
        return length ? { x: x / length * GROUND_PUSH, z: z / length * GROUND_PUSH } : { x: 0, z: 0 };
    };
    // Where does a step down take it? At a sprint a body goes a block and more across while it falls one, past a ledge it
    // meant to stand on. Followed with the keys as they are, until it stands on something or is down too far.
    const stepsOverHardFall = ({ x, y, z }) => {
        const solid = (cx, cy, cz) => { const block = bot.blockAt(new Vec3(cx, cy, cz)); return block?.boundingBox === 'block' && (block.shapes?.some(wide) ?? true); };
        const cells = (atX, atZ) => [Math.floor(atX - HALF_WIDTH), Math.floor(atX + HALF_WIDTH)].flatMap(cx => [Math.floor(atZ - HALF_WIDTH), Math.floor(atZ + HALF_WIDTH)].map(cz => [cx, cz]));
        const stands = (atX, atY, atZ) => cells(atX, atZ).some(([cx, cz]) => solid(cx, Math.floor(atY - 0.001), cz));
        const speed = Math.hypot(slide.x, slide.z);
        if (speed < STANDING) return false;
        const push = held('forward') ? { x: slide.x / speed * AIR_PUSH, z: slide.z / speed * AIR_PUSH } : { x: 0, z: 0 };
        let vx = slide.x, vz = slide.z, vy = 0, atX = x, atY = y, atZ = z;
        for (let tick = 0; tick < STEP_TICKS; tick++) {
            const on = vy === 0 && stands(atX, atY, atZ);
            if (on && tick >= AHEAD) return false; // not at the edge yet
            const nextX = atX + vx, nextZ = atZ + vz;
            // A wall ends the way across, and the fall goes on beside it.
            if (cells(nextX, nextZ).some(([cx, cz]) => solid(cx, Math.floor(atY + 0.01), cz) || solid(cx, Math.floor(atY + 1), cz))) { vx = 0; vz = 0; }
            else { atX = nextX; atZ = nextZ; }
            if (on) continue;
            vy = (vy - 0.08) * 0.98;
            const nextY = atY + vy;
            for (let floor = Math.ceil(atY - 0.001) - 1; floor >= Math.floor(nextY - 0.001); floor--)
                if (cells(atX, atZ).some(([cx, cz]) => solid(cx, floor, cz))) return false;
            atY = nextY;
            if (y - atY > SAFE_FALL) return cells(atX, atZ).every(([cx, cz]) => fallsHard(cx, cz, y));
            vx = vx * AIR_KEEPS + push.x;
            vz = vz * AIR_KEEPS + push.z;
        }
        return false;
    };
    // Slides it down the last of a vine or a ladder, with such a fall under it? One lets go of it the moment it ends.
    const slidesOverHardFall = ({ x, y, z }) => {
        const cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z);
        const climbable = at => HELD_BY_SNEAKING.has(javaNameOfBlock(bot, bot.blockAt(new Vec3(cx, at, cz))));
        return climbable(cy) && !climbable(cy - 1) && fallsHard(cx, cz, cy);
    };
    const flies = () => bot.game?.gameMode === 'creative' || bot.game?.gameMode === 'spectator';
    const holdEdge = on => {
        if (on === atEdge) return;
        atEdge = on;
        setKey();
    };
    const readSlide = entity => {
        const x = entity.velocity?.x || 0, z = entity.velocity?.z || 0;
        if (x !== 0 || z !== 0) slide = { x, z };
        // The pathfinder stops the bot by setting its speed to nothing. Where the server moves the player itself,
        // the player there slides on all the same, so the speed the bot had is what counts, wearing off as it does.
        else if (!editionOf(bot.registry).serverMovesPlayer()) slide = { x: 0, z: 0 };
    };
    const watchEdge = () => {
        const entity = bot.entity;
        if (stopped || !entity || typeof bot.blockAt !== 'function') return holdEdge(false);
        readSlide(entity);
        if (entity.isInWater) return holdEdge(false);
        if (!entity.onGround) return holdEdge(!held('jump') && !flies() && slidesOverHardFall(entity.position));
        // A jump goes its whole way: the sneak would cut it short.
        if (MOVE_KEYS.some(held)) return holdEdge(!held('jump') && !flies() && (overHardFall(entity.position) || overHardFall(entity.position, keyPush()) || stepsOverHardFall(entity.position)));
        if (Math.hypot(slide.x, slide.z) < STANDING) return holdEdge(placing && atEdge);
        const { x, y, z } = entity.position;
        holdEdge((placing && atEdge) || !footingAt(x + slide.x * SLIDE, y, z + slide.z * SLIDE));
    };

    // ---- Clicks ----

    // Sneaking changes what a click does: with something in hand it places that against a chest, a door or a table
    // instead of using it. So a click that uses a block or a mob waits for the slide to end and the key to be up, and
    // a placement begun at an edge keeps the key down until it is out, as a caller that finds the bot sneaking
    // presses no sneak of its own.
    const standing = async () => {
        for (let ticks = 0; ticks < WAIT_TICKS && atEdge && !asked() && !stopped; ticks++) await wait(TICK_MS);
    };
    // With nothing to wait for the click goes on at once, as these pipelines answer at the call.
    const standFirst = (click, ...args) => (atEdge && !asked() && !stopped ? standing().then(() => click(...args)) : click(...args));
    for (const point of [ACTIVATE_BLOCK, ACTIVATE_ENTITY, ACTIVATE_ENTITY_AT, USE_ON]) ctx.intercept(point, 'stand', standFirst);
    const holdOut = (place, ...args) => {
        placing = true;
        const over = () => { placing = false; };
        let placed;
        try { placed = place(...args); } catch (error) { over(); throw error; }
        return Promise.resolve(placed).finally(over);
    };
    for (const point of [PLACE_BLOCK, PLACE_BLOCK_WITH_OPTIONS]) ctx.intercept(point, 'stand', holdOut);
    ctx.intercept(GENERIC_PLACE, 'stand', async (click, ...args) => { try { return await click(...args); } finally { placing = false; } });

    return {
        /** A look is under way that takes more than this tick. */
        turning(entity) { if (!onLadder && hangs(entity)) holdLadder(true); },
        /** A turn begins, and one is over: the ladder is let go of when none is left. */
        turnBegins() { turns++; },
        turnEnds() { turns--; if (turns <= 0) holdLadder(false); },
        /** A key is about to be pressed, by whatever sets the bot's keys: a player lets go of a ladder to climb it. */
        keyPressed(control) { if (MOVE_KEYS.includes(control)) holdLadder(false); },
        /** A key was pressed or let go. */
        keyChanged(control) { if (MOVE_KEYS.includes(control)) watchEdge(); },
        /** Once a game tick, after the keys for the next move are set. */
        tick() {
            watchEdge();
            sneaked = atEdge;
            const keeps = bot.entity?.onGround ? GROUND_KEEPS : AIR_KEEPS;
            slide = { x: slide.x * keeps, z: slide.z * keeps };
        },
        /** Whether the bot made its last move with the edge's hold on. Read before `tick`. */
        get sneaked() { return sneaked; },
        /** Whether sneak is held here, whoever asks for it to be let go. */
        get on() { return onLadder || atEdge; },
        stop() {
            stopped = true;
            holdLadder(false);
            holdEdge(false);
        },
    };
}
