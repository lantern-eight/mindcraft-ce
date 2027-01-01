// SPDX-License-Identifier: CC0-1.0
// How the bot is, as it would say when asked: where it stands, what it is at and since when, and what it lacks. Each bot tells it
// of itself to the other bots of its team. Nobody reads it off the server's list of what there is in the world.
import { getPosition } from '../library/world.js';
import { everythingHad, foodCarried } from '../library/had.js';
import { HAS_BED, SHUT_IN } from '../nights/points.js';
import { missingTools } from '../situation/missing_tools.js';

const LONGEST = 120;

/**
 * @typedef {object} State
 * @property {{x: number, y: number, z: number}} at - in whole blocks
 * @property {string} dimension
 * @property {{kind: string, what: string|null, since: number}} doing - `kind`: `job` (`what`: its objective), `follow` (whom), `goals`
 *   (none under way, with goals open), `lost` (whom it follows and can't see, with nothing else under way), `free`, `stopped` by a
 *   player, or `dead`; `since`: the clock's time
 * @property {'bed'|'shelter'|null} rests - whether it lies in a bed, or is shut in for the night
 * @property {number} health
 * @property {string[]} lacks - of `bed`, `pickaxe`, `weapon` and `food`
 * @property {object[]} [orders] - a helper's, those open or else the last: `{text, at, state, since, waits, why}` (orders.js)
 */

/**
 * @param {object} ctx - the module's context
 * @param {{follows?: () => string|null, lost?: () => {whom: string, since: number}|null}} [also] - `follows`: whom it follows, of a
 *   helper that follows its lead, `lost`: whom it followed and has lost sight of
 * @returns {() => State|null} how the bot is now; null while it is not in the world
 */
export function stateOf(ctx, { follows = () => null, lost = () => null } = {}) {
    const { agent, bot } = ctx;
    const system = agent.agentSystem;
    let last = { key: null, since: 0 };

    function doing() {
        const { currentDirective: job } = system;
        if (!(bot.health > 0)) return { kind: 'dead', what: null };
        if (system.held || agent.shut_up) return { kind: 'stopped', what: null };
        if (!job && agent.actions?.resume_name === 'action:followPlayer' && agent.actions.resume_func)
            return { kind: 'follow', what: follows() ?? system.lastDirective?.steps?.findLast(({ action }) => action === 'followPlayer')?.args.player_name ?? null };
        if (job) return { kind: 'job', what: job.objective.slice(0, LONGEST) };
        if (system.commanded()) return { kind: 'job', what: agent.actions?.currentActionLabel?.replace(/^action:/, '') || null };
        if (lost()) return { kind: 'lost', what: lost().whom };
        return { kind: system.brain.goals.active().length ? 'goals' : 'free', what: null };
    }
    function lacks() {
        return [...(ctx.ask(HAS_BED)?.() === false ? ['bed'] : []), ...missingTools(everythingHad(bot) ?? {}).missing, ...(foodCarried(bot) ? [] : ['food'])];
    }
    return () => {
        if (!bot.entity?.position) return null;
        const now = doing(), key = JSON.stringify(now), { x, y, z } = getPosition(bot).floored();
        if (key !== last.key) last = { key, since: Date.now() };
        return { at: { x, y, z }, dimension: String(bot.game?.dimension ?? ''), doing: { ...now, since: now.kind === 'lost' ? lost().since : last.since }, rests: bot.isSleeping ? 'bed' : ctx.ask(SHUT_IN)?.() ? 'shelter' : null,
            health: Math.ceil(bot.health), lacks: lacks() };
    };
}
