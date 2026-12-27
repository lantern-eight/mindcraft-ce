// SPDX-License-Identifier: CC0-1.0
// Lava let in by a dig: the hole is shut at once, and the bot goes another way.
//
// Deep down, a block a tunnel is dug through can be all that holds back a pocket of lava. The lava takes about a
// second and a half to run into the hole, and as long again for each block after it, which is time enough for a player:
// they put a block back in the hole before they do anything else, step back if they stood in it, and dig round. This
// does the same for every dig the bot makes, whoever asks for it: a walk that digs its way, a box cleared by
// fillBlocks, a block collected.
//
//   - A dig that opens a cell beside or under lava the bot knows of doesn't end until the hole is shut (`DIG`). Who
//     asked for the dig waits for it, so nothing walks the bot on into the hole meanwhile.
//   - Down where lava is common, the bot looks up into what it has opened at head height before it steps in. It digs with
//     its eyes on the block, and what is over that is out of its view.
//   - Lava the bot had not seen shows when it runs into a cell dug a short while ago. Then what the bot is digging is
//     broken off and its walk is held (`GOTO`), the hole is shut, and the walk is planned again.
//   - A bot that stands in the hole or under it steps back along its own way first. With nothing to put in the hole, or
//     no way to get it in, it walks back out of the lava's reach and says so.
//   - The block it put in stays: it is not dug again for a while, by a route or by hand.
//
// The way round is the route's own affair: it digs no block beside lava the bot knows of. Lava under a hole is left, since
// lava doesn't rise. Once the bot's body is in lava this stands aside for the climb out (lava_escape.js).
import Vec3 from 'vec3';
import { DIG, GOTO } from '../body/points.js';
import { ROUTE_DIG } from '../library/route_search.js';
import { worldQueries } from '../library/world_queries.js';
import { holdHand } from '../hand.js';
import settings from '../settings.js';
import { inLava, keysToward } from './lava_escape.js';

const DUG_MS = 15000;     // lava in a cell dug this recently came in by the bot's own dig
const KEPT_MS = 600000;   // how long a block put in a hole is not dug again
const REACH = 4.5;
const SEEN_NEAR = 6;      // a hole this far off is the bot's to shut
const BACK = 2;           // steps back from a hole the bot stands in or under
const AWAY = 5;           // steps back from one that stays open: lava runs three blocks out from where it springs
const AWAY_NETHER = 9;    // and seven in the Nether
const STEP_MS = 900;
const LAVA_COMMON = 16;   // at this height and lower in the Overworld, and anywhere in the Nether, lava lies in the rock
const TRIES = 3;
const SIDES = [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]; // where lava runs into a cell from
const FACES = [...SIDES, [0, -1, 0]];
const LEVEL = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const KEYS = ['forward', 'back', 'left', 'right', 'jump', 'sprint'];

// What a hole is filled with, best first: common, cheap and solid. Planks burn, so they are the last resort.
const FILL = [
    /^(cobblestone|cobbled_deepslate|dirt|coarse_dirt|netherrack|tuff|andesite|diorite|granite|stone|deepslate|blackstone|basalt|sandstone|end_stone)$/,
    /_planks$/,
];

const isLava = block => /lava$/.test(block?.name ?? '');
const solid = block => block?.boundingBox === 'block';
const keyOf = at => `${at.x},${at.y},${at.z}`;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/** The item to fill a hole with, or null. */
export function fillerOf(items) {
    for (const kind of FILL) {
        const found = items.find(item => kind.test(item.name));
        if (found) return found;
    }
    return null;
}

/** Whether lava known to the bot runs into a cell: it stands beside it, over it or in it. */
export const lavaRunsInto = (blockAt, at) =>
    isLava(blockAt(at)) || SIDES.some(([x, y, z]) => isLava(blockAt({ x: at.x + x, y: at.y + y, z: at.z + z })));

