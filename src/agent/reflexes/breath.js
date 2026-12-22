// SPDX-License-Identifier: CC0-1.0
// The drowning reflex, `drowning_safety`: swim to air before it runs out.
//
// `self_preservation` holds jump while the bot's head is under water and nothing is walking it, and in open water
// that brings it up. Under a ceiling (a cave pool, a lid of ice, a flooded tunnel) jumping only presses it against
// the roof, and nothing else moves it: a bot left under water while it waits for the model drowns there. A player
// watches their air, and when it runs low and they aren't getting anywhere, swims for the nearest place they can
// breathe.
//
// The bot does the same. Its air is what a player sees as bubbles (`bot.oxygenLevel`, 0 to 20, which mineflayer
// reads the same way on both editions). This mode sits just before `self_preservation` in the list of modes
// (install.js), and acts when the air is going down and:
//   - the bot is idle, and has lost a few bubbles (16 of 20 left): jumping hasn't brought it up. Under a roof (the
//     water straight over its head ends in a solid block it knows of) it goes at the first bubble lost, as a
//     player under a lid heads for the way out at once rather than spend their air waiting;
//   - or an action is running but has stood still for five seconds without digging, and half the air is gone: the
//     action has stalled under water. An action that is moving, or digging (breaking out through ice), is left to
//     get on with it.
// Then it makes for the nearest cell it knows where its head would be in the air: the surface of the water under
// open air, or dry ground. To a surface with nothing it knows of between, it swims straight there on the keys,
// giving up when it stops getting closer and stops rising; to dry ground, or with something in the way, it walks
// (`goToGoal`, as every walk does, with the pathfinder breaking ice over its head where that is the way). When it
// knows of no air, or of no surface (dry ground beyond the pool may lie past a wall it hasn't seen), it looks round
// first, up as well, a quarter turn at a time, with its eyes sunk out of any roof it was pressed up against.
//
// When every bit of air it knows is above a roof right over its head (a frozen pool), and the roof is in reach and
// quick to break, it breaks it first, as a player would: standing on the bottom, since a block dug while floating
// takes five times as long as one dug standing (and five times as long again under water). Then it swims up the
// hole.
//
// Choosing where to go is a decision, so it reads blocks through world.js's provider: what the bot touches, sees
// and remembers under fair play. Water and ice are see-through, so a bot under ice sees the air above it.
import pf from 'mineflayer-pathfinder';
import Vec3 from 'vec3';
import convoManager from '../conversation.js';
import settings from '../settings.js';
import { worldQueries } from '../library/world_queries.js';
import { goToGoal } from '../library/skills.js';
import { editionOf } from '../edition/index.js';
import { keysToward } from './lava_escape.js';

export const MODE_NAME = 'drowning_safety';

const IDLE_AIR = 16;        // of 20: idle, a few bubbles gone, and jumping hasn't brought the head up
const ROOFED_AIR = 19;      // of 20: idle under a roof, the first bubble gone
const BUSY_AIR = 10;        // of 20: an action that stalled under water, with half the air gone
const FALLING_MS = 2000;    // the air counts as going down when it last went down this recently
const STALL_MS = 5000;      // an action that hasn't moved a block in this long has stalled
const RETRY_MS = 2000;      // after a swim that failed, the wait before the next
const REACH = 8;            // blocks out, round the bot, to look for air
const RISE = 6;             // blocks up, and BELOW down, to look for air
const BELOW = 2;
const CHOICES = 12;         // the nearest cells with air, handed to the pathfinder to choose among
const ROOF_MS = 5000;       // the longest dig, standing on the bottom, worth making through a roof
const SINK_MS = 2500;       // how long to let the bot sink to the bottom before breaking the roof anyway
// A dig's time is fixed as it starts, and off the ground it is five times as long. A bot resting on the bottom
// can be counted on the ground a moment late (on Bedrock up to a second): a dig begun then took 19 s for a block
// of ice, with the bot out of air. So past SINK_MS it waits up to this much more, while the dig as it would be
// timed now is too slow.
const LAND_MS = 1500;
const SWIM_MS = 4000;       // the longest swim straight to air
const STUCK_MS = 1000;      // a straight swim that has come no closer to its column in this long gives up
const FITS = 0.15;          // off a column's middle, each way, a body 0.6 wide still rises clear of its sides
const DUCK_MS = 1000;       // the longest it sinks to bring its eyes down out of a roof before looking round
const EYE_HEIGHT = 1.62;    // a standing player's eyes over their feet, when mineflayer doesn't say
const KEYS = ['forward', 'back', 'left', 'right'];

