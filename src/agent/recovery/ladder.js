// SPDX-License-Identifier: CC0-1.0
// The stuck ladder: what a walk tries, one rung at a time, when it isn't getting anywhere.
//
// Two things stop a walk for good. The bot can be shut in: the pathfinder finds no route at all. Or it can be
// stuck: it has a route, can't take a step of it, plans the same route and can't take the step again. Left to
// itself a walk does the same thing over and over in either spot. A player doesn't: they look about, go back
// a little and try another way, and when nothing else is left they dig, and then they say they are stuck.
//
//   stuck:    look round  ->  back out and go round  ->  dig rock by hand  ->  say so
//   shut in:  dig rock by hand, and take down what the bot built by itself, a lid over its head first
//             ->  held in on every side, open what other bots placed round it  ->  say so
//
// Each rung is taken once at a place. The ladder remembers the place and its rungs for a few minutes, so a
// later walk that sticks there carries on up the ladder instead of starting at the bottom again. Where every
// rung is taken it digs by hand, as the walk before it was doing, and where a walk that was digging found no
// way either, it ends at once, saying why, for a minute: by then a block may have fallen or been dug, water
// may have flowed, and the bot tries the place afresh, from the bottom of the ladder, as a player would try
// again. A walk that arrives clears the place: what was tried there worked.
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

export const RUNGS = { stuck: ['look', 'backOut', 'dig'], shutIn: ['digOut', 'breakOut'] };
// The rungs that dig, and how far each goes: out of a place that shuts it in, the bot also takes down its own blocks,
// and then those of others that hold it in.
const DIGS = { dig: 1, digOut: 2, breakOut: 3 };

