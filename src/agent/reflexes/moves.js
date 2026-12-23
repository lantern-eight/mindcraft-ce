// SPDX-License-Identifier: CC0-1.0
// The moves the threat reflexes make. None of them pauses any reflex: self_preservation least of all,
// since a bot backing off from a creeper can back into lava.
//
//   backOffFrom(bot, options)     sprint away from a point until far enough, out of time, or told to stop
//   retreatFrom(bot, options)     the same, away from several threats at once
//   backAwayFacing(bot, options)  walk backwards away from threats, facing one of them (an archer)
//   hitAndStepBack(bot, options)  one sprint-hit at a creeper, which knocks it back, then back off
//   takeCover(bot, options)       walk to the nearest spot a mob's line of sight doesn't reach
//
// A creeper's fuse is the clock: from lit to the blast is 1.5 s. So the first step away must not wait on
// a path search. If the ground straight away from the threat is open and safe, the bot sprints that way
// at once, and keeps going while the way stays safe; the pathfinder takes over where it doesn't. Choosing that direction is a
// decision, so it reads blocks through world.js's provider: what the bot has seen under fair play, the
// raw world without it. It never steps into lava or fire, or off a drop of more than 2 blocks; with no
// safe straight line it waits for the pathfinder instead. Otherwise self_preservation would step in, and
// the two reflexes would fight over the bot.
//
// The walking itself goes through the pathfinder, so under fair play its route is planned over what the
// bot has seen (legs/fair_legs.js), like every other walk.
//
// A back-off or a retreat can be given a guard: something to hold a shield up against while it lasts (an
// archer drawing, a creeper about to blow that the bot can't get clear of). Then the bot stops, faces it
// with the shield up, and goes on once it is past. Never moving with the shield up: shield.js says why.
import pf from 'mineflayer-pathfinder';
import { worldQueries } from '../library/world_queries.js';
import { ask } from '../framework/index.js';
import { KEY_WALK } from '../body/points.js';
import { keepMovements } from '../action_context.js';
import { editionOf } from '../edition/index.js';
import { bestWeapon } from './decide.js';
import { sparedBy } from '../library/mob_rule.js';

// Brittle ice is here as a floor: it gives way under whoever stands on it, and a retreat ends standing.
const HAZARD = /lava|fire|magma|cactus|campfire|sweet_berry|powder_snow|wither_rose|brittle_ice/; // flowing_lava too
const MAX_DROP = 2;
const TURNS = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2]; // straight away first, then aside
const STEP_MS = 50;