const solid = block => Boolean(block) && block.boundingBox !== 'empty';
const isWater = block => Boolean(block) && /water|bubble_column/.test(block.name);
const isAir = block => Boolean(block) && /^(cave_|void_)?air$/.test(block.name);
const BURNS = /lava|fire|magma|campfire/;

/**
 * Whether a body standing (or floating) with its feet in `cell` has its head in the air: the cell over it is air
 * the bot knows, and the cell itself is water (the surface), or open with ground under it (dry land).
 * @param {(pos: {x:number,y:number,z:number}) => object|null} blockAt - reads blocks the fair way
 */
export function breathable(blockAt, cell) {
    const head = blockAt({ ...cell, y: cell.y + 1 });
    if (!isAir(head)) return false;
    const feet = blockAt(cell);
    if (!feet || BURNS.test(feet.name)) return false;
    if (isWater(feet)) return true;
    if (solid(feet)) return false;
    const ground = blockAt({ ...cell, y: cell.y - 1 });
    return solid(ground) && !BURNS.test(ground.name);
}

/**
 * The cells the bot knows of, round it, where its head would be in the air, nearest first: all of them unless
 * `count` says, so that dry ground beside the pool can't crowd a surface a little farther off out of the list.
 * @param {(pos: object) => object|null} blockAt
 * @param {{x:number, y:number, z:number}} feet - the bot's position
 * @returns {{x:number, y:number, z:number}[]}
 */
export function airCells(blockAt, feet, { reach = REACH, rise = RISE, below = BELOW, count = Infinity } = {}) {
    const here = { x: Math.floor(feet.x), y: Math.floor(feet.y), z: Math.floor(feet.z) };
    const found = [];
    for (let dx = -reach; dx <= reach; dx++) for (let dz = -reach; dz <= reach; dz++) {
        if (dx * dx + dz * dz > reach * reach) continue;
        // In each column, the lowest such cell: a swimmer comes up to the first air over them.
        for (let dy = -below; dy <= rise; dy++) {
            const cell = { x: here.x + dx, y: here.y + dy, z: here.z + dz };
            if (breathable(blockAt, cell)) { found.push({ ...cell, d: Math.hypot(dx, dy, dz) }); break; }
        }
    }
    found.sort((a, b) => a.d - b.d);
    return found.slice(0, count).map(({ x, y, z }) => ({ x, y, z }));
}

/**
 * The roof to break, over the bot's head, when no air it knows of can be swum to straight through open water: the
 * first cell that isn't water in the column over its head, solid, and within `reach` of its eye. Null when there
 * is none, or when some air can be swum to (round the roof's edge, through a hole in it).
 * @param {(pos: object) => object|null} blockAt
 * @param {{x:number, y:number, z:number}} feet - the bot's position
 * @param {{x:number, y:number, z:number}[]} cells - the air cells it knows of (airCells)
 * @returns {{x:number, y:number, z:number}|null}
 */
export function roofToBreak(blockAt, feet, cells, { reach = 4.5 } = {}) {
    if (!cells.length || cells.some(cell => swimLineClear(blockAt, feet, cell))) return null;
    const x = Math.floor(feet.x), z = Math.floor(feet.z);
    const eye = feet.y + 1.62;
    for (let y = Math.floor(feet.y) + 1; y + 0.5 - eye <= reach; y++) {
        const block = blockAt({ x, y, z });
        if (isWater(block)) continue;
        return solid(block) ? { x, y, z } : null;
    }
    return null;
}

/**
 * Whether the bot's head is under water with a roof over it: the water straight up from its head ends in a solid
 * block. Air over the water, or a cell never seen, is no roof.
 * @param {(pos: object) => object|null} blockAt - the fair reader
 */
export function roofOver(blockAt, feet) {
    const x = Math.floor(feet.x), z = Math.floor(feet.z);
    const head = Math.floor(feet.y + 1.62);
    if (!isWater(blockAt({ x, y: head, z }))) return false;
    for (let y = head + 1; y <= head + RISE; y++) {
        const block = blockAt({ x, y, z });
        if (isWater(block)) continue;
        return solid(block);
    }
    return false;
}

/**
 * Whether to swim for air now.
 * @param {object} state - {air, falling, idle, roofed, stalled, digging}
 */