const near = (a, b, within) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) <= within;
const spotOf = p => ({ x: p.x, y: p.y, z: p.z });
const cellText = p => `${Math.floor(p.x)}, ${Math.floor(p.y)}, ${Math.floor(p.z)}`;
const holds = (bot, test) => Boolean(bot.inventory?.items?.().some(test));
/** What would get the bot out, of what it doesn't hold: a model told it needs what it has goes for the wrong thing. */
function wanting(bot) {
    // What the pathfinder would build with: its own count leaves out what the bot is collecting.
    const movements = bot.pathfinder?.movements;
    const building = movements?.countScaffoldingItems
        ? movements.countScaffoldingItems() > 0
        : holds(bot, item => (movements?.scafoldingBlocks ?? []).includes(item.type));
    return [
        !holds(bot, item => item.name.endsWith('_pickaxe')) && 'a pickaxe',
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
 * @param {{allowFor: Function, stop: Function}} options.handDig - digging rock by hand (hand_dig.js)
 * @param {(bot: object) => Promise<void>} [options.lookRound] - looks all round from where the bot stands
 * @param {(bot: object) => Promise<void>} [options.openLid] - digs the block right over the bot's head, when the bot
 *   set it there by itself: no route goes straight up through a block, since what is over it is out of sight, and
 *   this the bot saw before it closed the hole
 * @param {(bot: object) => Map<string, string>|null} [options.heldIn] - the blocks of others that hold the bot in on
 *   every side and may be opened (pocket.js), or null
 * @param {(bot: object, spot: {x: number, y: number, z: number}) => void} [options.shun] - has later routes go
 *   round a spot, where the bot's legs can
 * @param {(bot: object) => boolean} [options.mayDig] - whether the trip in flight may dig its way
 * @param {(bot: object) => () => void} [options.holdStuck] - says that the bot's stuck recovery is in hand while a
 *   rung is carried out, so nothing else takes the bot for stuck and moves it off; returns what gives that up
 * @param {() => number} [options.now]
 * @param {number} [options.sampleMs] - how often the trail looks where the bot is
 * @returns {{walk: Function, placeOf: Function}}
 */
export function createLadder({ handDig, lookRound = turnRound, openLid = async () => {}, heldIn = () => null, shun = () => {}, mayDig = tripMayDig, holdStuck = () => () => {}, now = Date.now, sampleMs = 250 }) {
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

    /** One try at the walk. Resolves to null when the bot arrived, or to why it didn't: 'stuck' or 'shutIn'. */
    async function attempt(bot, go) {
        let first = null, count = 0, stuckAt = null, live = true;
        const onReset = reason => {
            if (reason !== 'stuck' || stuckAt) return;
            const here = bot.entity.position;
            if (!first || !near(first, here, SAME_PLACE)) { first = spotOf(here); count = 0; }
            if (++count < STUCK_LIMIT) return;
            stuckAt = spotOf(here);
            // Out of the pathfinder's own handling of the reset before its goal is taken away.
            setImmediate(() => { if (live) bot.pathfinder.setGoal(null); });
        };
        const sampler = setInterval(() => mark(bot), sampleMs);
        sampler.unref?.();
        bot.on('path_reset', onReset);
        try {
            mark(bot);
            await go();
            return null;
        } catch (error) {
            if (bot.interrupt_code) throw error;
            if (stuckAt) return 'stuck';
            if (error?.name === 'NoPath') return 'shutIn';
            throw error;
        } finally {
            live = false;
            clearInterval(sampler);
            bot.off('path_reset', onReset);
        }
    }

    /**
     * Makes a walk, climbing the ladder each time it ends stuck or shut in. Rejects as the pathfinder does for
     * anything else, and with a reason a reader can act on when no rung is left.
     */
    async function walk(bot, goal, log, go) {
        let digging = 0;        // how far this walk digs from here on (DIGS)
        try {
            for (;;) {
                const why = await attempt(bot, go);
                // Arrived: whatever was tried on the way worked, and the place is like any other again.
                if (!why) { places.delete(bot); return; }
                const here = spotOf(bot.entity.position);
                const place = placeAt(bot, here, goal?.climbsOut === true);
                // A place given up on lapses on its own clock, however many walks end there meanwhile.
                if (!place.spent) place.at = now();
                let moved = false;
                while (!moved) {
                    // Some walks leave rock alone, whatever the trip may do: a look for a way out on foot, before one is dug.
                    const canDig = mayDig(bot) && goal?.onFoot !== true;
                    const others = why === 'shutIn' && canDig ? heldIn(bot) : null;
                    const rungs = RUNGS[why].filter(name => name !== 'breakOut' || others);
                    let rung = rungs.find(name => !place.taken.has(name) && (!DIGS[name] || canDig));
                    // Every rung was taken here by a walk before this one: this one digs, as that one was doing.
                    const last = rungs.at(-1);
                    if (!rung && digging < DIGS[last] && !place.spent && canDig) rung = last;
                    if (!rung && !canDig) {
                        throw new Error(why === 'shutIn'
                            ? `shut in at ${cellText(here)}: nothing leads out on foot, and this ${goal?.onFoot ? 'walk digs no rock' : 'trip was told not to dig'}`
                            : `stuck at ${cellText(here)}: looked round, backed out and tried another way, and this ${goal?.onFoot ? 'walk digs no rock' : 'trip was told not to dig'}`);
                    }
                    if (!rung) {
                        if (!place.spent) Object.assign(place, { spent: true, up: goal?.climbsOut === true, at: now() });
                        const needs = wanting(bot);
                        throw new Error(why === 'shutIn'
                            ? `shut in at ${cellText(here)}: nothing leads out, and digging rock by hand and taking down what I built found no way either. ${needs ? `${needs[0].toUpperCase()}${needs.slice(1)} would get out, or another place to go` : 'Its pickaxe and blocks found no way: it needs another place to go'}`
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
                        } else {
                            handDig.allowFor(bot, goal, { ownBlocks: rung !== 'dig', others: rung === 'breakOut' ? others : null });
                            digging = DIGS[rung];
                            log(bot, rung === 'breakOut'
                                ? 'Still shut in on every side: opening as little as gets me out of what others placed around me.'
                                : why === 'shutIn'
                                ? 'No way out of here on foot: digging rock by hand, or taking down what I built, where nothing else leads out.'
                                : 'Still stuck: digging rock by hand where nothing else gets on.');
                            if (rung !== 'dig') await openLid(bot);
                            moved = true;
                        }
                    } finally {
                        release();
                    }
                    if (bot.interrupt_code) throw new Error('interrupted');
                }
            }
        } finally {
            const opened = handDig.opened?.(bot) ?? [];
            handDig.stop(bot);
            if (opened.length) log(bot, `To get out I broke what someone else had placed: ${opened.join('; ')}. Put it back, or tell them.`);
        }
    }

    return { walk, placeOf: bot => places.get(bot) ?? null };
}
