// SPDX-License-Identifier: CC0-1.0
// The stuck ladder: what a walk tries, one rung at a time, when it isn't getting anywhere.
//
// Two things stop a walk for good. The bot can be shut in: the pathfinder finds no route at all. Or it can be
// stuck: it has a route, can't take a step of it, plans the same route and can't take the step again. Left to
// itself a walk does the same thing over and over in either spot. A player doesn't: they look about, go back
// a little and try another way, and when nothing else is left they dig, and then they say they are stuck.
//
//   stuck:    look round  ->  back out and go round  ->  dig rock by hand  ->  say so
//   shut in:  dig rock by hand, and take down what the bot built by itself, a lid over its head first  ->  take a
//             longer drop  ->  take the longest drop it can stand  ->  held in on every side, open what others placed
//             round it  ->  say so
//
// The drops come after the digging: over a cave a longer drop always leads on, down to where no way leads out.
//
// Each rung is taken once at a place. The ladder remembers the place and its rungs for a few minutes, so a
// later walk that sticks there carries on up the ladder instead of starting at the bottom again. Where every
// rung is taken it digs by hand, as the walk before it was doing, and where a walk that was digging found no
// way either, it ends at once, saying why, for a minute: by then a block may have fallen or been dug, water
// may have flowed, and the bot tries the place afresh, from the bottom of the ladder, as a player would try
// again. A walk that arrives clears the place: what was tried there worked.
// Before the first rung that digs, a bot with no pickaxe to spare makes one, when its bag holds what that takes, and tries
// the walk again with it: what goes by hand would take it ten times as long.
// Deep in the rock a walk needs no rung to dig by hand: where the bot's last pickaxe broke on its own stair, a search finds the
// whole world up that stair and never that there is no way (hand_dig.js). There too it makes a pickaxe first if it can, as the
// walk sets out and again when the one it had is gone.
// A trip told it may not dig (library/trip_way.js) has no digging rung: it says it is stuck instead.

import pf from 'mineflayer-pathfinder';
import { mayDig as tripMayDig } from '../library/trip_way.js';

export const STUCK_LIMIT = 3;       // times the pathfinder gives a step up as stuck, at one place, before the walk is
export const SAME_PLACE = 6;        // blocks: how near two spots are to count as the one place
export const REMEMBER_MS = 300_000; // how long a place's rungs stay taken
export const SPENT_MS = 60_000;     // how long walks at a place where digging found no way end at once
export const BACK_OFF = 10;         // blocks the bot backs out before it tries another way
const BACK_OUT_MS = 20_000;         // the most a walk back may take
const TRAIL_STEP = 2;               // blocks between two points of the trail
const TRAIL_MAX = 256;              // points kept
const JUMP = 16;                    // a move this long between two looks at the bot is no walk: the trail starts over

export const RUNGS = { stuck: ['look', 'backOut', 'dig'], shutIn: ['digOut', 'drop', 'dropFar', 'breakOut'] };
// The rungs that dig, and how far each goes: out of a place that shuts it in, the bot also takes down its own blocks,
// and then those of others that hold it in.
const DIGS = { dig: 1, digOut: 2, breakOut: 3 };
const DROPS = new Set(['drop', 'dropFar']);
// How a walk ends with nothing wrong but its route (goesOn, below). It takes itself off a block its tools would waste, which it
// took for stone or for open until it saw it: ore, or a cobweb. And on one that digs by hand a search is out of time, as most are
// deep in rock, before the bot has dug two blocks nearer. The way is then planned again from where it has got to. Given up, the
// trip went on in hops at whatever height the bot was at: a tunnel (library/skills.js). A walk that somebody stopped (PathStopped)
// is none of these: it is over.
export const GOES_ON_MOST = 8;      // such ends in a row, with the bot no nearer and no higher, before the walk is given up