const floorOf = p => ({ x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) });
const yawTo = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));
// How near a creeper the bot comes before it faces it, to hit it: outside the 3 blocks that light it.
const STANDOFF = 4;
// Facing a point closely enough to swing at it: within 25 degrees either way.
const facing = (bot, point) => !Number.isFinite(bot.entity.yaw) || Math.abs(((yawTo(bot.entity.position, point) - bot.entity.yaw) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI) <= 25 * Math.PI / 180;
const open = block => Boolean(block) && block.boundingBox === 'empty' && !HAZARD.test(block.name);

/**
 * Whether a body can stand in the cell at feet `cell`: feet and head open, ground under it within a drop
 * of 2, and nothing burning. A cell the bot doesn't know is not safe.
 * @param {(pos: object) => object|null} blockAt
 */
export function safeCell(blockAt, cell) {
    if (!open(blockAt(cell)) || !open(blockAt({ ...cell, y: cell.y + 1 }))) return false;
    for (let drop = 1; drop <= MAX_DROP + 1; drop++) {
        const below = blockAt({ ...cell, y: cell.y - drop });
        if (!below) return false;               // unknown: can't tell how far the fall is
        if (HAZARD.test(below.name)) return false;
        if (below.boundingBox !== 'empty') return true;
    }
    return false;                               // a drop of more than 2
}

// The cells the body sweeps in its first two blocks along a straight line from the feet, less the one it
// stands in: the line of its middle and of each side, sampled each half block. Whole blocks along the middle
// alone would skip from a cell to the corner one at 45 degrees, past the side cells the body has to go
// through, and a body can't slip between two walls that meet at a corner.
const SIDE = 0.29; // just under half a player's width (0.6), so a wall the bot stands against isn't counted
function cellsAhead(position, way) {
    const here = floorOf(position);
    const cells = [];
    for (const side of [0, SIDE, -SIDE]) for (const k of [0.5, 1, 1.5, 2]) {
        const cell = floorOf({ x: position.x + way.x * k - way.z * side, y: position.y, z: position.z + way.z * k + way.x * side });
        if ((cell.x !== here.x || cell.z !== here.z) && !cells.some(c => c.x === cell.x && c.z === cell.z)) cells.push(cell);
    }
    return cells;
}

/**
 * The direction of a safe straight first step away from `from`, as a unit {x, z}, or null when none is
 * safe. Tries straight away first, then 45 and 90 degrees to either side. Every cell the body sweeps in its
 * first two blocks must be safe (cellsAhead).
 * @param {(pos: object) => object|null} blockAt - reads blocks the fair way (through world.js's provider)
 * @param {{x:number, y:number, z:number}} position - the bot's feet
 * @param {{x:number, z:number}} from - the threat
 */
export function firstStep(blockAt, position, from) {
    let dx = position.x - from.x, dz = position.z - from.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.01) { dx = 1; dz = 0; } else { dx /= length; dz /= length; }
    for (const turn of TURNS) {
        const x = dx * Math.cos(turn) - dz * Math.sin(turn), z = dx * Math.sin(turn) + dz * Math.cos(turn);
        if (cellsAhead(position, { x, z }).every(cell => safeCell(blockAt, cell))) return { x, z };
    }
    return null;
}

/**
 * Whether the bot has room to move off away from a threat at all: the cell next to it straight away, or 45
 * or 90 degrees aside, open at the feet and the head. Those cells are within touch, so the bot knows them
 * whichever way it faces. False in a dead end.
 */
export function wayOut(blockAt, position, away) {
    const here = floorOf(position);
    const roomAt = cell => open(blockAt(cell)) && open(blockAt({ ...cell, y: cell.y + 1 }));
    return TURNS.some(turn => {
        const x = away.x * Math.cos(turn) - away.z * Math.sin(turn), z = away.x * Math.sin(turn) + away.z * Math.cos(turn);
        const next = floorOf({ x: position.x + x * 0.8, y: position.y, z: position.z + z * 0.8 });
        if (next.x === here.x && next.z === here.z) return false;
        if (!roomAt(next)) return false;
        // Corner to corner, the body would have to pass between the two cells beside: both must be open.
        if (next.x !== here.x && next.z !== here.z) return roomAt({ ...here, x: next.x }) && roomAt({ ...here, z: next.z });
        return true;
    });
}

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function escapeMovements(bot) {
    const movements = new pf.Movements(bot);
    movements.canDig = false;           // digging takes time a fuse doesn't give
    movements.canOpenDoors = false;     // a door is slow, and the creeper follows through it
    movements.allow1by1towers = false;
    movements.scafoldingBlocks = [];
    movements.allowSprinting = true;
    movements.maxDropDown = MAX_DROP;    // as for the first step: a fall hurts, and the creeper is still coming
    return movements;
}

/**
 * Backs away from a point. Ends when the bot is `to` blocks from it, when `done()` says so, after `maxMs`,
 * or when the action is stopped.
 * @param {object} bot
 * @param {object} options
 * @param {() => object|null} options.from - where the threat is now (it may move); null when it is gone
 * @param {number} [options.to] - blocks to get from it
 * @param {number} [options.maxMs]
 * @param {() => boolean} [options.done] - another reason to stop, such as being out of its sight
 * @param {(event: object) => void} [options.report] - told when the first step is taken, for timing
 * @returns {Promise<{distance: number|null, ended: string}>}
 */
export async function backOffFrom(bot, { from, to = 8, maxMs = 3000, done = () => false, report = () => {}, guard = null }) {
    return retreatFrom(bot, { from: () => { const point = from(); return point ? [point] : null; }, to, maxMs, done, report, guard });
}

