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
// A jump is reckoned to its end as well, before it is made and while it lasts: a sprinting jump up onto a ledge one block
// wide flies over it. Where a slower one lands, sneak is held through it. Where none does, the bot is told (`leapKills`) and
// doesn't jump. And one that lands at a speed that would carry it off comes down sneaking. A jump under way whose keys are let
// go, as when the walk is planned again, falls short of what it was for: the keys that bring the bot down on something are named
// (`saves`), and held for it until it is down, as a player steers in the air.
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
// The ways a body can be steered in the air.
const STEERS = [['forward', 'sprint'], ['forward', 'left', 'sprint'], ['forward', 'right', 'sprint'], ['left'], ['right'], ['back', 'left'], ['back', 'right'], ['back']];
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
const GRAVITY = 0.08, FALL_KEEPS = 0.98; // what a fall gains a tick, and how much of it the air leaves
const HALF_WIDTH = 0.3;
const TALL = 1.8;
const EDGE = 0.001;     // a body that touches the next block is not over it
// A fall of this many blocks onto good ground does no harm. Each block more costs one health, and a hair's breadth
// more than a block costs as much as the whole.
const SAFE_FALL = 3;
const BAD_FALL = 5;     // health a walk may never lose to one fall
const FALL_LOOK = 24;   // blocks down that a fall is followed. From farther it kills
const AHEAD = 2;        // ticks: how far ahead of a walking body its footing is weighed
const HAIR = 0.015;     // of the body, that is too little of it on a rim to rest there: the next nudge takes it off
const STEP_TICKS = 24;  // and how long a step down is followed: past the time it takes to fall three blocks
const GROUND_PUSH = 0.13; // of a block a tick, that the keys add to a body on the ground at a sprint
const AIR_PUSH = 0.026; // of a block a tick, that a held key adds to a body in the air at a sprint
const WALK_PUSH = 0.02; // and one that doesn't sprint
const SNEAK_PUSH = 0.23; // how much of either is left to a body that sneaks
const LEAP_UP = 0.42;   // of a block a tick, up, that a jump begins with
const LEAP_ON = 0.2;    // and forward, on top of its push, when it is made at a sprint
const SURE = 0.15;      // of the body, that has to come down on a ledge for a jump to be reckoned as landing there
const LANDS_SOON = 3;   // ticks before a landing that sneak is held for it: a server has to hear of it in time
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
    let clicks = 0;           // clicks that wait for the bot to stand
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
        const { x: atX, z: atZ } = goesTo(x, y, z, (slide.x + push.x) * AHEAD, (slide.z + push.z) * AHEAD);
        const across = v => new Set([Math.floor(v - HALF_WIDTH), Math.floor(v + HALF_WIDTH)]);
        let hard = false;
        for (const cx of across(atX)) for (const cz of across(atZ)) {
            // A wall beside it is no footing: the body doesn't get over that.
            if (isWall(cx, y, cz)) continue;
            if (!fallsHard(cx, cz, y)) return false;
            hard = true;
        }
        return hard;
    };
    // Which way the keys held push it, one block long, or no way at all.
    const keysPoint = (down = held) => {
        const { yaw = 0 } = bot.entity, ahead = Number(down('forward')) - Number(down('back')), left = Number(down('left')) - Number(down('right'));
        const x = -Math.sin(yaw) * ahead - Math.cos(yaw) * left, z = -Math.cos(yaw) * ahead + Math.sin(yaw) * left, length = Math.hypot(x, z);
        return length ? { x: x / length, z: z / length } : { x: 0, z: 0 };
    };
    const times = (way, much) => ({ x: way.x * much, z: way.z * much });
    // What the keys held add to its speed with the next move. From a stand at the very rim that alone carries it off.
    const keyPush = () => times(keysPoint(), GROUND_PUSH);

    const solid = (cx, cy, cz) => { const block = bot.blockAt(new Vec3(cx, cy, cz)); return block?.boundingBox === 'block' && (block.shapes?.some(wide) ?? true); };
    const under = (x, z, half = HALF_WIDTH) => [Math.floor(x - half + EDGE), Math.floor(x + half - EDGE)].flatMap(cx => [Math.floor(z - half + EDGE), Math.floor(z + half - EDGE)].map(cz => [cx, cz]));
    const stands = (x, y, z) => under(x, z).some(([cx, cz]) => solid(cx, Math.floor(y - 0.001), cz));
    const isWall = (cx, y, cz) => solid(cx, Math.floor(y + 0.01), cz) || solid(cx, Math.floor(y + 1), cz);
    const walled = (x, y, z) => under(x, z).some(([cx, cz]) => isWall(cx, y, cz));
    // Where a move across takes the body. A wall ends it the one way, and it goes on along the wall the other.
    const goesTo = (x, y, z, dx, dz) => {
        const stopsX = dx !== 0 && walled(x + dx, y, z), toX = stopsX ? x : x + dx, stopsZ = dz !== 0 && walled(toX, y, z + dz);
        return { x: toX, z: stopsZ ? z : z + dz, stopsX, stopsZ };
    };
    /**
     * Where a body in the air comes down, followed with the keys as they are until it stands on something or is down too far.
     * @param {{x: number, y: number, z: number}} from
     * @param {{x: number, y: number, z: number}} speed - its next move
     * @param {{x: number, z: number}} push - what the keys add to that each tick
     * @param {number} [keeps] - how much of its speed across is left after the first move: less for one that leaves the ground with it
     * @param {number} [sure] - how much of it has to be over a floor for it to stand there
     * @returns {{hard: boolean, ticks?: number, at?: object, speed?: object}} whether it falls hard, and else where it lands
     */
    const comesDown = (from, speed, push, keeps = AIR_KEEPS, sure = SURE) => {
        let { x, y, z } = from, { x: vx, y: vy, z: vz } = speed;
        for (let tick = 0; tick < STEP_TICKS; tick++) {
            // Up or down first and then across, as the game moves a body: so a jump just clears the ledge it rises past.
            let nextY = y + vy;
            // Under a low roof a jump ends where the head meets it.
            const roof = Math.floor(nextY + TALL);
            if (vy > 0 && under(x, z).some(([cx, cz]) => solid(cx, roof, cz))) { nextY = Math.max(y, roof - TALL); vy = 0; }
            let floor = Math.ceil(y - 0.001) - 1;
            const lowest = Math.floor(nextY - 0.001);
            while (floor >= lowest && !under(x, z, HALF_WIDTH - sure).some(([cx, cz]) => solid(cx, floor, cz))) floor--;
            if (floor >= lowest) {
                // Down on the last of a ledge at such a speed that the same move takes it off: it falls on from there.
                if (stands(x + vx, floor + 1, z + vz)) return { hard: false, ticks: tick + 1, at: { x: x + vx, y: floor + 1, z: z + vz }, speed: { x: vx * AIR_KEEPS, z: vz * AIR_KEEPS } };
                vy = 0;
            }
            y = floor >= lowest ? floor + 1 : nextY;
            const to = goesTo(x, y, z, vx, vz);
            x = to.x;
            z = to.z;
            if (to.stopsX) vx = 0;
            if (to.stopsZ) vz = 0;
            if (from.y - y > SAFE_FALL) return { hard: under(x, z).every(([cx, cz]) => isWall(cx, y, cz) || fallsHard(cx, cz, from.y)) };
            vx = vx * keeps + push.x;
            vz = vz * keeps + push.z;
            vy = (vy - GRAVITY) * FALL_KEEPS;
            keeps = AIR_KEEPS;
        }
        return { hard: false };
    };
    // Where does a step down take it? At a sprint a body goes a block and more across while it falls one, past a ledge it
    // meant to stand on.
    const stepsOverHardFall = ({ x, y, z }) => {
        const speed = Math.hypot(slide.x, slide.z);
        if (speed < STANDING) return false;
        for (let tick = 0; stands(x, y, z); tick++) {
            if (tick >= AHEAD) return false; // not at the edge yet
            if (walled(x + slide.x, y, z + slide.z)) return false;
            x += slide.x;
            z += slide.z;
        }
        return comesDown({ x, y, z }, { ...slide, y: -GRAVITY * FALL_KEEPS }, held('forward') ? times(slide, AIR_PUSH / speed) : { x: 0, z: 0 }, AIR_KEEPS, 0).hard;
    };
    // And the jump it is about to make, as the keys are or sneaking?
    const leap = (sneaking, down = held) => {
        const way = keysPoint(down), sprints = down('sprint') && down('forward'), much = sneaking ? SNEAK_PUSH : 1;
        const on = times(way, GROUND_PUSH * much + (sprints ? LEAP_ON : 0));
        return comesDown(bot.entity.position, { x: slide.x + on.x, y: LEAP_UP, z: slide.z + on.z }, times(way, AIR_PUSH * much), GROUND_KEEPS);
    };
    const leapNeedsSneak = () => leap(false).hard && !leap(true).hard;
    // And the jump it is in, with some keys held: where it ends.
    const flight = (keys, much = 1) => comesDown(bot.entity.position, { ...slide, y: bot.entity.velocity.y },
        times(keysPoint(key => (keys ? keys.includes(key) : held(key))), (keys && !keys.includes('forward') ? WALK_PUSH : AIR_PUSH) * much));
    // Does sneaking save it, or keep it where it lands?
    const landsBetterSneaking = () => {
        if (!Number.isFinite(bot.entity.velocity?.y)) return false;
        const landing = flight(null);
        if (landing.hard) return !flight(null, SNEAK_PUSH).hard;
        if (!landing.at || landing.ticks > LANDS_SOON) return false;
        const { at, speed } = landing;
        return under(at.x + speed.x * SLIDE, at.z + speed.z * SLIDE).every(([cx, cz]) => isWall(cx, at.y, cz) || fallsHard(cx, cz, at.y));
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
        if (!entity.onGround) return holdEdge(!flies() && ((!held('jump') && slidesOverHardFall(entity.position)) || landsBetterSneaking()));
        // A jump goes its whole way, as the sneak would cut it short, but for one that has to be cut short.
        if (held('jump')) return holdEdge(!flies() && leapNeedsSneak());
        if (MOVE_KEYS.some(held)) return holdEdge(!flies() && (overHardFall(entity.position) || overHardFall(entity.position, keyPush()) || stepsOverHardFall(entity.position)));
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
        clicks++;
        for (let ticks = 0; ticks < WAIT_TICKS && atEdge && !asked() && !stopped; ticks++) await wait(TICK_MS);
        clicks--;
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
        /**
         * Whether a jump with these keys ends in a deadly fall, sneaking or not. Not the keys held now: those are up while the
         * bot turns to face its jump.
         * @param {(key: string) => boolean} down - whether a key is asked for
         */
        leapKills(down) {
            const entity = bot.entity;
            return Boolean(!stopped && entity?.onGround && !entity.isInWater && typeof bot.blockAt === 'function' && !flies()) && leap(false, down).hard && leap(true, down).hard;
        },
        /**
         * Whether the keys held now would kill the bot from where it stands, sneaking or not: a jump that lands nowhere, and a
         * step off a rim along a wall, where the game takes the wall for footing and a sneaking body slips off.
         */
        refuses() {
            const entity = bot.entity;
            if (stopped || !entity?.onGround || entity.isInWater || typeof bot.blockAt !== 'function' || flies()) return false;
            if (held('jump')) return this.leapKills(held);
            const push = keyPush(), { x, y, z } = entity.position;
            return Boolean(push.x || push.z) && overHardFall(entity.position, push)
                && under(x + push.x, z + push.z).some(([cx, cz]) => isWall(cx, y, cz));
        },
        /**
         * The keys that take a bot back in that has come to rest with a hair of its body on the rim of a deadly drop, or null: a
         * push, or a server that has it a little farther out, would take it off. Not one that is to stand there, to place a block.
         */
        stepsIn() {
            const entity = bot.entity;
            if (stopped || placing || clicks || asked() || !entity?.onGround || entity.isInWater || typeof bot.blockAt !== 'function' || flies()) return null;
            if (MOVE_KEYS.some(held) || Math.hypot(slide.x, slide.z) >= STANDING) return null;
            const { x, y, z } = entity.position, open = half => under(x, z, half).every(([cx, cz]) => isWall(cx, y, cz) || fallsHard(cx, cz, y));
            if (!open(HALF_WIDTH - HAIR) || open(HALF_WIDTH)) return null;
            const [cx, cz] = under(x, z).find(([cx, cz]) => !isWall(cx, y, cz) && !fallsHard(cx, cz, y));
            const toX = Math.max(cx, Math.min(cx + 1, x)) - x, toZ = Math.max(cz, Math.min(cz + 1, z)) - z, length = Math.hypot(toX, toZ) || 1;
            const toward = keys => { const way = keysPoint(key => keys.includes(key)); return (way.x * toX + way.z * toZ) / length; };
            return STEERS.map(keys => keys.filter(key => key !== 'sprint')).reduce((best, keys) => (toward(keys) > toward(best) ? keys : best));
        },
        /** The keys to hold through a jump that ends in a deadly fall with the ones held now, or null where it doesn't or none help. */
        saves() {
            const entity = bot.entity;
            if (stopped || !entity || entity.onGround || entity.isInWater || flies() || typeof bot.blockAt !== 'function' || !Number.isFinite(entity.velocity?.y)) return null;
            if (HELD_BY_SNEAKING.has(javaNameOfBlock(bot, bot.blockAt(entity.position.floored()))) || !flight(null).hard || !flight(null, SNEAK_PUSH).hard) return null;
            let best = null;
            for (const keys of STEERS) {
                const { at, ticks } = flight(keys);
                if (at && (!best || ticks < best.ticks)) best = { keys, ticks };
            }
            return best?.keys ?? null;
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
