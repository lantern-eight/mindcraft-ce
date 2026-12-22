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
// The steps go through whatever guards bot.look (the enderman gaze guard sees each one), and the newest look
// asked for wins: the pathfinder, which asks every tick, simply steers the turn as it goes.
//
// `turn_speed` (in the fair-play policy) is degrees a second, or "instant" for mineflayer's own way. The
// module is installed either way; at "instant" it passes every look straight on.
//
// It also keeps the keys that keep a standing bot where it is: sneak on a ladder through a turn, and sneak at
// an edge while the bot slides to a stop with no key held.

import { Vec3 } from 'vec3';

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
// The walk's heading counts as current for this long after its last look: the pathfinder looks every tick.
const HEADING_FRESH_MS = 120;
// The movement keys a player holds for a heading this far round from the facing (cos and sin of 67.5
// degrees): eight ways, as a keyboard gives, each within 22.5 degrees of the way it means to go.
const KEY_SHARE = Math.cos(67.5 * Math.PI / 180);
const MOVES = ['forward', 'back', 'left', 'right', 'sprint'];
// A body with no key held slides on with the speed it has: each tick on the ground leaves a little over half of
// it, so the whole slide is about 2.2 times the next tick's move. Three times is past where it ends.
const SLIDE = 3;
const HALF_WIDTH = 0.3;
// A fall of this many blocks does no harm.
const SAFE_FALL = 3;
const MOVE_KEYS = ['forward', 'back', 'left', 'right', 'jump'];
// What a player stays put on by holding sneak: a ladder and the vines. Scaffolding is left out, as sneaking on it
// goes down. The names are the same on both editions.
const HELD_BY_SNEAKING = new Set(['ladder', 'vine', 'twisting_vines', 'twisting_vines_plant', 'weeping_vines',
    'weeping_vines_plant', 'cave_vines', 'cave_vines_plant']);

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
 * Paces every look the bot makes. Once per bot. Whatever wraps bot.look before this is what each step goes
 * through; a guard put on afterwards (reflexes/gaze.js) takes its place in the steps by `stepThrough`.
 *
 * @param {object} bot - after its plugins are loaded
 * @param {object} options
 * @param {() => number|'instant'} options.getSpeed - degrees a second, or 'instant'
 * @param {(ms: number) => Promise<void>} [options.wait] - waits a game tick; tests pass their own
 * @returns {{stop: function}|null}
 */