// The keys that walk. Stopping a move lets go of these and no others: on Bedrock the shield is held up by the
// sneak key (raiseShield), and letting go of every key would lower it.
const WALKING = ['forward', 'back', 'left', 'right', 'sprint', 'jump'];
const stopWalking = bot => { for (const key of WALKING) bot.setControlState(key, false); };

/**
 * One step of a guard: when it names something to block, the bot stops where it is (`stop`), faces it and
 * holds the shield up. True while it does; false, with the shield down, when there is nothing to block, no
 * shield in the off-hand, or the channel is busy (a meal). Once the shield is up the bot is already
 * standing, and isn't stopped again: stopping the pathfinder lets go of every key, the sneak that holds a
 * Bedrock shield up among them.
 * @param {object} bot
 * @param {{against: () => {x:number, y:number, z:number}|null, shield: object}|null} guard - the point to
 *     face, and the bot's shield (shield.js)
 * @param {() => void} stop - stops whatever the move was doing
 */
export async function guardStep(bot, guard, stop) {
    const at = guard?.shield?.has() ? guard.against() : null;
    if (!at) { guard?.shield?.lower(); return false; }
    if (!guard.shield.up) stop();
    const here = bot.entity.position;
    await bot.lookAt(here.offset(at.x - here.x, at.y - here.y, at.z - here.z), true);
    return guard.shield.raise();
}

/**
 * The way straight away from several threats at once, as a flat unit vector {x, z}: each pushes the bot
 * away from itself, the nearer the harder. Null when they are all where the bot stands.
 */
export function awayFrom(position, points) {
    let x = 0, z = 0;
    for (const point of points) {
        const dx = position.x - point.x, dz = position.z - point.z;
        const squared = dx * dx + dz * dz;
        if (squared < 1e-4) continue;
        x += dx / squared; z += dz / squared;
    }
    const length = Math.hypot(x, z);
    return length < 1e-6 ? null : { x: x / length, z: z / length };
}

/**
 * While the bot turns to run, backs it away on the keys, as a player does: back, or a diagonal, whichever
 * carries it the way out from the facing it has got to (fairplay/turn_speed.js turns a walk's heading into
 * keys). With mineflayer's instant turn the turn is over at once and this does nothing.
 *
 * It steps only onto a cell it touches open at the feet and the head. What is under that cell it may not
 * know: the ground behind the bot was never in view. A player backing off a lit creeper takes that chance,
 * and so does the bot, as a route through ground it hasn't seen does (legs/fair_legs.js); but known lava, fire
 * or a known drop of more than 2 it won't step onto. It stops when `blocked()` says the shield is needed
 * instead: cornered, it got nowhere.
 * @returns {Promise<number>} when it took its first step back (performance.now()), or 0 if it took none
 */
async function backWhileTurning(bot, { turning, away, blockAt, finished, blocked = () => false }) {
    const walkToward = ask(bot, KEY_WALK);
    if (!walkToward) return 0;
    let turned = false;
    // Whether the turn went or failed (the action stopped mid-turn), it is over. Its failure is the caller's, who
    // waits on the turn itself; this only marks the end.
    Promise.resolve(turning).catch(() => {}).finally(() => { turned = true; });
    await wait(0);
    let first = 0, stopped = false;
    const yaw = Math.atan2(-away.x, -away.z);
    try {
        while (!turned && !(stopped = Boolean(finished() || blocked()))) {
            const here = bot.entity.position;
            const next = floorOf({ x: here.x + away.x * 0.8, y: here.y, z: here.z + away.z * 0.8 });
            const below = { ...next, y: next.y - 1 };
            const room = open(blockAt(next)) && open(blockAt({ ...next, y: next.y + 1 }));
            const ok = room && (!blockAt(below) || safeCell(blockAt, next));
            if (ok && !first) {
                walkToward(yaw);
                bot.setControlState('forward', true);
                bot.setControlState('sprint', true);
                first = performance.now();
            } else if (!ok && first) {
                stopped = true;
                break;
            }
            await wait(STEP_MS);
        }
    } finally {
        walkToward(null);
        // Turned round while backing away, the keys stay down: facing the way out now, forward is the way
        // out, and the sprint that follows starts at speed rather than from a stand.
        if (first && stopped) stopWalking(bot);
    }
    return first;
}

