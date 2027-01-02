// SPDX-License-Identifier: CC0-1.0
// Out of the water, `out_of_water`: a bot that floats with nothing to do swims ashore.
//
// An action can end in the middle of a lake: a walk that was stopped, a retreat, a hole the water ran into. A player
// gets out then, so the bot does too, after a few seconds of nothing, when it knows of a shore (skills.goAshore). Where
// the action itself went into the water, to a spot in a lake, after a fish or to a player who swims, the bot is where it
// was sent, and stays for a few minutes. An action that runs is never ended for it. With a hostile mob about, the bot
// stays where it is: the reflexes ahead of this one (install.js) deal with the mob first.
import Vec3 from 'vec3';
import { goAshore, isInWater, isWaterBlock } from '../library/skills.js';
import { worldQueries } from '../library/world_queries.js';
import { getNearestEntityWhere } from '../library/world.js';
import { isHostile } from '../../utils/mcdata.js';
import { say } from '../modes.js';

export const MODE_NAME = 'out_of_water';

const IDLE_MS = 5000;    // afloat with nothing to do this long, it sets out
const SENT_MS = 120000;  // and this long, where its last action took it into the water
const RETRY_MS = 60000;  // after a try that left it in the water, the wait before the next
const SAME_WATER = 16;   // blocks: this far from where the try left it, it doesn't wait
const MOB_NEAR = 16;     // blocks: a hostile mob this near keeps it where it is

/** Whether a walk's goal lies in the water, as far as the bot knows: a spot in it, a block of it, or someone who swims. */
export function isGoalInWater(bot, goal) {
    if (!goal) return false;
    if (goal.goals) return [...goal.goals].some(one => isGoalInWater(bot, one));
    const at = goal.entity?.position ?? goal.pos ?? goal;
    if (!Number.isFinite(at.x) || !Number.isFinite(at.z)) return false;
    const spot = new Vec3(at.x, at.y ?? bot.entity.position.y, at.z).floored();
    return isWaterBlock(worldQueries(bot).believedAt(bot, spot));
}

/**
 * The mode. Each round the bot is idle it looks whether the bot floats, and for how long it has with nothing to do.
 * @param {object} [options]
 * @param {() => number} [options.now]
 * @param {(bot: object) => Promise<boolean>} [options.ashore] - the swim, for tests
 * @returns {{mode: object, actionOver: () => void, goalSet: (agent: object, goal: object|null) => void, clear: () => void}}
 */
export function createShore({ now = Date.now, ashore = goAshore } = {}) {
    let since = null;      // when it was first seen to float with nothing to do
    let failed = null;     // when and where the last try left it in the water
    let sentTo = null;     // the last goal an action of the bot's own walked to
    const mode = {
        name: MODE_NAME,
        description: 'Swim to the nearest shore in view when afloat with nothing to do. Not where you were sent into the water, for the first two minutes.',
        interrupts: [],
        on: true,
        active: false,
        update: agent => round(agent),
    };

    const isFloating = bot => !bot.entity.onGround && !bot.vehicle && isInWater(bot);

    const hasJustTried = bot => failed !== null && now() - failed.at < RETRY_MS && bot.entity.position.distanceTo(failed.spot) < SAME_WATER;

    function round(agent) {
        const bot = agent.bot;
        if (!bot?.entity || !isFloating(bot) || ['creative', 'spectator'].includes(bot.game?.gameMode)) { since = null; return; }
        since ??= now();
        if (hasJustTried(bot) || now() - since < (isGoalInWater(bot, sentTo) ? SENT_MS : IDLE_MS)) return;
        if (getNearestEntityWhere(bot, isHostile, MOB_NEAR)) return;
        // Not awaited: the swim runs as an action, and the round must not hold up the mode loop.
        act(agent).catch(error => console.warn(`[${MODE_NAME}] ${error.stack ?? error}`));
    }

    async function act(agent) {
        mode.active = true;
        let out = false;
        say(agent, 'Nothing to do here, getting out of the water.');
        try {
            await agent.actions.runAction(`mode:${MODE_NAME}`, async () => { out = await ashore(agent.bot); }, { timeout: 1 });
        } finally {
            mode.active = false;
        }
        failed = out ? null : { at: now(), spot: agent.bot.entity.position.clone() };
        say(agent, out ? 'Out of the water.' : 'Still afloat, with no shore in view that I can get to.');
    }

    return {
        mode,
        /** An action has ended: what the bot does next may be a moment away, so it floats with nothing to do from now. */
        actionOver: () => { since = null; },
        /** A walk has set out. One of a reflex's says nothing of where the bot was sent. */
        goalSet: (agent, goal) => { if (goal && /^action:/.test(agent.actions?.currentActionLabel ?? '')) sentTo = goal; },
        clear: () => { since = null; sentTo = null; failed = null; },
    };
}