/** Whether a body standing at `feet` is in a cell, or, with `under`, right under it, where what runs in comes down on it. */
export function bodyMeets(feet, at, { under = false, half = 0.3 } = {}) {
    return feet.x + half > at.x && feet.x - half < at.x + 1 && feet.z + half > at.z && feet.z - half < at.z + 1
        && at.y + 1 > feet.y && at.y < feet.y + (under ? 2.8 : 1.8);
}

/**
 * The way back from a hole: the cells to walk through, over ground the bot knows and clear of lava, to the one farthest
 * from the hole within so many steps. Empty when there is nowhere better than where it stands.
 * @param {(cell: {x: number, y: number, z: number}) => object|null} blockAt - the block the bot knows of there
 * @param {{x: number, y: number, z: number}} feet - where the bot stands
 * @param {{x: number, y: number, z: number}} hole
 * @param {number} steps
 */
export function wayBack(blockAt, feet, hole, steps) {
    const open = cell => { const block = blockAt(cell); return Boolean(block) && !solid(block) && !/lava|fire|water/.test(block.name); };
    const stands = cell => solid(blockAt({ ...cell, y: cell.y - 1 })) && !/magma|campfire/.test(blockAt({ ...cell, y: cell.y - 1 }).name)
        && open(cell) && open({ ...cell, y: cell.y + 1 });
    const off = cell => Math.abs(cell.x - hole.x) + Math.abs(cell.z - hole.z) + (cell.y > hole.y ? cell.y - hole.y : 0);
    const start = { x: Math.floor(feet.x), y: Math.floor(feet.y), z: Math.floor(feet.z) };
    const seen = new Set([keyOf(start)]);
    let edge = [{ cell: start, path: [] }], best = { cell: start, path: [] };
    for (let step = 0; step < steps && edge.length; step++) {
        const next = [];
        for (const { cell, path } of edge) {
            for (const [dx, dz] of LEVEL) for (const dy of [0, 1, -1]) {
                const to = { x: cell.x + dx, y: cell.y + dy, z: cell.z + dz };
                if (seen.has(keyOf(to)) || !stands(to)) continue;
                // Up a step the head needs room over where it stands, and down one, over where it goes.
                if (dy === 1 && !open({ ...cell, y: cell.y + 2 })) continue;
                if (dy === -1 && !open({ ...to, y: to.y + 2 })) continue;
                if (to.x === hole.x && to.z === hole.z) continue;
                seen.add(keyOf(to));
                const way = { cell: to, path: [...path, to] };
                if (off(to) > off(best.cell)) best = way;
                next.push(way);
            }
        }
        edge = next;
    }
    return best.path;
}

/**
 * Shuts the holes the bot's digs open onto lava, for as long as the module is on the bot.
 * @param {object} ctx - the module's context
 * @param {object} [options]
 * @param {() => boolean} [options.on] - whether it is to act now
 * @param {() => number} [options.now]
 */
