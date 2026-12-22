// SPDX-License-Identifier: CC0-1.0
// The lava reflex, `lava_safety`: climb straight out of lava.
//
// Lava hurts a player four points of health every half second, and sets them alight for long after. A player who
// falls in doesn't plan a route: they look at the nearest edge they can stand on, hold forward and jump, and are
// out in a second or two. The pathfinder can't do that: it never plans a step through lava, so a walk away from
// a bot standing in lava finds no route, and the bot burns where it stands.
//
// So this mode sits just before `self_preservation` in the list of modes (install.js) and does what the player
// does, on the keys:
//   1. It picks the way out (`lavaExit`): the nearest cell beside the pool, up to three cells off, that a body can
//      stand in, with ground under it and no lava or fire in it, reached through lava or open space. A cell at the
//      bot's own level comes first, then one a block up (the pool's rim), then two (out of a pool two deep).
//   2. It holds jump, and presses toward that cell on whichever walking keys point that way while its head turns
//      to it, until its feet and head are out of the lava and it stands on the ground; then it walks on to the
//      middle of that cell, clear of the rim. At most three seconds.
// If that doesn't get it out, it lets `self_preservation` take its own steps for a moment (water near, a walk
// away) before trying again.
//
// A water bucket comes first, as it does for a player: with one in the bag this mode does nothing, and
// `self_preservation` puts the lava out with it.
//
// Choosing the way out is a decision, so it reads blocks through world.js's provider: what the bot touches, sees
// and remembers under fair play. A cell it doesn't know may be its way out, at a price: a player in lava tries the
// edge they think is there. The climb itself, a step of walking, reads the cells the body is in.
import Vec3 from 'vec3';
import convoManager from '../conversation.js';
import settings from '../settings.js';
import { worldQueries } from '../library/world_queries.js';
import { holdActions } from '../action_hold.js';

export const MODE_NAME = 'lava_safety';

const BURNS = /lava|fire|magma|campfire/;   // flowing_lava, soul_fire and the rest too
const MAX_REACH = 3;                        // cells out from the bot to look for an edge
const MAX_CLIMB = 2;                        // blocks up to an edge: out of a pool two deep
const CLIMB_MS = 3000;                      // how long one climb holds the keys
const YIELD_MS = 1500;                      // after a climb that failed, self_preservation's turn
const HOLD_AFTER_MS = 1000;
const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

const solid = block => Boolean(block) && block.boundingBox !== 'empty';
const burns = block => Boolean(block) && BURNS.test(block.name);
// A cell a body passes through: open, burning or not. Lava is open.
const passable = block => !block || block.boundingBox === 'empty';

/** Whether the bot's body is in lava: its feet or its head. */
export function inLava(blockAt, feet) {
    const x = Math.floor(feet.x), y = Math.floor(feet.y), z = Math.floor(feet.z);
    return [y, Math.floor(feet.y + 1.6)].some(cy => /lava/.test(blockAt({ x, y: cy, z })?.name ?? ''));
}

/**
 * Whether a body can stand at feet cell `cell`: ground under it, feet and head open, and nothing that burns in
 * either or under it. Returns how many of those cells the bot doesn't know (0 for a cell it is sure of), or
 * null when it can't stand there.
 */
function standing(blockAt, cell) {
    const ground = blockAt({ ...cell, y: cell.y - 1 });
    const feet = blockAt(cell), head = blockAt({ ...cell, y: cell.y + 1 });
    if (ground && (!solid(ground) || burns(ground))) return null;
    if (feet && (solid(feet) || burns(feet))) return null;
    if (head && (solid(head) || burns(head))) return null;
    return [ground, feet, head].filter(block => !block).length;
}

/**
 * The way out of lava: the cell to climb to, or null when the bot knows of none within reach.
 * Looks along the eight ways from the bot's cell, up to three cells out, through cells a body passes (lava, air,
 * water). In each column it takes the lowest cell a body can stand in, from the bot's own level up to two above.
 * The nearest wins, a climb costing a little, and a cell the bot doesn't know costing more.
 * @param {(pos: {x:number,y:number,z:number}) => object|null} blockAt - reads blocks the fair way
 * @param {{x:number, y:number, z:number}} feet - the bot's position
 * @returns {{x:number, y:number, z:number, cost:number}|null} the feet cell to stand in
 */