/**
 * Sprints away from several threats at once until the bot is `to` blocks from each, when `done()` says so,
 * after `maxMs`, or when the action is stopped. It goes away from all of them together, not just the
 * nearest: running from one zombie straight into the next is what a flee that follows the nearest does.
 * @param {object} bot
 * @param {object} options
 * @param {() => object[]|null} options.from - where the threats are now (they may move); null when gone
 * @param {number} [options.to]
 * @param {number} [options.maxMs]
 * @param {() => boolean} [options.done]
 * @param {(event: object) => void} [options.report]
 * @param {object} [options.guard] - what to hold a shield up against meanwhile (guardStep)
 * @returns {Promise<{distance: number|null, ended: string, blocks: number}>} distance: to the nearest threat;
 *     blocks: how often the shield went up
 */
export async function retreatFrom(bot, { from, to = 16, maxMs = 6000, done = () => false, report = () => {}, guard = null }) {
    const started = Date.now();
    const blockAt = pos => worldQueries(bot).believedAt(bot, pos);
    let threats = from();
    const distance = () => (threats?.length ? Math.min(...threats.map(point => flat(bot.entity.position, point))) : null);
    const finished = () => {
        if (bot.interrupt_code) return 'stopped';
        const now = from();
        if (now?.length) threats = now;
        if (!threats?.length) return 'gone';
        if (distance() >= to) return 'far enough';
        if (done()) return 'done';
        // Out of time only with the shield down: lowered for the end of the move, a shield up against a shot on
        // its way lets that arrow through. It comes down by itself once the shot has landed (shotWindow).
        if (Date.now() - started > maxMs && !guard?.shield?.up) return 'out of time';
        return null;
    };
    let ended = finished(), blocks = 0, backed = 0;
    const halt = () => { bot.pathfinder.setGoal(null); stopWalking(bot); };
    const guarding = async () => {
        const wasUp = guard?.shield?.up;
        const up = await guardStep(bot, guard, halt);
        if (up && !wasUp) { blocks++; report({ event: 'shield', at: performance.now() }); }
        return up;
    };
    const putBack = keepMovements(bot);
    try {
        // The dash: straight away at once, if that way is safe, and on for as long as it stays safe. A
        // sprint in a straight line is the fastest way out; the pathfinder walks more than it sprints.
        const away = ended ? null : awayFrom(bot.entity.position, threats);
        // Walled in on every side away from it (a dead end), there is no way out to turn the bot's back to
        // the threat for. It stays facing it, and its guard is told at once that it can't get clear, rather
        // than finding out from going nowhere for a while.
        const boxedIn = Boolean(away) && !wayOut(blockAt, bot.entity.position, away);
        if (boxedIn) guard?.cornered?.();
        // Behind the shield first, when there is no getting clear: turning to run would turn the bot's back
        // to the blast.
        let shielded = !ended && Boolean(guard) && await guarding();
        // Otherwise turn to the way out, looking at the ground there, as a player turning to run does: the
        // cells the first steps go onto are then in view, even through a player's screen, and can be judged.
        // At a player's turning speed the turn takes up to a second, most of a creeper's fuse, and a player
        // doesn't stand still for it: they back away on the keys while they turn (backWhileTurning).
        if (away && !shielded && !boxedIn) {
            const turning = bot.lookAt(bot.entity.position.offset(away.x * 3, 0, away.z * 3), true);
            // Behind the shield the turn is left unfinished, and nothing waits on it. A turn the action's stop cuts
            // short fails; that failure is let go here, as a rejection no one handles ends the process.
            turning.catch?.(() => {});
            backed = await backWhileTurning(bot, { turning, away, blockAt, finished,
                blocked: () => Boolean(guard?.shield?.has() && guard.against()) });
            if (backed) report({ event: 'step', at: backed, how: 'back' });
            // Cornered while it turned (it got nowhere): the shield, faced back at the threat, and not the rest
            // of a turn that would put the bot's back to it. The guard's look takes over from the turn.
            if (guard && await guarding()) shielded = true;
            else await turning;
        }
        const position = bot.entity.position;
        const step = away ? firstStep(blockAt, position, { x: position.x - away.x, z: position.z - away.z })
            : ended ? null : firstStep(blockAt, position, threats[0]);
        if (step && !shielded && !(guard && await guarding())) {
            // At the ground three blocks ahead, not level: the two cells checked before each stride stay on screen.
            const ahead = () => bot.entity.position.offset(step.x * 3, 0, step.z * 3);
            await bot.lookAt(ahead(), true);
            bot.setControlState('sprint', true);
            bot.setControlState('forward', true);
            if (!backed) report({ event: 'step', at: performance.now(), how: 'dash' });
            while (!(ended = finished())) {
                // Two blocks ahead, as for the first step: one more block is all a sprint covers between checks.
                if (!cellsAhead(bot.entity.position, step).every(cell => safeCell(blockAt, cell))) break; // something in the way: the pathfinder picks
                if (guard && await guarding()) break; // behind the shield; the pathfinder goes on after
                await wait(STEP_MS);
            }
            stopWalking(bot);
        }
        // The rest, by the pathfinder, re-aimed when a threat moves.
        let aimedAt = null, stepped = Boolean(step) || backed;
        while (!ended && !(ended = finished())) {
            if (guard && await guarding()) { aimedAt = null; await wait(STEP_MS); continue; }
            if (!aimedAt || aimedAt.length !== threats.length || threats.some((point, i) => flat(aimedAt[i], point) > 2)) {
                aimedAt = threats.map(point => ({ ...point }));
                bot.pathfinder.setMovements(escapeMovements(bot));
                bot.pathfinder.setGoal(awayGoal(threats, to), true);
                if (!stepped) { stepped = true; report({ event: 'step', at: performance.now(), how: 'path' }); }
            }
            await wait(STEP_MS);
        }
    } finally {
        guard?.shield?.lower();
        bot.pathfinder.setGoal(null);
        putBack();
        bot.clearControlStates();
    }
    return { distance: distance(), ended, blocks };
}