const near = (a, b, within) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) <= within;
const spotOf = p => ({ x: p.x, y: p.y, z: p.z });
const cellText = p => `${Math.floor(p.x)}, ${Math.floor(p.y)}, ${Math.floor(p.z)}`;
const holds = (bot, test) => Boolean(bot.inventory?.items?.().some(test));
const isPickaxe = item => item.name.endsWith('_pickaxe');
/** What would get the bot out, of what it doesn't hold: a model told it needs what it has goes for the wrong thing. */
function wanting(bot) {
    // What the pathfinder would build with: its own count leaves out what the bot is collecting.
    const movements = bot.pathfinder?.movements;
    const building = movements?.countScaffoldingItems
        ? movements.countScaffoldingItems() > 0
        : holds(bot, item => (movements?.scafoldingBlocks ?? []).includes(item.type));
    return [
        !holds(bot, isPickaxe) && 'a pickaxe',
        !building && 'blocks to build with',
    ].filter(Boolean).join(' or ');
}

/** Turns the bot once round on the spot, a quarter turn at a time, looking a little down, and back to where it faced. */
async function turnRound(bot) {
    const yaw = bot.entity.yaw;
    for (let quarter = 1; quarter <= 4 && !bot.interrupt_code; quarter++) {
        await bot.look(yaw + quarter * Math.PI / 2, -0.3, false);
    }
}

/**
 * @param {object} options
 * @param {{allowFor: Function, allowUnderRock: Function, isUnderRock: Function, digsUnderRock: Function, isByHand: Function, hasTool: Function, take: Function, stop: Function}} options.handDig -
 *   digging rock by hand (hand_dig.js)
 * @param {(bot: object) => Promise<void>} [options.lookRound] - looks all round from where the bot stands
 * @param {(bot: object) => Promise<void>} [options.openLid] - digs the block right over the bot's head, when the bot
 *   set it there by itself: no route goes straight up through a block, since what is over it is out of sight, and
 *   this the bot saw before it closed the hole
 * @param {(bot: object) => Map<string, string>|null} [options.heldIn] - the blocks of others that hold the bot in on
 *   every side and may be opened (pocket.js), or null
 * @param {(bot: object) => {drop?: number, dropFar?: number}} [options.falls] - how many blocks the bot may fall on each
 *   of the two rungs that drop, as its health is now (drops.js); a rung left out is not taken
 * @param {(bot: object, blocks: number) => () => void} [options.allowFall] - lets the routes of this walk drop that far;
 *   returns what puts it back
 * @param {(bot: object, what: {ifNone: boolean}) => Promise<boolean>} [options.makePickaxe] - makes a pickaxe to dig out with
 *   when the bag has none to spare, or with `ifNone` none at all that a walk uses, and holds what it takes; whether it did
 * @param {(bot: object, spot: {x: number, y: number, z: number}) => void} [options.shun] - has later routes go
 *   round a spot, where the bot's legs can
 * @param {(bot: object) => boolean} [options.mayDig] - whether the trip in flight may dig its way
 * @param {(bot: object) => () => void} [options.holdStuck] - says that the bot's stuck recovery is in hand while a
 *   rung is carried out, so nothing else takes the bot for stuck and moves it off; returns what gives that up
 * @param {() => number} [options.now]
 * @param {number} [options.sampleMs] - how often the trail looks where the bot is
 * @returns {{walk: Function, digsUnderRock: Function, placeOf: Function}}
 */