export function lavaExit(blockAt, feet) {
    const here = { x: Math.floor(feet.x), y: Math.floor(feet.y), z: Math.floor(feet.z) };
    let best = null;
    for (const [dx, dz] of DIRECTIONS) {
        const diagonal = dx !== 0 && dz !== 0;
        for (let k = 1; k <= MAX_REACH; k++) {
            const x = here.x + dx * k, z = here.z + dz * k;
            // Corner to corner, the body passes between the two cells beside: both must be open at the feet.
            if (diagonal && (!passable(blockAt({ x: x - dx, y: here.y, z })) || !passable(blockAt({ x, y: here.y, z: z - dz })))) break;
            let found = null;
            for (let up = 0; up <= MAX_CLIMB && !found; up++) {
                const unknown = standing(blockAt, { x, y: here.y + up, z });
                if (unknown === null) continue;
                // Climbing up the rim needs open space over the cell it is climbed from, a block for each block up.
                const from = { x: x - dx, y: here.y, z: z - dz };
                const room = up === 0 || Array.from({ length: up }, (_, i) => blockAt({ ...from, y: here.y + 2 + i })).every(passable);
                if (room) found = { x, y: here.y + up, z, cost: k * (diagonal ? 1.4 : 1) + up * 0.5 + unknown * 1.5 };
            }
            if (found) {
                if (!best || found.cost < best.cost) best = found;
                break;
            }
            // Only on through cells a body can pass at its feet and head.
            if (!passable(blockAt({ x, y: here.y, z })) || !passable(blockAt({ x, y: here.y + 1, z }))) break;
        }
    }
    return best;
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const yawTo = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));

/**
 * The walking keys that push the body most nearly toward a direction, whichever way the bot faces: forward, back
 * and the sides, turned into a direction under the bot's yaw as the game's physics turns them (prismarine-physics,
 * `inputToWorld`). A player in lava doesn't wait to face the edge: they press toward it while they turn.
 * @param {number} yaw - the way the bot faces
 * @param {number} dx - the direction to go, east
 * @param {number} dz - the direction to go, south
 * @returns {{forward: boolean, back: boolean, left: boolean, right: boolean}}
 */
export function keysToward(yaw, dx, dz) {
    const length = Math.hypot(dx, dz);
    const keys = { forward: false, back: false, left: false, right: false };
    if (length < 1e-6) return keys;
    const a = Math.PI - yaw, sin = Math.sin(a), cos = Math.cos(a);
    let best = -Infinity, choice = null;
    for (const forward of [-1, 0, 1]) for (const strafe of [-1, 0, 1]) {
        if (!forward && !strafe) continue;
        const x = -(strafe * cos + forward * sin), z = forward * cos - strafe * sin;
        const score = (x * dx + z * dz) / (Math.hypot(x, z) * length);
        if (score > best + 1e-9) { best = score; choice = { forward, strafe }; }
    }
    return { forward: choice.forward > 0, back: choice.forward < 0, right: choice.strafe > 0, left: choice.strafe < 0 };
}

const KEYS = ['forward', 'back', 'left', 'right'];

/**
 * Climbs out of lava to a cell, on the keys. Ends when the body is out of the lava and standing in that cell,
 * after `maxMs`, or when the action is stopped.
 * @returns {Promise<boolean>} whether the bot got out
 */
