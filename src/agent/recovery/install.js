// SPDX-License-Identifier: CC0-1.0
// Stuck recovery as a module of the agent: when it is on, and what it sets up.
//
// It is behind its own setting (`stuck_recovery`) and needs nothing else from this fork. It answers the
// walk's last resorts (the LAST_RESORTS slot, library/points.js), which every walk in skills.js is made through.
// With fair play on, the routes they open are planned by fair legs like any other, and a place the bot backed out of is one
// its legs go round for a while.
import { defineModule, runAlone } from '../framework/index.js';
import { javaNameOf } from '../../utils/mcdata.js';
import { LAST_RESORTS } from '../library/points.js';
import { fairLegsOf } from '../legs/fair_legs.js';
import { createHandDig } from './hand_dig.js';
import { createLadder } from './ladder.js';
import { actionContext } from '../action_context.js';

/**
 * While a rung is carried out, the agent's action manager is told that the running action handles being stuck
 * itself (`handlesStuck`): the `unstuck` mode, and a routed trip's own stuck watch, stand aside instead of moving
 * the bot off partway through. What held the flag before gets it back after, unless the action has been stopped
 * meanwhile: then nobody holds it.
 * @param {object} agent
 * @returns {(bot: object) => () => void}
 */
export function stuckHolder(agent) {
    return bot => {
        const actions = agent.actions;
        if (!actions || bot !== agent.bot) return () => {};
        const token = { by: 'stuck recovery' }, before = actions.handlesStuck, owner = actionContext(bot);
        actions.handlesStuck = token;
        return () => {
            if (actions.handlesStuck !== token) return;
            actions.handlesStuck = owner?.signal?.aborted ? null : before;
        };
    };
}

/** Stuck recovery, as a module of the agent (docs/framework.md). */
export const stuckRecovery = defineModule({
    name: 'stuck_recovery',
    about: 'What a walk tries when it is stuck or shut in',
    enabled: config => config.stuck_recovery === true,
    setup,
});

/**
 * Sets stuck recovery up on an agent by hand: a test, a live scene, a host of its own.
 * @param {object} agent
 * @param {object} [options] - the module's options (see `setup`), and `config`, the settings to go by
 * @returns {object|null} what `setup` returns, or null when the settings leave it off
 */
export const installStuckRecovery = (agent, options) => runAlone(stuckRecovery, agent, options);

/**
 * @param {object} ctx - the module's context
 * @returns {{handDig: object, ladder: object}} what was set up
 */
function setup(ctx) {
    const handDig = createHandDig({ javaNameOf });
    const ladder = createLadder({ handDig, shun: (bot, spot) => fairLegsOf(bot)?.shun?.(spot.x, spot.y, spot.z), holdStuck: stuckHolder(ctx.agent) });
    ctx.provide(LAST_RESORTS, {
        walk: (bot, goal, log, go) => ladder.walk(bot, goal, log, go),
        digPrice: (bot, block) => handDig.price(bot, block),
    });
    return { handDig, ladder };
}