const JUST_AFTER_MS = 1200;    // backing away facing an archer, a move out of time ends this soon after a shot...
const BEAT_GRACE_MS = 4500;    // ...or at most this long after its time, a little over the slowest beat (shot_beat.js)

/**
 * Walks backwards away from threats, facing one of them, as a player backs out of an archer's range behind a
 * shield. Running faces away from the archer, and through a player's screen the bot then can't see it draw,
 * or tell its next shot is due, so the shield never went up. Facing it, the guard raises the shield for each
 * shot. Slower than a sprint, and no path: it steps back while the cells behind are safe, and otherwise stands
 * where it is, facing the archer. Ends as retreatFrom does.
 * @param {object} bot
 * @param {object} options
 * @param {() => object[]|null} options.from - the threats' positions now, as the bot knows them
 * @param {() => object|null} options.face - the point to face (the archer's chest), or null to keep the facing
 * @returns {Promise<{distance: number|null, ended: string, blocks: number}>}
 */
export async function backAwayFacing(bot, { from, face, to = 16, maxMs = 8000, done = () => false, report = () => {}, guard = null }) {
    const started = Date.now();
    const blockAt = pos => worldQueries(bot).believedAt(bot, pos);
    let threats = from();
    const distance = () => (threats?.length ? Math.min(...threats.map(point => flat(bot.entity.position, point))) : null);
    const finished = () => {
        if (bot.interrupt_code) return 'stopped';
        const now = from();
        if (now?.length) threats = now;
        if (!threats?.length) return 'gone';
        if (distance() >= to) return 'far enough';
        if (done()) return 'done';
        return timeUp() ? 'out of time' : null;
    };
    let ended = null, blocks = 0, lowered = null;
    // Out of time, but not in the middle of a shot, nor just before the next one. The move ends here only to be
    // decided again, and that takes a moment with the shield down: ended with a shot on its way, or just before
    // one due, it lets that arrow through. So once the shield has been up for an archer's beat, the move ends
    // just after a shot lands, the most time before the next, or a beat late at most.
    const timeUp = () => {
        const over = Date.now() - started - maxMs;
        if (over <= 0 || guard?.shield?.up) return false;
        return !blocks || over > BEAT_GRACE_MS || (lowered !== null && Date.now() - lowered < JUST_AFTER_MS);
    };
    ended = finished();
    const halt = () => bot.setControlState('back', false);
    try {
        if (!ended) report({ event: 'step', at: performance.now(), how: 'back away facing' });
        while (!ended && !(ended = finished())) {
            const wasUp = guard?.shield?.up;
            if (await guardStep(bot, guard, halt)) {
                if (!wasUp) { blocks++; report({ event: 'shield', at: performance.now() }); }
                await wait(STEP_MS);
                continue;
            }
            if (wasUp) lowered = Date.now(); // the shot it was up for has landed
            const point = face();
            const here = bot.entity.position;
            if (point) await bot.lookAt(here.offset(point.x - here.x, point.y - here.y, point.z - here.z), true);
            // The back key moves the bot straight away from where it faces.
            const yaw = bot.entity.yaw;
            const back = point ? awayFrom(here, [point]) : (yaw === undefined ? null : { x: Math.sin(yaw), z: Math.cos(yaw) });
            const open = Boolean(back) && cellsAhead(here, back).every(cell => safeCell(blockAt, cell));
            bot.setControlState('back', open);
            await wait(STEP_MS);
        }
    } finally {
        guard?.shield?.lower();
        bot.clearControlStates();
    }
    return { distance: distance(), ended, blocks };
}

