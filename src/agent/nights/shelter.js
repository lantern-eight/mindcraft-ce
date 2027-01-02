// SPDX-License-Identifier: CC0-1.0
// Making the bot safe for the night, staying there until morning, and getting out again.
//
// The plan (plan.js) is made from what the bot knows, and most of a hillside or of the ground under it it has never seen.
// So each cell is looked at before it is dug, and what it opens is looked at before the bot goes on: a cave, water or
// lava there ends that plan, and another place is tried. A pit is dug from its rim, its floor seen before the bot steps
// in.
//
// What closes a shelter is the bot's to take down again (`mark`), and is opened by the bot itself: in the morning, when
// something hurts it in there or gets in, or when it is to walk somewhere (install.js opens it before the walk). So
// whatever stops the bot part way, it is never locked in.
//
// It lets itself out only with nothing hostile about that it knows of (outside.js), and looks out through the first hole
// it makes: with a mob there the hole is shut again, and until it is, no reflex runs or fights from in there. One that gets
// through all the same shuts the hole itself (`shutAgain`). A walk somebody sends it on opens the shelter whatever is about.
import pf from 'mineflayer-pathfinder';
import { assertActionOwner } from '../action_context.js';
import { isAlive } from '../library/alive.js';
import { shownHealth } from '../library/health.js';
import { CLEAR_MORNING, EVENING, timeOfDay } from '../library/night.js';
import * as skills from '../library/skills.js';
import { setTripWay, tripWayOf } from '../library/trip_way.js';
import * as world from '../library/world.js';
import { isHostile } from '../../utils/mcdata.js';
import { cellReader, closerCount } from './cells.js';
import { centre, digOut, kindAt, lookAbout, lookInto, setDown, stepTo } from './hands.js';
import { createMeals, HEALS_FROM } from './meal.js';
import { choosePlan, DIG_LIMIT_MS, nook as fillIn, wallsRound } from './plan.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const up = (cell, n) => ({ x: cell.x, y: cell.y + n, z: cell.z });
const words = cell => `${cell.x}, ${cell.y}, ${cell.z}`;
const wall = kind => kind === 'solid' || kind === 'falling';
export const cellOf = bot => { const p = bot.entity.position; return { x: Math.floor(p.x), y: Math.floor(p.y + 0.01), z: Math.floor(p.z) }; };

export const TOO_CLOSE = 5;    // blocks: with a hostile this near there is no time to dig in
const RUN_FROM = 8;            // one this near is run from first
const RUN_TO = 16;
const RUN_S = 8;
const PLACES = 4;              // plans tried before giving up
const LOOK_AGAIN_MS = 5000;    // how often the bot looks whether its shelter still stands
const WALK_LIMIT_MS = 12000;   // a walk of a few blocks takes no longer
const HIDE_MS = 60_000;        // how long the bot stays shut in from a mob by day
const HEAL_MS = 180_000;       // and at the most when it is there to get its health back
const WELL = 16;               // health it goes out with again
const WAIT_OUT_MS = 180_000;   // how long it waits for what is about outside to go, past the time it meant to come out
const LOOK_OUT = 10;           // blocks: a hostile this near is not to be let in
const HOLE_SETTLES_MS = 200;   // what lies behind a block dug out has run in, or is in view, by then
const SHUT_AT_ONCE = 2;        // holes: with more to fill than this, a mob outside is in before they are

/** What is thrown where a plan can't be gone on with, in words: another is tried. */
class Unfit extends Error {}

/** The nearest hostile mob the bot sees. */
export const nearestHostile = (bot, within) => world.getNearestEntityWhere(bot, entity => isHostile(entity) && isAlive(bot, entity) && entity.lastSeenAt === undefined, within);