export function needsAir({ air, falling, idle, roofed, stalled, digging }) {
    if (!Number.isFinite(air) || !falling) return false;
    if (idle) return air <= (roofed ? ROOFED_AIR : IDLE_AIR);
    return air <= BUSY_AIR && stalled && !digging;
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * The mode. Each round it reads the bot's air and how it is moving, and swims for air when it must.
 * @param {object} [options]
 * @param {() => number} [options.now]
 * @param {(bot: object, goal: object) => Promise<boolean>} [options.walk] - the walk, for tests
 * @param {(bot: object, cell: object) => Promise<boolean>} [options.swim] - the straight swim, for tests
 */
export function createBreath({ now = Date.now, walk = goToGoal, swim = swimTo } = {}) {
    let lastAir = null, droppedAt = -Infinity;
    let anchor = null, anchorAt = 0, failedAt = -Infinity;
    const mode = {
        name: MODE_NAME,
        description: 'Swim to the nearest air when running out of breath under water: when idle, or when an action has stalled there. No action pauses it.',
        interrupts: ['all'],
        on: true,
        active: false,
        update: agent => round(agent),
    };

    function round(agent) {
        const bot = agent.bot;
        if (!bot?.entity) return;
        const air = bot.oxygenLevel;
        if (Number.isFinite(air)) {
            if (lastAir !== null && air < lastAir) droppedAt = now();
            // Air coming back means the head is out and the bot is breathing: its air is no longer going down,
            // however low it still is.
            if (lastAir !== null && air > lastAir) droppedAt = -Infinity;
            lastAir = air;
        }
        // Where the bot was when it last moved a block: an action that stays put has stalled.
        const p = bot.entity.position;
        if (!anchor || Math.hypot(p.x - anchor.x, p.y - anchor.y, p.z - anchor.z) >= 1) { anchor = { x: p.x, y: p.y, z: p.z }; anchorAt = now(); }
        if (!mode.on || mode.active) return;
        if (bot.game?.gameMode === 'creative' || bot.game?.gameMode === 'spectator') return;
        if (now() - failedAt < RETRY_MS) return;
        const idle = agent.isIdle();
        const state = {
            air, falling: now() - droppedAt < FALLING_MS, idle,
            roofed: idle && Number.isFinite(air) && air < 20 && roofOver(fairReader(bot), p),
            stalled: now() - anchorAt >= STALL_MS, digging: Boolean(bot.targetDigBlock),
        };
        if (!needsAir(state)) return;
        // Not awaited: the swim runs as an action, and the round must not hold up the mode loop.
        act(agent).catch(error => console.warn(`[${MODE_NAME}] ${error.stack ?? error}`));
    }

    async function act(agent) {
        const bot = agent.bot;
        mode.active = true;
        const interrupted = agent.actions.currentActionLabel;
        say(agent, 'Running out of air! Swimming up.');
        let result, got = false;
        try {
            result = await agent.actions.runAction(`mode:${MODE_NAME}`, async () => {
                got = await swimForAir(bot, walk, swim);
            }, { timeout: 1 });
        } finally {
            mode.active = false;
        }
        if (!got) failedAt = now();
        say(agent, got ? 'Got some air.' : 'Could not find air.');
        tellModel(agent, interrupted, result, got);
    }

    function tellModel(agent, interrupted, result, got) {
        if (!interrupted || agent.actions.resume_func || agent.self_prompter?.isActive?.() || result?.interrupted) {
            agent.bot.modes.flushBehaviorLog?.();
            return;
        }
        const role = (convoManager.inConversation() ? agent.last_sender : null) ?? 'system';
        const logs = agent.bot.modes.flushBehaviorLog();
        agent.handleMessage(role, `(AUTO MESSAGE)Your previous action '${interrupted}' was interrupted by ${MODE_NAME}: `
            + `${got ? 'I was running out of air under water and swam up for it.' : 'I am running out of air under water and found no way up.'}`
            + `\nYour behavior log: ${logs}\nRespond accordingly.`);
    }

    return { mode, round };
}

/** What the bot believes fills a cell: what it touches, sees and remembers. */
function fairReader(bot) {
    return pos => worldQueries().believedAt(bot, new Vec3(pos.x, pos.y, pos.z));
}

/**
 * Swims to the nearest cell with air the bot knows of, looking round for one first if it knows of none.
 * @returns {Promise<boolean>} whether it got there
 */
async function swimForAir(bot, walk, swim) {
    const blockAt = fairReader(bot);
    const surface = cell => isWater(blockAt(cell));
    let cells = airCells(blockAt, bot.entity.position);
    if (!cells.length) cells = await lookRound(bot, blockAt, found => found.length > 0, { pitch: 0.8 });
    if (!cells.length || bot.interrupt_code) return false;
    if (await breakRoof(bot, blockAt, cells)) cells = airCells(blockAt, bot.entity.position);
    // Knowing only of dry ground, perhaps past walls not yet seen: look round for the surface first, near the level
    // of the eyes, where a way up through a roof is.
    if (!cells.some(surface)) cells = await lookRound(bot, blockAt, found => found.some(surface), { pitch: 0.25 });
    if (!cells.length || bot.interrupt_code) return false;
    // A surface of the water with nothing known in the way: swim straight to the nearest such, to float there. Dry
    // ground, anything in the way of every surface, or a swim that didn't get there: let the walk find the way
    // round, as a cell beyond the pool's edge may lie past a wall not yet seen.
    const straight = cells.find(cell => surface(cell) && swimLineClear(blockAt, bot.entity.position, cell, { unseen: true }));
    if (straight && await swim(bot, straight)) return true;
    if (bot.interrupt_code) return false;
    const goal = new pf.goals.GoalCompositeAny(cells.slice(0, CHOICES).map(cell => new pf.goals.GoalBlock(cell.x, cell.y, cell.z)));
    let arrived = false;
    try {
        arrived = await walk(bot, goal);
    } catch (error) {
        console.warn(`[${MODE_NAME}] the walk to air: ${error.message ?? error}`);
    }
    return Boolean(arrived) && headOut(bot);
}

/**
 * Looks round a quarter turn at a time, `pitch` up, until the cells with air it knows of are `enough`. Looking well
 * up finds air over a lid of ice, as water and ice are see-through; looking a little up finds a hole through a roof,
 * at the level of the eyes of a bot pressed against it. It lets go of jump while it looks: a swimmer jumping against a
 * roof pushes their eyes up into it, and eyes inside a block see nothing past it. Eyes already in the roof it sinks
 * out of it before each look.
 * @returns {Promise<object[]>} the cells with air it knows of then
 */
async function lookRound(bot, blockAt, enough, { pitch }) {
    bot.setControlState('jump', false);
    await eyesOutOfRoof(bot);
    let cells = airCells(blockAt, bot.entity.position);
    const yaw = bot.entity.yaw;
    for (let quarter = 1; quarter <= 4 && !enough(cells) && !bot.interrupt_code; quarter++) {
        await bot.look(yaw + quarter * Math.PI / 2, pitch, false);
        await wait(100);
        await eyesOutOfRoof(bot);
        cells = airCells(blockAt, bot.entity.position);
    }
    return cells;
}

/**
 * When the bot's eyes are inside a block, lets go of jump and sinks until they are out, for at most `DUCK_MS`.
 * Where its own eyes are is read as it is, like `headOut`.
 */
async function eyesOutOfRoof(bot) {
    const eyesIn = () => solid(bot.blockAt(bot.entity.position.offset(0, bot.entity.eyeHeight ?? EYE_HEIGHT, 0)));
    if (!eyesIn()) return;
    bot.setControlState('jump', false);
    bot.setControlState('sneak', true);
    const started = Date.now();
    try {
        while (eyesIn() && Date.now() - started < DUCK_MS && !bot.interrupt_code) await wait(50);
    } finally {
        bot.setControlState('sneak', false);
    }
}

/** Whether the bot's head is in the open air, read as it is: the swim itself, not a choice of where to go. */
function headOut(bot) {
    const head = bot.blockAt(bot.entity.position.offset(0, 1.62, 0));
    return Boolean(head) && !isWater(head) && !solid(head);
}

/**
 * Whether the bot can swim straight to `cell`: every cell its body passes through on the way across, at its own
 * height, isn't solid, and nor is the column up to the cell. A cell the bot hasn't seen counts as open only
 * with `unseen` set: a swimmer heads for the air they see through water they haven't looked at, but only
 * water they have seen is sure.
 * @param {(pos: object) => object|null} blockAt
 */
export function swimLineClear(blockAt, feet, cell, { unseen = false } = {}) {
    const target = { x: cell.x + 0.5, z: cell.z + 0.5 };
    const y0 = Math.floor(feet.y);
    const open = (x, y, z) => { const block = blockAt({ x, y, z }); return block ? !solid(block) : unseen; };
    const d = Math.hypot(target.x - feet.x, target.z - feet.z);
    const steps = Math.max(1, Math.ceil(d / 0.25));
    for (let i = 0; i <= steps; i++) {
        const x = Math.floor(feet.x + (target.x - feet.x) * i / steps), z = Math.floor(feet.z + (target.z - feet.z) * i / steps);
        if (!open(x, y0, z) || !open(x, y0 + 1, z)) return false;
    }
    for (let y = Math.min(y0, cell.y); y <= Math.max(y0 + 1, cell.y + 1); y++) if (!open(cell.x, y, cell.z)) return false;
    return true;
}

/**
 * Swims to the column of `cell` and up it, on the keys: jump held, and the walking keys that push toward the
 * middle of the column whichever way the bot faces, so it needn't turn first, until its body is clear of the
 * column's sides: up a hole one block wide, a body that overhangs its edge rises into the roof beside it. Ends when
 * the head is out of the water, after `maxMs`, or when the action is stopped.
 * @returns {Promise<boolean>} whether the head came out
 */
export async function swimTo(bot, cell, { maxMs = SWIM_MS } = {}) {
    const started = Date.now();
    // The nearest it has come to the column, the highest it has risen, and when it last did either: a swim that
    // stops getting closer and stops rising has met something. A current can hold a swimmer against the side of
    // the column it is rising in.
    let nearest = Infinity, highest = -Infinity, closerAt = started;
    try {
        bot.setControlState('jump', true);
        while (Date.now() - started < maxMs && !bot.interrupt_code) {
            if (headOut(bot)) return true;
            const p = bot.entity.position;
            const dx = cell.x + 0.5 - p.x, dz = cell.z + 0.5 - p.z;
            const off = Math.hypot(dx, dz);
            const fits = Math.abs(dx) <= FITS && Math.abs(dz) <= FITS;
            const closer = off < nearest - 0.1, higher = p.y > highest + 0.1;
            if (closer) nearest = off;
            if (higher) highest = p.y;
            if (closer || higher) closerAt = Date.now();
            else if (!fits && Date.now() - closerAt > STUCK_MS) return false;
            const keys = fits ? {} : keysToward(bot.entity.yaw, dx, dz);
            for (const key of KEYS) bot.setControlState(key, Boolean(keys[key]));
            await wait(50);
        }
        return headOut(bot);
    } finally {
        for (const key of KEYS) bot.setControlState(key, false);
    }
}

/**
 * Breaks the roof over the bot's head (roofToBreak) when that is quick: it lets go of jump, sinks to the bottom,
 * and digs from there. The dig goes through the pathfinder's rule for what may be broken (no flooding, no
 * neighbor's build) and the bot's own dig.
 * @returns {Promise<boolean>} whether it broke it
 */
async function breakRoof(bot, blockAt, cells) {
    const reach = editionOf(bot.registry).survivalReach().blocks;
    const above = roofToBreak(blockAt, bot.entity.position, cells, { reach });
    // Whether the roof is quick to break is judged on the block the bot believes is there.
    if (!above || !(standingDigTime(bot, blockAt(above)) <= ROOF_MS)) return false;
    // Sneaking sinks a swimmer faster.
    bot.setControlState('jump', false);
    bot.setControlState('sneak', true);
    const sinking = Date.now();
    // Whether the roof over where the bot is now is quick to break, timed as a dig begun now would be
    const quickNow = () => {
        const roof = roofToBreak(blockAt, bot.entity.position, cells, { reach });
        return Boolean(roof) && standingDigTime(bot, blockAt(roof), !bot.entity.onGround) <= ROOF_MS;
    };
    try {
        while (!bot.entity.onGround && !bot.interrupt_code) {
            const waited = Date.now() - sinking;
            if (waited >= SINK_MS + LAND_MS || (waited >= SINK_MS && quickNow())) break;
            await wait(50);
        }
    } finally {
        bot.setControlState('sneak', false);
    }
    // Where the bot stands now: the column over it, read again.
    const roof = roofToBreak(blockAt, bot.entity.position, cells, { reach });
    if (!roof || bot.interrupt_code) return false;
    if (!(standingDigTime(bot, blockAt(roof), !bot.entity.onGround) <= ROOF_MS)) return false;
    // The dig itself works on the real block, under the pathfinder's rule for what may be broken.
    const block = bot.blockAt(new Vec3(roof.x, roof.y, roof.z));
    if (!block || !bot.pathfinder?.movements?.safeToBreak(block) || !bot.canDigBlock(block)) return false;
    try {
        await bot.tool?.equipForBlock?.(block);
        await bot.dig(block, true);
        return true;
    } catch (error) {
        console.warn(`[${MODE_NAME}] breaking the roof: ${error.message ?? error}`);
        return false;
    }
}

/** How long the block takes to dig under water, with the best tool the bot has: standing on the bottom, or not. */
function standingDigTime(bot, block, offGround = false) {
    if (!block?.digTime) return Infinity;
    const tool = bot.pathfinder?.bestHarvestTool?.(block) ?? null;
    return block.digTime(tool?.type ?? null, false, true, offGround, [], bot.entity.effects ?? {});
}

function say(agent, message) {
    agent.bot.modes.behavior_log += message + '\n';
    if (agent.shut_up || !settings.narrate_behavior) return;
    agent.openChat(message);
}