// Anywhere at least `to` from every threat: the opposite of "near any of them".
function awayGoal(threats, to) {
    const near = threats.map(point => new pf.goals.GoalNear(point.x, point.y, point.z, to));
    return new pf.goals.GoalInvert(near.length === 1 ? near[0] : new pf.goals.GoalCompositeAny(near));
}

/**
 * One sprint-hit at a creeper, then a back-off past its range. A sprinting hit knocks it back several
 * blocks, and with the bot stepping back at the same time its fuse runs down. The bot never stands next
 * to it: if it can't land the hit quickly, it backs off anyway.
 * @param {object} bot
 * @param {object} options
 * @param {() => object|null} options.creeper - the creeper as the bot sees it now, or null
 * @param {(entity: object) => boolean} options.inReach - whether a hit from here lands
 * @param {number} [options.to]
 */
export async function hitAndStepBack(bot, { creeper, inReach, to = 8, report = () => {} }) {
    const weapon = bestWeapon(bot.inventory.items().map(item => item.name), editionOf(bot.registry).meleeOf);
    if (weapon && bot.heldItem?.name !== weapon) {
        const item = bot.inventory.items().find(i => i.name === weapon);
        if (item) await bot.equip(item, 'hand');
    }
    let hit = false;
    const started = Date.now();
    try {
        while (!bot.interrupt_code && Date.now() - started < 1500) {
            const target = creeper();
            // One the bot leaves alone (a named creeper) is not hit: it backs off from it all the same.
            if (!target || sparedBy(bot, target)) break;
            const aim = target.position.offset(0, (target.height ?? 1.7) * 0.6, 0);
            const turning = bot.lookAt(aim, true);
            // Only the hit waits on the turn; every other round starts a new one and goes on. A turn the action's stop
            // cuts short fails; that failure is let go here, as a rejection no one handles ends the process.
            turning.catch?.(() => {});
            if (facing(bot, aim)) {
                // Facing it: in at a sprint, and the hit as soon as it is in reach. Sprinting as the hit lands
                // is what knocks it back far.
                ask(bot, KEY_WALK)?.(null);
                bot.setControlState('sprint', true);
                bot.setControlState('forward', true);
                if (inReach(target)) {
                    await turning;
                    await bot.attack(target);
                    hit = true;
                    break;
                }
            } else if (flat(bot.entity.position, target.position) > STANDOFF) {
                // Turning to it at a player's speed, the bot closes in on the keys meanwhile, as a player does
                // (fairplay/turn_speed.js; at an instant turn it already faces it)...
                ask(bot, KEY_WALK)?.(yawTo(bot.entity.position, aim));
                bot.setControlState('sprint', true);
                bot.setControlState('forward', true);
            } else {
                // ...but no nearer than this until it faces it: a creeper lights with a player within 3 blocks,
                // and one that lit while the bot's head came round is still burning after the hit.
                ask(bot, KEY_WALK)?.(null);
                bot.setControlState('forward', false);
                bot.setControlState('sprint', false);
            }
            await wait(STEP_MS);
        }
    } finally {
        ask(bot, KEY_WALK)?.(null);
        bot.clearControlStates();
    }
    const last = creeper();
    const where = last ? last.position.clone() : null;
    const result = await backOffFrom(bot, { from: () => creeper()?.position ?? where, to, report });
    return { hit, ...result };
}