/**
 * @param {object} bot
 * @param {object} options
 * @param {(cell: {x: number, y: number, z: number}) => void} options.mark - says that the next block set down in a cell is
 *   the bot's to take down again
 * @param {(text: string) => void} options.say - a line for the action's result
 * @param {{saw: Function, near: Function}} [options.outside] - what is known to be about outside (outside.js)
 * @param {(what?: {looking: boolean}) => () => void} [options.hold] - keeps lesser reflexes from cutting in until what it
 *   returns is called; `looking` out of a hole it can shut, nearly all of them
 */
export function createShelter(bot, { mark, say, outside = { saw() {}, near: () => null }, hold = () => () => {} }) {
    // The shelter the bot is in or is making: how, the cells it set blocks in, and the way out. Null when there is none.
    let state = null;
    let opened = null;      // the last one it opened
    let working = false;    // the shelter's own walks and fights are under way
    let opening = null;

    const at = cellReader(bot);
    const isDay = (from = 0) => { const time = timeOfDay(bot); return time !== null && time >= from && time < EVENING; };
    const place = async (cell, options = {}) => {
        const was = kindAt(bot, cell);
        const done = await setDown(bot, cell, { ...options, mark });
        // One it had open before is the one it set down last, and still one cell.
        if (done && !wall(was)) state.placed = [...state.placed.filter(other => words(other) !== words(cell)), cell];
        return done;
    };
    // On foot alone, unless told otherwise: a spot a few blocks off that takes digging to get to is not where it looked.
    const goTo = async (cell, way = 'walk') => {
        const before = tripWayOf(bot);
        // Down in a hole, one it had begun, it has to climb out first.
        setTripWay(bot, cellOf(bot).y < cell.y ? 'any' : way);
        // A walk with its goal taken away ends as one that found no way.
        const late = setTimeout(() => bot.pathfinder.setGoal(null), WALK_LIMIT_MS);
        try { await skills.goToGoal(bot, new pf.goals.GoalBlock(cell.x, cell.y, cell.z)); }
        catch (error) { assertActionOwner(bot); throw new Unfit(`no way to ${words(cell)}: ${error.message}`); }
        finally { clearTimeout(late); setTripWay(bot, before); }
    };

    /** Looks at a cell about to be dug, and refuses it when it is not what the plan took it for. */
    async function dig(cell, aim) {
        await lookInto(bot, cell, aim);
        const { kind, free, ms } = at(cell);
        if (kind === 'open') return;
        if (kind !== 'solid' || !free || !(ms <= DIG_LIMIT_MS)) throw new Unfit(`${words(cell)} is ${kind === 'solid' ? 'not to be dug' : kind}`);
        await digOut(bot, cell);
        await wait(HOLE_SETTLES_MS);
        await lookInto(bot, cell, aim);
        if (kindAt(bot, cell) === 'fluid') throw new Unfit(`water or lava ran in at ${words(cell)}`);
    }
    /** The bot steps in only onto a floor it has seen. */
    async function seesFloor(cell, aim) {
        for (const point of [aim, { x: 0.5, y: 1, z: 0.5 }, { ...aim, y: 1.4 }]) {
            await lookInto(bot, cell, point);
            if (kindAt(bot, cell) !== 'unknown') break;
        }
        const kind = kindAt(bot, cell);
        if (!wall(kind)) throw new Unfit(`the floor at ${words(cell)} is ${kind}`);
    }
    const noFluidBeside = cells => {
        for (const cell of cells) if (kindAt(bot, cell) === 'fluid') throw new Unfit(`there is water or lava at ${words(cell)}`);
    };

    /** The bot stands inside: the walls it finds open are filled, and then the way it came in by. */
    async function closeUp({ inside, seal }) {
        await centre(bot, inside);
        const sealed = new Set(seal.map(words));
        for (const cell of [...wallsRound(inside), up(inside, 2), up(inside, -1)]) {
            if (sealed.has(words(cell)) || wall(kindAt(bot, cell))) continue;
            await lookInto(bot, cell);
            const kind = kindAt(bot, cell);
            if (wall(kind)) continue;
            if (kind !== 'open' || !await place(cell)) throw new Unfit(`the side at ${words(cell)} would not close (${kind})`);
        }
        for (const cell of seal) if (!await place(cell)) throw new Unfit(`the hole at ${words(cell)} would not close`);
        if (!skills.isSheltered(bot)) throw new Unfit('it is not closed all round');
    }

    async function hillside(plan) {
        await goTo(plan.stand);
        await centre(bot, plan.stand);
        for (const cell of plan.dig) {
            await dig(cell);
            noFluidBeside(wallsRound(plan.inside));
        }
        await seesFloor(up(plan.inside, -1), { x: 0.5, y: 1, z: 0.5 });
        await stepTo(bot, plan.inside.x + 0.5, plan.inside.z + 0.5, { maxMs: 2500 });
        if (words(cellOf(bot)) !== words(plan.inside)) throw new Unfit(`the bot could not step in at ${words(plan.inside)}`);
        await wait(300); // what was dug falls to the bot
        const release = hold();
        try { await closeUp(plan); } finally { release(); }
    }

    async function pit(plan) {
        await goTo(plan.stand);
        const mouth = up(plan.seal[0], 1), dx = mouth.x - plan.stand.x, dz = mouth.z - plan.stand.z;
        // From the very edge the bot sees all the way down.
        const toRim = () => stepTo(bot, plan.stand.x + 0.5 + dx * 0.33, plan.stand.z + 0.5 + dz * 0.33, { sneak: true, within: 0.08, maxMs: 1200 });
        for (const cell of plan.dig) {
            await toRim();
            // At the far half of the cell's top, which is in view from the rim the longest.
            await dig(cell, { x: 0.5 + dx * 0.25, y: 0.9, z: 0.5 + dz * 0.25 });
            noFluidBeside(wallsRound(plan.inside));
        }
        await toRim();
        await seesFloor(up(plan.inside, -1), { x: 0.5 + dx * 0.25, y: 1, z: 0.5 + dz * 0.25 });
        const down = () => bot.entity.position.y < plan.inside.y + 0.2;
        // From here to the block over its head is a matter of seconds, and a fight in the hole would be a bad one.
        const release = hold();
        try {
            await stepTo(bot, mouth.x + 0.5, mouth.z + 0.5, { over: true, within: 0.05, maxMs: 2000, done: down });
            // The server can hold the bot up at each block it has just dug.
            for (let i = 0; i < 60 && !down(); i++) await wait(50);
            if (!down()) throw new Unfit('the bot could not get into the pit');
            await wait(300);
            await closeUp(plan);
        } finally { release(); }
    }

    async function walls(plan) {
        await centre(bot, plan.stand);
        const roof = up(plan.stand, 2);
        for (const cell of plan.seal) {
            const overhead = cell.y === roof.y && words(cell) !== words(roof);
            if (!await place(cell, { jump: overhead })) throw new Unfit(`no block would go in at ${words(cell)}`);
        }
        if (!skills.isSheltered(bot)) throw new Unfit('it is not closed all round');
    }

    /** What is open of the place it stands in already is a matter of seconds, and a fight in there a bad one. */
    async function nook(plan) {
        const release = hold();
        try { await closeUp(plan); } finally { release(); }
    }

    /** A hostile in the shelter with the bot, as it sees it. */
    function guest() {
        const mob = nearestHostile(bot, 2);
        return mob && Math.abs(mob.position.y - bot.entity.position.y) < 1.2 ? mob : null;
    }

    /** Fights a guest. The fight walks after it, and no walk of the shelter's own opens it. */
    async function fight(mob) {
        working = true;
        try { return await skills.attackEntity(bot, mob, true); } finally { working = false; }
    }

    const BUILD = { hillside, pit, walls, nook };
    const DONE = { hillside: 'in a pocket you dug into the hillside', pit: 'in a pit you dug, with a block over you', walls: 'behind walls you put up', nook: 'in the hole you stood in, with what was open of it filled' };

    /** Looks out of the hole made at a cell. Whether a hostile is near out there. */
    async function mobOutside(cell) {
        await lookInto(bot, cell, { y: 0.6 });
        await wait(150);
        const mob = nearestHostile(bot, LOOK_OUT);
        if (mob) outside.saw([{ name: mob.name, up: mob.position.y - bot.entity.position.y }]);
        return Boolean(mob);
    }

    /**
     * Takes down what closes the shelter, far enough to get out, and all of it with `all`. With `peek` it looks out through
     * the first hole, and shuts it again on a mob.
     * @returns {Promise<boolean>} false when it was shut again
     */
    async function takeDown({ all = false, peek = false } = {}) {
        const mine = state;
        if (!mine) return true;
        const cells = mine.placed.filter(cell => wall(kindAt(bot, cell)));
        const way = mine.kind === 'walls' ? oneSide(cells, mine.inside) : cells;
        const order = [...way.sort((a, b) => b.y - a.y), ...(all ? cells.filter(cell => !way.includes(cell)).sort((a, b) => b.y - a.y) : [])];
        opened = mine;
        let release = peek ? hold({ looking: true }) : null;
        const looked = () => { release?.(); release = null; };
        try {
            // Twice over: one that others hide comes into view once those are gone.
            for (let round = 0; round < 2; round++) for (const cell of order) {
                if (!wall(kindAt(bot, cell))) continue;
                try {
                    await lookInto(bot, cell);
                    await digOut(bot, cell);
                    if (release && await mobOutside(cell) && await place(cell)) return false;
                    looked();
                } catch (error) { assertActionOwner(bot); if (round) console.warn(`[nights] ${words(cell)} would not open: ${error.message}`); }
            }
        } finally { looked(); }
        if (state === mine) state = null;
        return true;
    }

    /**
     * The blocks to get out by, of those that stand: one side of the walls, whole, the last that went up. A side the bot
     * set two blocks in comes first, since the rest of one is what was there before.
     */
    function oneSide(cells, inside) {
        const columns = new Map();
        for (const cell of cells) {
            if (cell.y - inside.y > 1 || (cell.x === inside.x && cell.z === inside.z)) continue;
            const key = `${cell.x}, ${cell.z}`;
            columns.set(key, [...(columns.get(key) ?? []), cell]);
        }
        const sides = [...columns.values()];
        return sides.findLast(side => side.length === 2) ?? sides.at(-1) ?? cells;
    }

    /** Out of the shelter, with all of it taken down. False when a mob is about outside: it is still shut in. */
    async function getOut() {
        const out = state?.out;
        if (outside.near() || !await takeDown({ all: true, peek: true })) return false;
        if (out) await goTo(out, 'any').catch(error => { assertActionOwner(bot); console.warn(`[nights] ${error.message}`); });
        return true;
    }

    return {
        /**
         * What the bot is in or at work on, for the prompt, the walks and its bed: { kind, closed, inside } or null, as with one
         * it has left without opening it or was stopped at part way. `closed` while it is shut in there.
         */
        get now() {
            const shut = Boolean(state) && skills.isSheltered(bot);
            if (!shut && !working && !(state?.closed && words(state.inside) === words(cellOf(bot)))) return null;
            return state && { kind: state.kind, closed: state.closed && shut, inside: state.inside };
        },
        /** Whether the bot is shut in by what it placed, with nothing of the shelter's own under way. */
        get holds() { return Boolean(state) && !working && state.placed.length > 0 && skills.isSheltered(bot); },
        forget() { state = null; opened = null; working = false; },

        /**
         * Makes the spot safe, or finds that it is. Tries another place when one turns out unfit. With `here`, only what
         * is open of the pocket the bot stands in is filled: it goes nowhere for it, not even away from a mob.
         * @returns {Promise<boolean>} whether the bot is shut in
         */
        async make({ here = false } = {}) {
            if (skills.isSheltered(bot)) {
                // One it has left without opening it is not the one it is in now.
                if (!state || words(state.inside) !== words(cellOf(bot))) state = { kind: 'found', placed: [], closed: true, inside: cellOf(bot), out: cellOf(bot) };
                say(`You are shut in all round already, at ${words(cellOf(bot))}.`);
                return true;
            }
            working = true;
            try {
                const near = here ? null : nearestHostile(bot, RUN_FROM);
                if (near) {
                    say(`A ${near.name} is close: getting away from it first.`);
                    await skills.avoidEnemies(bot, RUN_TO, RUN_S);
                    const still = nearestHostile(bot, TOO_CLOSE);
                    if (still) { say(`There is no time to dig in: a ${still.name} is ${Math.round(bot.entity.position.distanceTo(still.position))} blocks away. Get away from it, or fight it, first.`); return false; }
                }
                const tried = new Set();
                let why = '';
                for (let i = 0; i < (here ? 1 : PLACES); i++) {
                    const choose = () => here ? fillIn(at, cellOf(bot), closerCount(bot)) : choosePlan(at, cellOf(bot), { have: closerCount(bot), bottom: bot.game?.minY ?? -64, tried: one => tried.has(`${one.kind} ${words(one.inside)}`) });
                    // With mobs about there is no time for a look at every place there is: what it knows of will do.
                    let plan = choose();
                    if (!plan && !here) { await lookAbout(bot, -0.55); plan = choose(); }
                    // Walls go up over the bot's head, where it has not looked yet.
                    if (!plan && !here) { await lookAbout(bot, 0.6); await bot.look(bot.entity.yaw, 1.4, true); await wait(60); plan = choose(); }
                    if (!plan) break;
                    tried.add(`${plan.kind} ${words(plan.inside)}`);
                    state = { kind: plan.kind, placed: [], closed: false, inside: plan.inside, out: plan.out ?? plan.stand };
                    console.log(`[nights] Making a shelter: ${plan.kind} at ${words(plan.inside)}, from ${words(plan.stand)}, with ${closerCount(bot)} blocks in the bag.`);
                    let unfit = null;
                    try { await BUILD[plan.kind](plan); }
                    catch (error) { assertActionOwner(bot); unfit = error; }
                    if (!unfit) {
                        state.closed = true;
                        say(`You have shut yourself in, ${DONE[plan.kind]}, at ${words(plan.inside)}.`);
                        return true;
                    }
                    console.log(`[nights] That one came to nothing: ${unfit.message}`);
                    why = unfit.message;
                    await takeDown({ all: true });
                }
                state = null;
                if (here) return false;
                say(`Found no place here to shut yourself in${why ? ` (the last one: ${why})` : ''}. It takes ground you can dig, or 10 blocks to wall yourself in with: you have ${closerCount(bot)}.`);
                return false;
            } finally { working = false; }
        },

        /**
         * Stays shut in until morning, and gets out. `hiding` from a mob by day it stays a minute, or until morning when
         * the evening has come by then, and longer when it is hurt and gets its health back in there. A mob that got in
         * is fought. Ends early when something else hurts the bot in there, or the fight goes badly. With a hostile about
         * outside it waits on for a few minutes, and is then still shut in.
         * @returns {Promise<boolean>} whether it stayed as long as it meant to
         */
        async stay({ hiding = false, called = () => false } = {}) {
            for (const mode of ['unstuck', 'hunting', 'torch_placing', 'item_collecting', 'elbow_room']) bot.modes?.pause?.(mode);
            const inside = state?.inside ?? cellOf(bot);
            const started = Date.now();
            const meals = createMeals(bot, say);
            let health = bot.health, looked = started, why = null, night = !hiding, due = null, out = false;
            const heals = () => bot.health < WELL && bot.food >= HEALS_FROM && Date.now() - started < HEAL_MS;
            while (!why && !out) {
                assertActionOwner(bot);
                await wait(300);
                // Hiding by day into the evening, it stays for the night.
                if (!isDay()) { night = true; due = null; }
                else if (night ? isDay(CLEAR_MORNING) : Date.now() - started >= HIDE_MS && !heals()) {
                    due ??= Date.now();
                    if (!outside.near() && !guest()) {
                        working = true;
                        try { out = await getOut(); } finally { working = false; }
                        if (out) break;
                        health = bot.health;
                    }
                    if (Date.now() - due >= WAIT_OUT_MS) break;
                }
                if (!isDay() && called() && !outside.near() && !guest()) {
                    working = true;
                    try { if (await getOut()) { say('Somebody else lies in bed now, so you came out of your shelter to lie down as well.'); return true; } } finally { working = false; }
                    health = bot.health;
                }
                // Hunger takes health as well, and nothing in here is to blame for it.
                const hurt = bot.health < health && bot.food > 0;
                health = bot.health;
                if (hurt || guest()) {
                    if (!guest()) await lookAbout(bot, 0);
                    // What came in with the bot is in there with it, and there is no way round a fight.
                    const mob = guest();
                    if (!mob) why = 'something hurt you in there';
                    else if (!await fight(mob) && guest()) why = `a ${mob.name} got in`;
                    health = bot.health;
                    continue;
                }
                if (await meals.have()) continue;
                if (Date.now() - looked < LOOK_AGAIN_MS) continue;
                looked = Date.now();
                if (skills.isSheltered(bot)) continue;
                for (const cell of [...wallsRound(inside), up(inside, 2)]) {
                    if (kindAt(bot, cell) === 'open' && state && !await place(cell)) why = `the shelter was opened at ${words(cell)}`;
                }
            }
            if (why) {
                working = true;
                try { await takeDown(); } finally { working = false; }
                say(`You opened the shelter: ${why}.${isDay() ? '' : ' It is still night.'}`);
                return false;
            }
            const when = night ? 'It is morning' : `You hid for ${Math.max(1, Math.round((Date.now() - started) / 60_000))} min`;
            const about = outside.near();
            if (out) say(`${when}, and you are out again. Health ${shownHealth(bot.health)}.${night ? '' : ' Look what is about.'}`);
            else say(`${when}, but ${about ? `a ${about.name.replaceAll('_', ' ')} is close outside` : 'something hostile is close outside'}. You are still shut in and safe. You come out by yourself once it is gone, and any job that needs a walk opens the shelter at once.`);
            return true;
        },

        /** Opens the shelter and gets out of it, unless a mob is about: for a bot left shut in with nothing else to do. */
        async leave() {
            working = true;
            try { return await getOut(); } finally { working = false; }
        },

        /**
         * Shuts the shelter it has opened, or is opening, while it stands in it and has little to fill. What closes it may
         * be stopped part way like any shelter, and it comes out of it in the same way.
         * @returns {Promise<boolean>} whether the bot is shut in
         */
        async shutAgain() {
            const last = opened;
            if (!last || words(last.inside) !== words(cellOf(bot)) || guest()) return false;
            const holes = last.placed.filter(cell => !wall(kindAt(bot, cell)));
            if (!holes.length || holes.length > SHUT_AT_ONCE) return false;
            state = last;
            working = true;
            try { for (const cell of holes) if (!await place(cell)) break; } finally { working = false; }
            if (skills.isSheltered(bot)) return true;
            state = null;
            return false;
        },

        /** Opens the way out, once however many ask, for something else the bot is to do. */
        open() {
            opening ??= (async () => {
                working = true;
                try { await takeDown(); } finally { working = false; opening = null; }
            })();
            return opening;
        },
    };
}