export function installTurnSpeed(bot, { getSpeed, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
    if (!bot || typeof bot.look !== 'function' || bot.lookPacer) return bot?.lookPacer ?? null;
    let step = bot.look;              // one step of a turn: the look as it was before this, guards and all
    let turn = 0;                     // the number of the newest turn; an older one stops when it sees a newer
    let stopped = false;
    let heading = null;               // where the walk is going: the newest unforced look, {yaw, at}

    // A turn of more than a tick, made hanging on a ladder or a vine with no key held, holds sneak, as a player
    // holds on: with no key held the bot slides down, and the walk lets go of every key while a click of its
    // waits, the click's own turn included. Clicking open the trapdoor over a ladder, the bot turned up to the
    // hatch (a second, at a player's speed) and slid two blocks, out of the climb the walk had planned. Let go
    // when no turn is under way any more, and at once when a movement key is asked for (a player lets go to
    // climb). A click that follows the turn is made let go, as sneaking would make it place what is in hand.
    // The keys it presses go by `setControl`, below, so they are not taken for keys asked for.
    let turning = 0;                  // turns under way
    let holdingOn = false;            // sneak pressed by the pacer to hang on
    const held = control => Boolean(bot.getControlState?.(control) ?? bot.controlState?.[control]);
    const hangs = entity => !entity.onGround && !entity.isInWater && typeof bot.blockAt === 'function'
        && HELD_BY_SNEAKING.has(bot.blockAt(entity.position.floored())?.name)
        && !['forward', 'back', 'left', 'right', 'jump', 'sneak'].some(held);
    const holdOn = entity => {
        if (holdingOn || !setControl || !hangs(entity)) return;
        holdingOn = true;
        setControl.call(bot, 'sneak', true);
    };
    const letGo = ({ now = false } = {}) => {
        if (!holdingOn || (turning > 0 && !now)) return;
        holdingOn = false;
        if (setControl) setControl.call(bot, 'sneak', Boolean(asked.sneak) || onLip);
    };

    // A bot whose keys are let go is not standing yet: from a sprint it slides a third of a block more. The keys
    // are let go while a jump waits for the turn (below), and whenever the pathfinder drops its path to plan
    // another, which it does many times a minute. Landing from a run on the last block before a cliff, with the
    // keys let go for one or the other, bots slid off the block and fell 45. A player who stops at an edge holds
    // sneak, which keeps a body on its block. So, sliding on the ground with no key held, the bot holds sneak
    // wherever its whole footprint, at the end of the slide, is not over floor: a floor within a fall that does
    // no harm counts, so a step down a hillside is not an edge. It lets go when it stands or a key is pressed.
    // On open ground, which is most stops, no key is touched.
    let onLip = false;                // sneak pressed by the pacer to stay on the block it slides on
    const floorUnder = (x, y, z) => {
        const below = Math.floor(y - 0.001);
        for (const cx of new Set([Math.floor(x - HALF_WIDTH), Math.floor(x + HALF_WIDTH)])) {
            for (const cz of new Set([Math.floor(z - HALF_WIDTH), Math.floor(z + HALF_WIDTH)])) {
                let floor = false;
                for (let down = 0; down <= SAFE_FALL && !floor; down++) floor = bot.blockAt(new Vec3(cx, below - down, cz))?.boundingBox === 'block';
                if (!floor) return false;
            }
        }
        return true;
    };
    const holdLip = on => {
        if (on === onLip) return;
        onLip = on;
        setControl.call(bot, 'sneak', on || holdingOn || Boolean(asked.sneak));
    };
    const guardEdge = () => {
        const entity = bot.entity;
        if (stopped || !setControl || typeof bot.blockAt !== 'function' || !entity?.onGround || entity.isInWater || MOVE_KEYS.some(held)) return holdLip(false);
        const vx = entity.velocity?.x || 0, vz = entity.velocity?.z || 0;
        if (vx === 0 && vz === 0) return holdLip(false);
        const { x, y, z } = entity.position;
        holdLip(!floorUnder(x + vx * SLIDE, y, z + vz * SLIDE));
    };

    async function paced(yaw, pitch, force) {
        const speed = getSpeed();
        const entity = bot.entity;
        // The pathfinder alone looks unforced, every tick it walks, along the way it is going.
        if (!force) heading = { yaw, at: Date.now() };
        if (stopped || speed === 'instant' || !(speed > 0) || !entity || !Number.isFinite(entity.yaw)) return step(yaw, pitch, force);
        // The steps are sent forced, so the walking gaze (walking_gaze.js), which tilts only the pathfinder's
        // unforced level look, is asked here for the pitch the turn is really headed for.
        pitch = bot.lookWalkingGaze?.(yaw, pitch, force) ?? pitch;
        const mine = ++turn;
        const maxStep = (speed * Math.PI / 180) * (TICK_MS / 1000);
        turning++;
        try {
            for (;;) {
                const next = stepToward(entity.yaw, entity.pitch, yaw, pitch, maxStep);
                if (!next.there) holdOn(entity);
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
            turning--;
            letGo();
        }
    }

    // The pathfinder builds a pillar by holding jump while it waits for the bot to rise, and places when it
    // is high enough. It sets jump each game tick, after the physics has moved the bot; this runs after it
    // (it was put on later) and before the next move. So, until the bot looks down, it takes the jump back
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
    bot.on?.('physicsTick', holdTowerJump);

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
    // the turn takes: a player stops, turns and jumps.
    const asked = {};
    const setControl = typeof bot.setControlState === 'function' ? bot.setControlState : null;
    let steering = false;
    let jumpWaits = false;
    if (setControl) {
        bot.setControlState = function (control, state) {
            asked[control] = state;
            if (state && control !== 'sneak' && control !== 'sprint') letGo({ now: true });
            // While it steers, a movement key asked for between ticks (a reflex's walk sets its keys on its
            // own clock) is steered at once too, or it would hold forward and back together until the tick.
            if (steering && MOVES.includes(control)) return steer();
            return setControl.call(this, control, state || (control === 'sneak' && onLip));
        };
    }
    const putBack = () => {
        if (!steering) return;
        steering = false;
        for (const control of MOVES) setControl.call(bot, control, Boolean(asked[control]));
        // A jump that waited is the walk's, and is put back only while the walk still holds forward. The
        // pathfinder dropping its path lets go of the keys one at a time, forward first: put back then, with
        // the jump still asked for, the key was pressed for an instant, and a press queues a jump that letting
        // go does not take back. The bot, stopped at the lip of a block, jumped with no key held and drifted off.
        if (jumpWaits) setControl.call(bot, 'jump', Boolean(asked.jump) && Boolean(asked.forward));
        jumpWaits = false;
    };
    const steer = () => {
        if (!setControl) return;
        const entity = bot.entity;
        const speed = getSpeed();
        const walking = asked.forward && !asked.back && !asked.left && !asked.right && heading && (heading.held || Date.now() - heading.at <= HEADING_FRESH_MS);
        if (stopped || speed === 'instant' || !(speed > 0) || !walking || !entity || !Number.isFinite(entity.yaw)) return putBack();
        const keys = keysToward(angleBetween(entity.yaw, heading.yaw));
        if (keys.forward && !keys.left && !keys.right) return putBack();
        steering = true;
        const wait = Boolean(asked.jump) && !heading.held && entity.onGround && !entity.isInWater;
        for (const control of ['forward', 'back', 'left', 'right']) setControl.call(bot, control, !wait && keys[control]);
        setControl.call(bot, 'sprint', !wait && Boolean(asked.sprint) && keys.forward);
        if (wait) {
            // Asking for the jump also queued one, so both are taken back.
            setControl.call(bot, 'jump', false);
            bot.jumpQueued = false;
        } else if (jumpWaits) setControl.call(bot, 'jump', Boolean(asked.jump));
        jumpWaits = wait;
    };
    bot.on?.('physicsTick', steer);
    // After the keys are steered: the keys it reads are the ones the next move is made with.
    bot.on?.('physicsTick', guardEdge);

    const pacer = {
        /**
         * Walks toward a heading (a yaw) on the keys, while forward is held, whichever way the bot faces:
         * for a move that walks without the pathfinder, as a reflex backing away while it turns to run does.
         * Held until called with null, or until the pathfinder walks somewhere and looks its own way.
         */
        walkToward(yaw) { heading = Number.isFinite(yaw) ? { yaw, at: Date.now(), held: true } : null; },
        /** A guard put on bot.look after this wraps each step instead of the whole turn. */
        stepThrough(wrap) { step = wrap(step); },
        /** Every look goes straight through from now on, and sneak is as it was asked for. */
        stop() {
            stopped = true;
            letGo({ now: true });
            if (setControl) holdLip(false);
            bot.off?.('physicsTick', holdTowerJump);
            bot.off?.('physicsTick', steer);
            bot.off?.('physicsTick', guardEdge);
            if (setControl) putBack();
        },
    };
    const look = (yaw, pitch, force) => paced(yaw, pitch, force);
    // Kept on the function too, so that a wrapper that copies the marks of what it wraps keeps them.
    look.lookPacer = pacer;
    if (bot.look.gazeGuarded) look.gazeGuarded = true;
    bot.lookPacer = pacer;
    bot.look = look;
    return pacer;
}
