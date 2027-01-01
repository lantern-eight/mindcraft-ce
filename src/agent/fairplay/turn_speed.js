// SPDX-License-Identifier: CC0-1.0
// How fast the bot turns its head.
//
// mineflayer sets the bot's facing the moment a look is asked for. It paces only what it tells the server
// about an unforced look, and a forced one (the fight's, the reflexes') not even that. Perception reads the
// bot's own facing, and walking goes the way it faces, so the bot sees the whole circle and faces a mob
// behind it in no time at all, which no player can. Through a player's screen that would make every turn a
// free look around.
//
// So every look goes through here: the facing moves toward the one asked for a step each game tick, at a
// speed a player can match, and the look resolves when it gets there. A player on a controller takes about a
// second to turn round (timed on Bedrock); a mouse player can be faster, but every player can be this fast.
// Each step runs the rest of the look (the `pace` band of body/points.js; the enderman gaze guard, inside it,
// sees each one), and the newest look asked for wins: the pathfinder, which asks every tick, simply steers the
// turn as it goes.
//
// `turn_speed` (in the fair-play policy) is degrees a second, or "instant" for mineflayer's own way. The
// pacer is put on either way; at "instant" it passes every look straight on.
//
// It stands in the bot's keys too: the walk's are steered while the head comes round, and holds.js hears of each, to
// hold sneak where a bot with no key held would come off a ladder or an edge.
import { blocksOnce } from './blocks_once.js';
import { createHolds } from './holds.js';
import { turnClear } from './steer_clear.js';
import { CONTROL, LOOK } from '../body/points.js';

export const CONTROLLER_DEGREES_PER_SECOND = 180;
const TICK_MS = 50;
const TAU = 2 * Math.PI;
// Closer than this to the facing asked for counts as there. The game's own mouse step is 0.15 degrees.
const THERE = 0.002;
// Building a pillar under itself, the bot jumps and places the block below its feet at the top of the jump.
// A jump is up and down in about 0.6 s, and from a level look turning to face straight down takes half of
// that, from looking up (just after digging the block overhead) all of it. So a player looks down first, and
// jumps once looking down. This far down the block below is on screen, and the last bit of the turn, as the
// place looks at the very face, is a tick or two.
const TOWER_PITCH = -65 * Math.PI / 180;
// The walk's heading counts as current for this many game ticks after its last look: the pathfinder looks every tick.
// Ticks, not time: between its look and the steering of its keys the pathfinder plays its next steps through, which
// on a slow machine takes longer than ticks do.
const HEADING_FRESH_TICKS = 2;
// The movement keys a player holds for a heading this far round from the facing (cos and sin of 67.5
// degrees): eight ways, as a keyboard gives, each within 22.5 degrees of the way it means to go.
const KEY_SHARE = Math.cos(67.5 * Math.PI / 180);
const MOVES = ['forward', 'back', 'left', 'right', 'sprint'];
const STEERED = [...MOVES, 'jump'];

/**
 * The movement keys that carry the bot toward a heading while it faces another way, as a player walks with
 * the keys (or the stick) while the camera turns. `relative` is the heading less the facing, in radians,
 * positive toward greater yaw, which is the bot's left. Sprinting needs the forward key, as in the game.
 * @returns {{forward:boolean, back:boolean, left:boolean, right:boolean}}
 */
export function keysToward(relative) {
    const ahead = Math.cos(relative), left = Math.sin(relative);
    return { forward: ahead > KEY_SHARE, back: ahead < -KEY_SHARE, left: left > KEY_SHARE, right: left < -KEY_SHARE };
}

/** The smallest signed angle from a to b, in radians: positive is a turn toward greater yaw. */
export function angleBetween(a, b) {
    return ((b - a) % TAU + TAU + Math.PI) % TAU - Math.PI;
}

/**
 * Where the facing is one step from (yaw, pitch) toward (toYaw, toPitch), turning at most `maxStep` radians.
 * The two axes move together along the shorter way round, so the turn goes straight, not yaw first.
 * @returns {{yaw:number, pitch:number, there:boolean}}
 */
export function stepToward(yaw, pitch, toYaw, toPitch, maxStep) {
    const dYaw = angleBetween(yaw, toYaw), dPitch = toPitch - pitch;
    const distance = Math.hypot(dYaw, dPitch);
    if (distance <= Math.max(maxStep, THERE)) return { yaw: yaw + dYaw, pitch: toPitch, there: true };
    const f = maxStep / distance;
    return { yaw: yaw + dYaw * f, pitch: pitch + dPitch * f, there: false };
}

/**
 * Paces every look the bot makes, and steers its walk by the keys while the head turns.
 *
 * @param {object} ctx - the module's context
 * @param {object} options
 * @param {() => number|'instant'} options.getSpeed - degrees a second, or 'instant'
 * @param {(ms: number) => Promise<void>} [options.wait] - waits a game tick; tests pass their own
 * @returns {{walkToward: function, stop: function}}
 */