export async function climbOutOfLava(bot, exit, { maxMs = CLIMB_MS } = {}) {
    const started = Date.now();
    const target = { x: exit.x + 0.5, y: exit.y, z: exit.z + 0.5 };
    // The body's own cells, read as they are: this is the step itself, not a choice of where to go.
    const out = () => !inLava(pos => bot.blockAt(new Vec3(pos.x, pos.y, pos.z)), bot.entity.position) && bot.entity.onGround;
    const centred = () => Math.hypot(bot.entity.position.x - target.x, bot.entity.position.z - target.z) < 0.3;
    const press = () => {
        const p = bot.entity.position;
        const keys = keysToward(bot.entity.yaw, target.x - p.x, target.z - p.z);
        for (const key of KEYS) bot.setControlState(key, keys[key]);
    };
    try {
        // Jump at once (in lava it lifts the body), and press toward the edge while the head comes round to it.
        bot.setControlState('jump', true);
        press();
        let turning = bot.look(yawTo(bot.entity.position, target), 0, true).catch(() => {}).finally(() => { turning = null; });
        while (!bot.interrupt_code && Date.now() - started < maxMs) {
            const isOut = out();
            if (isOut) bot.setControlState('jump', false);
            if (isOut && centred()) return true;
            press();
            // Keep facing the cell: a push off the rim can turn the body.
            const yaw = yawTo(bot.entity.position, target);
            if (!turning && Math.abs(((yaw - bot.entity.yaw) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI) > 0.3) {
                turning = bot.look(yaw, 0, true).catch(() => {}).finally(() => { turning = null; });
            }
            await wait(50);
        }
        return out();
    } finally {
        for (const key of KEYS) bot.setControlState(key, false);
        bot.setControlState('jump', false);
    }
}

/**
 * The mode. Each round it checks whether the bot is in lava, and if it is, with no water bucket, climbs out.
 * @param {object} [options]
 * @param {() => number} [options.now]
 * @param {(bot: object, exit: object) => Promise<boolean>} [options.climb] - the climb, for tests
 */
export function createLavaEscape({ now = Date.now, climb = climbOutOfLava } = {}) {
    let failedAt = -Infinity;
    const mode = {
        name: MODE_NAME,
        description: 'Climb straight out of lava when there is no water bucket to put it out. Interrupts all actions; no action pauses it.',
        interrupts: ['all'],
        on: true,
        active: false,
        update: agent => round(agent),
    };

    function round(agent) {
        const bot = agent.bot;
        if (!mode.on || mode.active || !bot?.entity) return;
        if (bot.game?.gameMode === 'creative' || bot.game?.gameMode === 'spectator') return;
        const blockAt = pos => worldQueries().believedAt(bot, new Vec3(pos.x, pos.y, pos.z));
        if (!inLava(blockAt, bot.entity.position)) return;
        // A water bucket puts it out where the bot stands: self_preservation's way, and the better one.
        if (bot.inventory?.items?.().some(item => item.name === 'water_bucket')) return;
        // A climb that just failed: self_preservation's own steps for a moment.
        if (now() - failedAt < YIELD_MS) return;
        const exit = lavaExit(blockAt, bot.entity.position);
        if (!exit) { failedAt = now(); return; }
        // Not awaited: the climb runs as an action, and the round must not hold up the mode loop.
        act(agent, exit).catch(error => console.warn(`[${MODE_NAME}] ${error.stack ?? error}`));
    }

    async function act(agent, exit) {
        const bot = agent.bot;
        mode.active = true;
        // Nothing after this mode in the list starts anything until the bot is out.
        const hold = holdActions(agent, { lets: label => label === `mode:${MODE_NAME}`, reason: 'the bot is climbing out of lava' });
        const interrupted = agent.actions.currentActionLabel;
        say(agent, 'I\'m in lava! Climbing out.');
        let result, got = false;
        try {
            result = await agent.actions.runAction(`mode:${MODE_NAME}`, async () => {
                got = await climb(bot, exit);
            }, { timeout: 1 });
        } finally {
            mode.active = false;
            hold.release(HOLD_AFTER_MS);
        }
        if (!got) failedAt = now();
        say(agent, got ? 'Out of the lava.' : 'Could not climb out of the lava.');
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
            + `${got ? 'I fell in lava and climbed out.' : 'I fell in lava and could not climb out.'}\nYour behavior log: ${logs}\nRespond accordingly.`);
    }

    return { mode, round };
}

function say(agent, message) {
    agent.bot.modes.behavior_log += message + '\n';
    if (agent.shut_up || !settings.narrate_behavior) return;
    agent.openChat(message);
}
