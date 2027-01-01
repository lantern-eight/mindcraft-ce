// SPDX-License-Identifier: CC0-1.0
// A helper's follow of its lead. Told to follow, a player who falls behind doesn't stand about for the rest of the day: they go on
// as soon as they see whom they followed, or have heard where that is. So an endless follow that ends because the lead is out of
// sight is kept in mind, and begun again when the lead is near. Its Brain is told of it, as of any work that fails, and goes first.
// A stop ends it, and so does whatever the helper is set to at someone's word.
import { TURN } from '../turn/points.js';
import { isOwnPrompting, originOf } from '../turn/origin.js';
import { ACTION } from '../action/points.js';
import { SHUT_IN } from '../nights/points.js';
import { getPlayerEntity } from '../library/world.js';
import { forHowLong, isFresh } from './lines.js';

const FIRST_MS = 30_000, LONGEST_MS = 10 * 60_000; // before it goes after its lead, doubled with each try that came to nothing
const SEEN_MS = 10_000;     // and with the lead in view
const WALKS = 128;          // blocks it goes to a lead it can't see
const HELD_MS = 60_000;     // a follow that lasted this long was one: the tries after it count from the start
const CLOSE = 3;

/**
 * @param {object} ctx - the module's context
 * @param {{lead: string, whereIsLead: () => {state: object|null, at: number}|null}} options - `whereIsLead`: what its lead told of
 *   itself last (state.js), and when
 * @returns {{whom: () => string|null, lost: () => {whom: string, since: number}|null, line: () => string|null, look: () => void}}
 *   `whom`: whom it follows, `lost`: whom it has lost sight of, and when, `line`: that for its Brain, `look`: to be called every
 *   few seconds: goes on with the follow when it is time
 */
export function keepFollowing(ctx, { lead, whereIsLead }) {
    const { agent, bot } = ctx;
    const system = agent.agentSystem;
    let follow = null;  // the follow under way: { args, since }
    let lost = null;    // the one to go on with: { args, since, triedAt }
    let tries = 0;
    let asked = 0;      // turns at what someone said to it

    const isFollow = ({ player_name: whom, seconds = -1 }) => String(whom).toLowerCase() === lead.toLowerCase() && seconds === -1;
    function lose(args) {
        const now = Date.now();
        if (follow && now - follow.since >= HELD_MS) tries = 0;
        lost = { args, since: lost?.since ?? now, triedAt: now };
        follow = null;
    }
    ctx.listen(system.events, 'tool_end', ({ call, result }) => {
        if (call.name !== 'followPlayer') return;
        if (!isFollow(call.arguments)) follow = lost = null;
        else if (result.status === 'failed') lose(call.arguments);
        else { follow = { args: call.arguments, since: Date.now() }; lost = null; }
    });
    ctx.observe(ACTION, ({ args: [label], result }) => { if (label === 'action:followPlayer' && result?.status === 'failed' && follow) lose(follow.args); });

    ctx.intercept(TURN, 'turn', async (next, source, ...rest) => {
        if (isOwnPrompting(originOf(agent, source))) return await next(source, ...rest);
        asked++;
        try { return await next(source, ...rest); } finally { asked--; }
    });
    ctx.listen(system.events, 'directive', ({ current }) => {
        if (current && asked && !current.steps?.some(({ action, args }) => action === 'followPlayer' && isFollow(args))) lost = null;
    });
    ctx.listen(system.events, 'brain_tool', ({ call }) => { if (call.name === 'stopTask') lost = null; });

    /** Where its lead is, when it has told so and that is not too far to walk; null else. */
    function near() {
        const told = whereIsLead();
        if (!isFresh(told) || told.state.dimension !== String(bot.game?.dimension ?? '')) return null;
        const { x, y, z } = told.state.at;
        return Math.hypot(x - bot.entity.position.x, z - bot.entity.position.z) <= WALKS ? { x, y, z } : null;
    }
    return {
        whom: () => (follow ? lead : null),
        lost: () => (lost ? { whom: lead, since: lost.since } : null),
        line: () => (lost ? `You lost sight of ${lead} ${forHowLong(Date.now() - lost.since)} ago while you followed. You follow again once ${lead} is near; stopTask ends that.` : null),
        look() {
            if (system.held) lost = null;
            if (!lost || !bot.entity?.position || bot.isSleeping || ctx.ask(SHUT_IN)?.() || !agent.isIdle() || !system.isFree()) return;
            const waited = Date.now() - lost.triedAt, seen = Boolean(getPlayerEntity(bot, lead));
            if (waited < (seen ? SEEN_MS : Math.min(FIRST_MS * 2 ** tries, LONGEST_MS))) return;
            const to = seen ? null : near();
            if (!seen && !to) return;
            tries++;
            lost.triedAt = Date.now();
            const walk = to ? [{ action: 'goToCoordinates', args: { ...to, closeness: CLOSE } }] : [];
            system.startSteps([...walk, { action: 'followPlayer', args: lost.args }], lead).catch(error => console.warn(`Following ${lead} again:`, error.message));
        },
    };
}