export function createLadder({ handDig, lookRound = turnRound, openLid = async () => {}, heldIn = () => null, falls = () => ({}), allowFall = () => () => {}, makePickaxe = () => Promise.resolve(false), shun = () => {}, mayDig = tripMayDig, holdStuck = () => () => {}, now = Date.now, sampleMs = 250 }) {
    const places = new WeakMap();   // bot -> { spot, taken: Set of rungs, spent, at }: the place it last stuck at, and whether a walk digging there got nowhere
    const trails = new WeakMap();   // bot -> the spots it walked over lately, oldest first

    /** Adds where the bot stands to its trail, when it has walked on from the last point. */
    function mark(bot) {
        const here = bot.entity?.position;
        if (!here || bot.entity.onGround === false) return;
        let trail = trails.get(bot);
        if (!trail) trails.set(bot, trail = []);
        const last = trail[trail.length - 1];
        if (last && near(last, here, TRAIL_STEP)) return;
        if (last && !near(last, here, JUMP)) trail.length = 0;
        trail.push(spotOf(here));
        if (trail.length > TRAIL_MAX) trail.shift();
    }

    /**
     * The place the bot is stuck at now: the one it remembers, when this is it again; a new one otherwise. A place
     * given up on by walks to somewhere is new to a climb out of there (corridor/out_goal.js), and the other way
     * round: that digging toward a goal found no way says nothing about digging up.
     */
    function placeAt(bot, here, up) {
        let known = places.get(bot);
        if (known?.spent && known.up !== up) known = null;
        const lasts = known?.spent ? SPENT_MS : REMEMBER_MS;
        if (known && now() - known.at < lasts && near(known.spot, here, SAME_PLACE)) return known;
        const place = { spot: spotOf(here), taken: new Set(), spent: false, up, at: now() };
        places.set(bot, place);
        return place;
    }

    /** Walks the bot back along the way it came, BACK_OFF blocks from where it stuck. False when it has no such way. */
    async function backOut(bot, from) {
        const trail = trails.get(bot) ?? [];
        let to = null;
        for (let i = trail.length - 1; i >= 0 && !to; i--) if (!near(trail[i], from, BACK_OFF)) to = trail[i];
        to ??= trail.length && !near(trail[0], from, BACK_OFF / 2) ? trail[0] : null;
        if (!to) return false;
        const goal = new pf.goals.GoalNear(Math.floor(to.x), Math.floor(to.y), Math.floor(to.z), 1);
        let timer;
        const limit = new Promise(resolve => { timer = setTimeout(resolve, BACK_OUT_MS); timer.unref?.(); });
        try {
            await Promise.race([bot.pathfinder.goto(goal), limit]);
        } catch {
            // As far back as it got is far enough to try another way from.
        } finally {
            clearTimeout(timer);
            if (bot.pathfinder.goal === goal) bot.pathfinder.setGoal(null);
        }
        return true;
    }

    /** Whether a walk may dig its way. Some leave rock alone, whatever the trip may do: a look for a way out on foot, before one is dug. */
    const canDigOn = (bot, goal) => mayDig(bot) && goal?.onFoot !== true;
    /**
     * Whether a walk to this goal digs rock by hand from its start, where it is deep in some. One that gets away from something
     * has no time for it. And a hop (library/skills.js) only aims for an x and z, so by hand it would be a tunnel under the hill.
     */
    const canDigDeep = (bot, goal) => canDigOn(bot, goal) && !goal?.isHop && !(goal instanceof pf.goals.GoalInvert);

    /** How far the bot has got on a walk that digs by hand: asked after each end of it, whether it is nearer or higher than ever. */
    function getsOn(bot, goal) {
        const away = () => goal?.heuristic?.(bot.entity.position.floored()) ?? 0;
        let nearest = away(), highest = bot.entity.position.y;
        return () => {
            const near = away(), { y } = bot.entity.position, isOn = near <= nearest - 1 || y >= highest + 1;
            nearest = Math.min(nearest, near);
            highest = Math.max(highest, y);
            return isOn;
        };
    }

    /**
     * One try at the walk. Resolves to null when the bot arrived, or to why it didn't: 'stuck' or 'shutIn', 'byHand' for one
     * that has just begun to dig rock by hand, or 'goesOn' for one with nothing wrong but its route, with the `error` it
     * ended with. `hand.begins` is set to what ends the try for the first of these.
     */
    async function attempt(bot, go, hand) {
        let first = null, count = 0, stuckAt = null, live = true, dug = false, begun = false;
        const onDug = () => { dug = true; };
        // Out of the pathfinder's own handling of the reset, or of the dig, before its goal is taken away.
        const end = () => setImmediate(() => { if (live) bot.pathfinder.setGoal(null); });
        hand.begins = () => { begun = true; end(); };
        const onReset = reason => {
            if (reason !== 'stuck' || stuckAt) return;
            const here = bot.entity.position;
            if (!first || !near(first, here, SAME_PLACE)) { first = spotOf(here); count = 0; }
            if (++count < STUCK_LIMIT) return;
            stuckAt = spotOf(here);
            end();
        };
        const sampler = setInterval(() => mark(bot), sampleMs);
        sampler.unref?.();
        bot.on('path_reset', onReset);
        bot.on('diggingCompleted', onDug);
        try {
            mark(bot);
            await go();
            return null;
        } catch (error) {
            if (bot.interrupt_code) throw error;
            if (error?.name === 'PathStopped') throw error;
            if (stuckAt) return { why: 'stuck' };
            if (begun) return { why: 'byHand' };
            if (error?.name === 'NoPath') return { why: 'shutIn' };
            if (error?.name === 'CannotHarvest' || (error?.name === 'Timeout' && dug && handDig.isByHand(bot))) return { why: 'goesOn', error };
            throw error;
        } finally {
            live = false;
            hand.begins = null;
            clearInterval(sampler);
            bot.off('path_reset', onReset);
            bot.off('diggingCompleted', onDug);
        }
    }

    /**
     * Makes a walk, climbing the ladder each time it ends stuck or shut in. Rejects as the pathfinder does for
     * anything else, and with a reason a reader can act on when no rung is left.
     */
    async function walk(bot, goal, log, go) {
        let digging = 0;        // how far this walk digs from here on (DIGS)
        let falling = 0;        // the longest drop it takes from here on, where it is more than any walk's
        let putBackFall = () => {};
        const canDig = canDigOn(bot, goal);
        // What the walk may dig in the middle of which this one is made, as the one to a table is: put back after it.
        const held = handDig.take(bot);
        const hand = { begins: null }, isOn = getsOn(bot, goal);
        let said = false, stays = 0; // whether the walk has told that it digs by hand, and its ends in its digging with the bot no further
        /** Makes a pickaxe where the walk has none to go on with. Whether it did. */
        const makeOne = async () => {
            if (!await makePickaxe(bot, { ifNone: true })) return false;
            handDig.hasTool(bot);
            return true;
        };
        try {
            if (canDigDeep(bot, goal)) {
                if (handDig.isUnderRock(bot)) await makePickaxe(bot, { ifNone: true });
                handDig.allowUnderRock(bot, goal, () => hand.begins?.());
            }
            for (;;) {
                const ended = await attempt(bot, go, hand);
                // Arrived: whatever was tried on the way worked, and the place is like any other again.
                if (!ended) { places.delete(bot); return; }
                const { why, error } = ended;
                if (why === 'byHand' || why === 'goesOn') {
                    stays = isOn() ? 0 : stays + 1;
                    if (stays > GOES_ON_MOST) throw error ?? new Error(`no nearer after digging by hand at ${cellText(bot.entity.position)}`);
                    if (handDig.isByHand(bot) && !await makeOne() && !said) {
                        said = true;
                        if (!digging) log(bot, `No pickaxe${holds(bot, isPickaxe) ? ' to spare' : ''}: digging rock by hand where no other way is shorter.`);
                    }
                    if (bot.interrupt_code) throw new Error('interrupted');
                    continue;
                }
                const here = spotOf(bot.entity.position);
                const place = placeAt(bot, here, goal?.climbsOut === true);
                // A place given up on lapses on its own clock, however many walks end there meanwhile.
                if (!place.spent) place.at = now();
                let moved = false;
                while (!moved) {
                    const others = why === 'shutIn' && canDig ? heldIn(bot) : null;
                    const fall = why === 'shutIn' ? falls(bot) : {};
                    const rungs = RUNGS[why].filter(name => (name !== 'breakOut' || others) && (!DIGS[name] || canDig)
                        && (!DROPS.has(name) || (fall[name] > 0 && goal?.onFoot !== true)));
                    let rung = rungs.find(name => !place.taken.has(name));
                    // Every rung was taken here by a walk before this one: this one goes as far as that one did.
                    const digsTo = Math.max(0, ...rungs.map(name => DIGS[name] ?? 0)), fallsTo = Math.max(0, ...rungs.map(name => fall[name] ?? 0));
                    if (!rung && !place.spent && (digging < digsTo || falling < fallsTo)) rung = rungs.at(-1);
                    const noDrop = falling ? `, not even a drop of ${falling} blocks` : '';
                    if (!rung && !canDig) {
                        throw new Error(why === 'shutIn'
                            ? `shut in at ${cellText(here)}: nothing leads out on foot${noDrop}, and this ${goal?.onFoot ? 'walk digs no rock' : 'trip was told not to dig'}`
                            : `stuck at ${cellText(here)}: looked round, backed out and tried another way, and this ${goal?.onFoot ? 'walk digs no rock' : 'trip was told not to dig'}`);
                    }
                    if (!rung) {
                        if (!place.spent) Object.assign(place, { spent: true, up: goal?.climbsOut === true, at: now() });
                        const needs = wanting(bot);
                        throw new Error(why === 'shutIn'
                            ? `shut in at ${cellText(here)}: nothing leads out${noDrop}, and digging rock by hand and taking down what I built found no way either. ${needs ? `${needs[0].toUpperCase()}${needs.slice(1)} would get out, or another place to go` : 'Its pickaxe and blocks found no way: it needs another place to go'}`
                            : `stuck at ${cellText(here)}: looked round, backed out and tried another way, and dug by hand where that was possible. It needs ${needs ? `${needs}, or ` : ''}another place to go`);
                    }
                    place.taken.add(rung);
                    const release = holdStuck(bot);
                    try {
                        if (rung === 'look') {
                            await lookRound(bot);
                            moved = true;
                        } else if (rung === 'backOut') {
                            shun(bot, here);
                            moved = await backOut(bot, here);
                            if (moved) log(bot, 'Stuck: backed out to try another way.');
                        } else if (DIGS[rung] > digging && await makePickaxe(bot)) {
                            place.taken.delete(rung); // it is still there to take, should the walk end here again
                            moved = true;
                        } else {
                            // What the rungs under this one allow, this one does too: they may have been taken by a walk before it.
                            const upTo = rungs.slice(0, rungs.indexOf(rung) + 1);
                            const digs = Math.max(digging, ...upTo.map(name => DIGS[name] ?? 0)), drop = Math.max(falling, ...upTo.map(name => fall[name] ?? 0));
                            if (digs > digging) handDig.allowFor(bot, goal, { ownBlocks: digs >= DIGS.digOut, others: digs === DIGS.breakOut ? others : null });
                            if (drop > falling) { putBackFall(); putBackFall = allowFall(bot, drop); }
                            const digsMore = digs > digging && digs >= DIGS.digOut;
                            digging = digs;
                            falling = drop;
                            log(bot, DROPS.has(rung)
                                ? `No way on from here but a longer drop: taking one of up to ${drop} blocks if it leads out.`
                                : rung === 'breakOut'
                                ? 'Still shut in on every side: opening as little as gets me out of what others placed around me.'
                                : why === 'shutIn'
                                ? 'No way out of here on foot: digging rock by hand, or taking down what I built, where nothing else leads out.'
                                : 'Still stuck: digging rock by hand where nothing else gets on.');
                            if (digsMore) await openLid(bot);
                            moved = true;
                        }
                    } finally {
                        release();
                    }
                    if (bot.interrupt_code) throw new Error('interrupted');
                }
            }
        } finally {
            const opened = handDig.opened(bot);
            handDig.stop(bot, held);
            putBackFall();
            if (opened.length) log(bot, `To get out I broke what someone else had placed: ${opened.join('; ')}. Put it back, or tell them.`);
        }
    }

    return { walk, digsUnderRock: (bot, goal, block) => canDigDeep(bot, goal) && handDig.digsUnderRock(bot, block), placeOf: bot => places.get(bot) ?? null };
}