// ---- Cover ----

/**
 * Whether known solid blocks stand between two points. Walks the cells the line crosses (the voxel walk
 * of sight.js, much simplified) and asks each one through `blockAt`. A cell the bot doesn't know is not
 * counted as solid: cover is only cover where the bot has seen the wall.
 * @param {(pos: object) => object|null} blockAt
 */
export function lineBlocked(blockAt, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-6) return false;
    let x = Math.floor(a.x), y = Math.floor(a.y), z = Math.floor(a.z);
    const end = { x: Math.floor(b.x), y: Math.floor(b.y), z: Math.floor(b.z) };
    const stepX = Math.sign(dx), stepY = Math.sign(dy), stepZ = Math.sign(dz);
    const next = (p, d, cell, step) => (step === 0 ? Infinity : ((step > 0 ? cell + 1 : cell) - p) / d);
    let tX = next(a.x, dx, x, stepX), tY = next(a.y, dy, y, stepY), tZ = next(a.z, dz, z, stepZ);
    const deltaX = stepX === 0 ? Infinity : Math.abs(1 / dx), deltaY = stepY === 0 ? Infinity : Math.abs(1 / dy), deltaZ = stepZ === 0 ? Infinity : Math.abs(1 / dz);
    for (let guard = 0; guard < 256; guard++) {
        if (tX <= tY && tX <= tZ) { if (tX > 1) break; x += stepX; tX += deltaX; }
        else if (tY <= tZ) { if (tY > 1) break; y += stepY; tY += deltaY; }
        else { if (tZ > 1) break; z += stepZ; tZ += deltaZ; }
        if (x === end.x && y === end.y && z === end.z) break;
        const block = blockAt({ x, y, z });
        if (block && block.boundingBox === 'block') return true;
    }
    return false;
}

const BODY = [0.9, 1.6]; // where on a body a shot lands: the chest and the head
const WIDTH = [[0, 0], [0.35, 0.35], [0.35, -0.35], [-0.35, 0.35], [-0.35, -0.35]]; // its middle and its edges

/**
 * Whether a body standing with its feet at `feet` is hidden from `eye` by known blocks: its chest and head.
 * With `wide`, across its whole width too, so that a spot to go to is still cover when the bot stands a
 * little off its middle, and not only along a line grazing the corner of the wall.
 */
export function hiddenFrom(blockAt, eye, feet, { wide = false } = {}) {
    const across = wide ? WIDTH : WIDTH.slice(0, 1);
    return BODY.every(dy => across.every(([dx, dz]) => lineBlocked(blockAt, eye, { x: feet.x + dx, y: feet.y + dy, z: feet.z + dz })));
}