export function paceLooks(ctx, { getSpeed, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
    const bot = ctx.bot;
    const hearsTicks = typeof bot.on === 'function';
    let turn = 0;                     // the number of the newest turn; an older one stops when it sees a newer
    let stopped = false;
    let heading = null;               // where the walk is going: the newest unforced look, {yaw, tick}
    let ticks = 0;                    // game ticks steered

    // `step` is one step of a turn: the rest of the look, guards and all.
    async function paced(step, yaw, pitch, force) {
        const speed = getSpeed();
        const entity = bot.entity;
        // The pathfinder alone looks unforced, every tick it walks, along the way it is going.
        if (!force) heading = { yaw, tick: ticks };
        if (stopped || speed === 'instant' || !(speed > 0) || !entity || !Number.isFinite(entity.yaw)) return step(yaw, pitch, force);
        const mine = ++turn;
        const maxStep = (speed * Math.PI / 180) * (TICK_MS / 1000);
        holds.turnBegins();
        try {
            for (;;) {
                const next = stepToward(entity.yaw, entity.pitch, yaw, pitch, maxStep);
                if (!next.there) holds.turning(entity);
                // Each step is sent at once: it is no bigger than a player turns in a tick.
                await step(next.yaw, next.pitch, true);
                if (next.there || mine !== turn || stopped) return;
                // Where this step left the facing (a guard on the step may have moved it from the one asked for).
                const leftYaw = entity.yaw, leftPitch = entity.pitch;
                await wait(TICK_MS);
                if (mine !== turn || stopped || !bot.entity) return;
                // The facing moved between steps, and no look did it: the server set it, as a teleport does. The
                // turn was aimed from where the bot was, and carried on from the new facing it would swing the bot
                // back round toward the old look, away from what it was turned to face. A player's camera stops there.
                if (entity !== bot.entity || entity.yaw !== leftYaw || entity.pitch !== leftPitch) return;
            }
        } finally {
            holds.turnEnds();
        }
    }
    ctx.intercept(LOOK, 'pace', paced);

    // The pathfinder builds a pillar by holding jump while it waits for the bot to rise, and places when it
    // is high enough. It sets jump each game tick, after the physics has moved the bot; this runs after it
    // (it listens later) and before the next move. So, until the bot looks down, it takes the jump back
    // and turns the head down instead: the jump starts once the look is there, as a player's would.
    let lookingDown = false;
    const holdTowerJump = () => {
        const entity = bot.entity;
        if (stopped || !bot.controlState?.jump || !bot.pathfinder?.isBuilding?.() || !entity?.onGround) return;
        const speed = getSpeed();
        if (speed === 'instant' || !(speed > 0) || !(entity.pitch > TOWER_PITCH)) return;
        // Asking for the jump also queued one (mineflayer's physics jumps on either), so both are taken back.
        bot.setControlState('jump', false);
        bot.jumpQueued = false;
        if (lookingDown) return;
        lookingDown = true;
        Promise.resolve(bot.look(entity.yaw, -Math.PI / 2, true)).catch(() => {}).finally(() => { lookingDown = false; });
    };
    if (hearsTicks) ctx.listen(bot, 'physicsTick', holdTowerJump);

    // The pathfinder walks by looking the way it is going and holding forward. At a player's turning speed
    // the facing lags behind that look, and forward then carries the bot the way it faces: round a corner it
    // swings wide, off a bridge or into a trench beside the path. A player walks the way they mean to go with
    // the keys, whichever way the camera has got to. So, after the pathfinder has set the keys each tick,
    // its forward is swapped for the keys that go toward its heading from the facing the bot has now. What it
    // asked for is kept, to put back when the facing catches up or it stops walking.
    //
    // A jump is the one move the keys can't steer: a sprinting jump throws the bot the way it faces, and the
    // pathfinder asks for one only where a jump made facing its heading lands. So a jump the pathfinder asks
    // for from the ground while the facing is still off its heading waits, the bot standing, for the few ticks
    // the turn takes: a player stops, turns and jumps. And it waits for a move made without the sneak held at an
    // edge: a Bedrock server starts no sprint on the tick a player stops sneaking, and the jump would fall short.
    const asked = {};
    let steering = false;
    let jumpWaits = false;
    // The keys the pacer presses itself are not what was asked for: they go straight on.
    let own = false;
    const canPress = () => typeof bot.setControlState === 'function';
    const press = (control, state) => {
        own = true;
        try { bot.setControlState(control, state); } finally { own = false; }
    };
    // The sneak that keeps a standing bot on a ladder or at an edge. It presses the key itself, so that it is not
    // taken for one asked for.
    const blocks = blocksOnce(bot);
    const holds = createHolds(ctx, { press: down => { if (canPress()) press('sneak', down); }, asked: () => Boolean(asked.sneak), blocks, wait });
    ctx.intercept(CONTROL, 'steer', (next, control, state) => {
        if (own) return next(control, state);
        asked[control] = state;
        blocks.forget();
        if (state) holds.keyPressed(control);
        // While it steers, a key asked for between ticks (a reflex's walk sets its keys on its own clock) is
        // steered at once too, or it would hold forward and back together until the tick.
        if (steering && STEERED.includes(control)) steer();
        if (!steering || !STEERED.includes(control)) next(control, state || (control === 'sneak' && holds.on));
        if (!holds.settling) jumpAgain();
        if (holds.keySet(control)) keepAlive();
    });
    // `ticking`: on the game tick, when the keys asked for are all this tick's. Between ticks, as the pathfinder sets
    // its keys one at a time, the jump asked for is still the last tick's.
    const putBack = ({ ticking = false } = {}) => {
        if (steering) {
            steering = false;
            for (const control of MOVES) press(control, Boolean(asked[control]));
        }
        if (!ticking) return;
        // A jump that waited is the walk's, and is put back only while the walk still asks for it and holds forward.
        // A press queues a jump that letting go does not take back: the bot would take it, the pathfinder would plan
        // its next step as if in it, and a Bedrock server, told of the keys alone, would leave the player standing.
        if (jumpWaits) press('jump', Boolean(asked.jump) && Boolean(asked.forward));
        jumpWaits = false;
    };
    const steer = ({ ticking = false } = {}) => {
        if (!canPress()) return;
        const entity = bot.entity;
        const speed = getSpeed();
        const walking = asked.forward && !asked.back && !asked.left && !asked.right && heading && (heading.held || ticks - heading.tick <= HEADING_FRESH_TICKS);
        if (stopped || speed === 'instant' || !(speed > 0) || !walking || !entity || !Number.isFinite(entity.yaw)) return putBack({ ticking });
        const jumps = Boolean(asked.jump) && !heading.held && entity.onGround && !entity.isInWater;
        const keys = keysToward(angleBetween(entity.yaw, heading.yaw) + (jumps ? 0 : turnClear(bot, heading.yaw, blocks)));
        const faces = keys.forward && !keys.left && !keys.right;
        // Nor is one made that comes down past everything, over a fall that kills: the walk gets nowhere and is planned again.
        if (faces && !(jumps && (holds.sneaked || holds.leapKills(key => Boolean(asked[key]))))) return putBack({ ticking });
        steering = true;
        for (const control of ['forward', 'back', 'left', 'right']) press(control, !jumps && keys[control]);
        press('sprint', !jumps && Boolean(asked.sprint) && keys.forward);
        if (jumps) {
            // Asking for the jump also queued one, so both are taken back.
            press('jump', false);
            bot.jumpQueued = false;
        } else press('jump', Boolean(asked.jump));
        jumpWaits = jumps;
    };
    // A jump refused is asked for again with the keys as they are next, as long as whoever pressed the key holds it: with one
    // more key pressed, or a little later, it may land.
    let jumpRefused = false;
    const jumpAgain = () => {
        if (jumpRefused && !steering && asked.jump) press('jump', true);
        jumpRefused = false;
    };
    // Keys that would kill the bot are not pressed, and in a jump that would end in a deadly fall they are those that end it on
    // something, until the next tick, or a key set before it, asks again.
    const keepAlive = () => {
        if (stopped || !canPress()) return;
        const refused = holds.refuses(), keys = refused ? [] : holds.saves();
        if (!keys) return;
        steering = true;
        for (const control of ['forward', 'back', 'left', 'right', 'sprint']) press(control, keys.includes(control));
        if (refused) {
            press('jump', false);
            bot.jumpQueued = false;
            jumpRefused = true;
        }
        holds.weigh(); // with every key up it slides, and may have to be held for that
    };
    // The holds after the keys are steered: the keys they read are the ones the next move is made with.
    if (hearsTicks) ctx.listen(bot, 'physicsTick', () => { blocks.forget(); steer({ ticking: true }); jumpAgain(); ticks++; holds.weigh(); keepAlive(); });

    /** Every look goes straight through from now on, and the keys are as they were asked for. */
    const stop = () => {
        if (stopped) return;
        stopped = true;
        if (canPress()) putBack({ ticking: true });
        holds.stop();
    };
    // Taken off in the middle of a hold, the module leaves no key down that nobody asked for.
    ctx.own(stop);

    return {
        /**
         * Walks toward a heading (a yaw) on the keys, while forward is held, whichever way the bot faces:
         * for a move that walks without the pathfinder, as a reflex backing away while it turns to run does.
         * Held until called with null, or until the pathfinder walks somewhere and looks its own way.
         */
        walkToward(yaw) { heading = Number.isFinite(yaw) ? { yaw, tick: ticks, held: true } : null; },
        stop,
    };
}