export function installLavaShut(ctx, { on = () => true, now = Date.now } = {}) {
    const { agent } = ctx;
    const dug = new Map();   // cell -> when the bot dug it
    const kept = new Map();  // cell -> when a block was put in it against lava
    const waiting = [];      // holes still to shut
    let work = null;         // the shutting under way, as a promise
    let digging = 0;
    let walks = 0;           // walks under way that wait for the work by themselves (GOTO)

    const known = at => worldQueries(agent.bot).believedAt(agent.bot, new Vec3(at.x, at.y, at.z));
    const spot = ({ x, y, z }) => ({ x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) });
    const acts = () => on() && Boolean(agent.bot?.entity) && !['creative', 'spectator'].includes(agent.bot.game?.gameMode);
    const inIt = () => inLava(known, agent.bot.entity.position);
    const far = at => Math.hypot(at.x + 0.5 - agent.bot.entity.position.x, at.y + 0.5 - agent.bot.entity.position.y - 1, at.z + 0.5 - agent.bot.entity.position.z);
    const stopped = () => agent.bot.interrupt_code || !acts() || inIt();
    const inNether = () => /nether/.test(agent.bot.game?.dimension ?? '');
    const tell = text => { agent.bot.output = `${agent.bot.output ?? ''}${text}\n`; };

    /** Whether a block is one the bot put in a hole against lava a while ago. */
    function holdsBack(at) {
        const since = kept.get(keyOf(at));
        if (since === undefined) return false;
        if (now() - since < KEPT_MS) return true;
        kept.delete(keyOf(at));
        return false;
    }

    /** Puts a block into a cell from where the bot stands. True when there is one there now. */
    async function fill(at) {
        const bot = agent.bot, item = fillerOf(bot.inventory.items());
        if (solid(bot.blockAt(new Vec3(at.x, at.y, at.z), false))) return true;
        if (!item || far(at) > REACH + 0.5) return false;
        const release = holdHand(bot, 'place');
        try {
            await bot.equip(item, 'hand');
            for (const [dx, dy, dz] of FACES) {
                if (stopped()) return false;
                const against = bot.blockAt(new Vec3(at.x + dx, at.y + dy, at.z + dz), false);
                if (!solid(against)) continue;
                try { await bot.placeBlock(against, new Vec3(-dx, -dy, -dz)); } catch { /* another side may take it */ }
                if (solid(bot.blockAt(new Vec3(at.x, at.y, at.z), false))) return true;
            }
            return false;
        } finally { release(); }
    }

    /** Walks back from a hole on the keys: nothing may plan a route while the lava comes. */
    async function stepBack(hole, steps) {
        const bot = agent.bot, path = wayBack(known, bot.entity.position, hole, steps);
        try {
            for (const cell of path) {
                const until = now() + STEP_MS;
                while (now() < until && !stopped()) {
                    const p = bot.entity.position, dx = cell.x + 0.5 - p.x, dz = cell.z + 0.5 - p.z;
                    if (Math.hypot(dx, dz) < 0.3 && Math.floor(p.y + 0.01) === cell.y) break;
                    const keys = keysToward(bot.entity.yaw, dx, dz);
                    for (const key of ['forward', 'back', 'left', 'right']) bot.setControlState(key, keys[key]);
                    bot.setControlState('jump', cell.y > p.y + 0.5);
                    await wait(50);
                }
                if (stopped()) break;
            }
        } finally { for (const key of KEYS) bot.setControlState(key, false); }
        return path.length > 0;
    }

    async function shut(at) {
        const bot = agent.bot, place = `(${at.x}, ${at.y}, ${at.z})`;
        bot.clearControlStates();
        for (let tries = 0; tries < TRIES && !stopped(); tries++) {
            // A hole overhead is shut from under it where that goes: the lava is still on its way down.
            if (bodyMeets(bot.entity.position, at, { under: tries > 0 })) await stepBack(at, BACK);
            const item = fillerOf(bot.inventory.items());
            if (!item) break;
            if (await fill(at)) {
                kept.set(keyOf(at), now());
                tell(`There was lava behind the block at ${place}. You shut the hole again with ${item.name}.`);
                return;
            }
        }
        if (stopped()) return;
        const none = !fillerOf(bot.inventory.items());
        await stepBack(at, inNether() ? AWAY_NETHER : AWAY);
        const why = none ? 'you have no block to shut it with' : 'you could not get a block into it';
        tell(`Lava is coming in through the hole you dug at ${place}, and ${why}. You backed away from it.`);
        if (!agent.shut_up && settings.narrate_behavior) agent.openChat?.(`I dug into lava at ${place.slice(1, -1)} and ${none ? 'have nothing to shut it with' : 'could not shut it'}. Backing away.`);
    }

    /** Looks at what is over a cell just opened, where the bot does not know it and it may be lava. */
    async function lookUpInto(at) {
        const bot = agent.bot, over = { x: at.x, y: at.y + 1, z: at.z };
        if (typeof bot.look !== 'function' || at.y < Math.floor(bot.entity.position.y) + 1 || known(over)) return;
        if (at.y > LAVA_COMMON && !inNether()) return;
        // Only as far up as it takes to have it on the screen: a tunnel is a look for each block of it.
        const eye = bot.entity.position.offset(0, bot.entity.eyeHeight ?? 1.62, 0), dx = at.x + 0.5 - eye.x, dz = at.z + 0.5 - eye.z;
        const yaw = Math.atan2(-dx, -dz), up = Math.atan2(at.y + 1 - eye.y, Math.hypot(dx, dz));
        try {
            for (const short of [0.5, 0.25, 0]) {
                if (stopped()) return;
                await bot.look(yaw, up - short, true);
                if (known(over)) return;
            }
        } catch { /* it goes by what it knows */ }
    }

    /** Shuts a hole, and any other that turns up meanwhile. Everything that waits for it waits for the same work. */
    function shutLava(at) {
        if (!waiting.some(other => keyOf(other) === keyOf(at))) waiting.push(at);
        work ??= (async () => {
            try {
                while (waiting.length && !stopped()) await shut(waiting.shift());
            } catch (error) {
                console.warn('[lava] Could not shut the hole:', error.message);
            } finally { waiting.length = 0; work = null; }
        })();
        return work;
    }

    ctx.intercept(DIG, 'lava', async (next, block, ...rest) => {
        const at = block?.position ? spot(block.position) : null;
        if (!at || !acts()) return next(block, ...rest);
        if (holdsBack(at)) throw new Error(`The block at (${at.x}, ${at.y}, ${at.z}) holds back lava. Go round it.`);
        if (dug.size >= 64) dug.delete(dug.keys().next().value);
        dug.set(keyOf(at), Infinity);
        digging++;
        try {
            return await next(block, ...rest);
        } finally {
            digging--;
            const open = !solid(agent.bot.blockAt(new Vec3(at.x, at.y, at.z), false));
            if (open) dug.set(keyOf(at), now()); else dug.delete(keyOf(at));
            const goesOn = () => open && !work && acts() && !inIt() && !agent.bot.interrupt_code;
            if (goesOn()) await lookUpInto(at);
            if (work) await work;
            else if (goesOn() && lavaRunsInto(known, at)) await shutLava(at);
        }
    });

    // Lava where the bot dug a moment ago, which it had not seen: it ran in from behind.
    const watch = (before, block) => {
        const at = block?.position ? spot(block.position) : null;
        if (!at || !isLava(block) || isLava(before) || !acts() || inIt() || far(at) > SEEN_NEAR) return;
        const since = dug.get(keyOf(at));
        if (since === undefined || now() - since > DUG_MS) return;
        dug.delete(keyOf(at));
        const bot = agent.bot, goal = bot.pathfinder?.goal ?? null;
        const underWay = Boolean(work), held = walks > 0;
        const done = shutLava(at);
        if (underWay) return;
        if (digging) { bot.stopDigging(); return; } // whoever digs waits for the work
        if (!goal) return;
        bot.pathfinder.setGoal(null);
        // A walk sent by its goal alone has nobody waiting for it: it is given its goal back.
        if (!held) done.then(() => { if (!bot.pathfinder.goal && !bot.interrupt_code) bot.pathfinder.setGoal(goal, Boolean(goal.entity)); });
    };
    if (typeof agent.bot?.on === 'function') ctx.listen(agent.bot, 'blockUpdate', watch);

    ctx.intercept(GOTO, 'lava', async (next, goal, ...rest) => {
        walks++;
        try {
            for (;;) {
                try {
                    return await next(goal, ...rest);
                } catch (error) {
                    if (!work || agent.bot.interrupt_code) throw error;
                    await work;
                    if (agent.bot.interrupt_code) throw error;
                }
            }
        } finally { walks--; }
    });

    ctx.intercept(ROUTE_DIG, 'lava', (mayDig, movements, block) => !(block?.position && kept.size && holdsBack(block.position)) && mayDig(movements, block));

    return { shutLava, holdsBack, watch, get busy() { return Boolean(work); } };
}