/**
 * The nearest spots within `radius` where a body would be hidden from `eye`, nearest first: cells the bot
 * knows, safe to stand in (as for the first step of a back-off), and not right next to the mob.
 * @param {(pos: object) => object|null} blockAt
 * @param {{x:number, y:number, z:number}} position - the bot's feet
 * @param {{x:number, y:number, z:number}} eye - the mob's eye
 */
export function coverSpots(blockAt, position, eye, { radius = 6, limit = 5 } = {}) {
    const here = floorOf(position);
    const fromMob = Math.hypot(position.x - eye.x, position.z - eye.z);
    const spots = [];
    for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) for (let dy = -1; dy <= 1; dy++) {
        if (dx * dx + dz * dz > radius * radius) continue;
        const cell = { x: here.x + dx, y: here.y + dy, z: here.z + dz };
        const centre = { x: cell.x + 0.5, y: cell.y, z: cell.z + 0.5 };
        if (Math.hypot(centre.x - eye.x, centre.z - eye.z) < Math.min(fromMob, 4)) continue;
        if (!safeCell(blockAt, cell) || !hiddenFrom(blockAt, eye, centre, { wide: true })) continue;
        spots.push({ cell, cost: Math.hypot(dx, dz) + Math.abs(dy) * 2 });
    }
    return spots.sort((a, b) => a.cost - b.cost).slice(0, limit).map(spot => spot.cell);
}

/**
 * Gets out of a mob's line of sight: walks to the nearest spot behind a wall the bot has seen. Ends when the
 * bot is hidden from the mob, when `done()` says so, after `maxMs`, or when the action is stopped. With no
 * cover near, it ends at once with 'no cover', for the caller to back out of range instead.
 * @param {object} bot
 * @param {object} options
 * @param {() => object|null} options.eye - the mob's eye now; null when it is gone
 * @returns {Promise<{ended: string}>}
 */
export async function takeCover(bot, { eye, maxMs = 6000, done = () => false, report = () => {} }) {
    const started = Date.now();
    const blockAt = pos => worldQueries(bot).believedAt(bot, pos);
    let from = eye();
    const finished = () => {
        if (bot.interrupt_code) return 'stopped';
        from = eye() ?? from;
        if (!from) return 'gone';
        if (hiddenFrom(blockAt, from, bot.entity.position)) return 'covered';
        if (done()) return 'done';
        if (Date.now() - started > maxMs) return 'out of time';
        return null;
    };
    let ended = finished();
    if (ended) return { ended };
    // A spot is picked for where the mob is now. A skeleton strafes as it shoots, so a spot reached that
    // doesn't hide the bot any more is picked again, from where the mob has got to.
    const goTo = () => {
        const spots = coverSpots(blockAt, bot.entity.position, from);
        if (!spots.length) return false;
        bot.pathfinder.setMovements(escapeMovements(bot));
        bot.pathfinder.setGoal(new pf.goals.GoalCompositeAny(spots.map(cell => new pf.goals.GoalBlock(cell.x, cell.y, cell.z))), false);
        return true;
    };
    // The pathfinder says when none of the spots can be reached, and keeps its goal: a spot behind a wall the
    // bot knows, with no way round to it (the far side of a pen wall). That ends the move, for the caller to
    // back out of range instead, rather than waiting out its time while the mob shoots.
    let noPath = false;
    const onPath = update => { if (update?.status === 'noPath') noPath = true; };
    bot.on?.('path_update', onPath);
    const putBack = keepMovements(bot);
    if (!goTo()) { bot.off?.('path_update', onPath); putBack(); return { ended: 'no cover' }; }
    try {
        report({ event: 'step', at: performance.now(), how: 'cover' });
        let tries = 1;
        while (!(ended = finished())) {
            if (noPath) { ended = 'no way there'; break; }
            if (!bot.pathfinder.isMoving?.() && !bot.pathfinder.goal) {
                if (tries++ >= 4 || !goTo()) { ended = 'no way there'; break; }
            }
            await wait(STEP_MS);
        }
    } finally {
        bot.off?.('path_update', onPath);
        bot.pathfinder.setGoal(null);
        putBack();
        bot.clearControlStates();
    }
    return { ended };
}
