// SPDX-License-Identifier: CC0-1.0
// Turns stuck recovery on for an agent. Called once from agent.js.
//
// It is behind its own setting (`stuck_recovery`) and needs nothing else from this fork. It installs the
// walk's last resorts (library/last_resort.js), which every walk in skills.js is made through. With fair play
// on, the routes they open are planned by fair legs like any other, and a place the bot backed out of is one
// its legs go round for a while.
import settings from '../settings.js';
import { javaNameOf } from '../../utils/mcdata.js';
import { setLastResorts } from '../library/last_resort.js';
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

/**
 * @param {object} agent
 * @param {object} [options]
 * @param {object} [options.config] - the settings to go by
 * @returns {{handDig?: object, ladder?: object}|null} what was installed, or null when the setting is off
 */
export function installStuckRecovery(agent, { config = settings } = {}) {
    // Only an outright `true` turns it on, so a config that leaves the key out gets stock behavior.
    const installed = {};
    if (config.stuck_recovery === true) {
        const handDig = createHandDig({ javaNameOf });
        const ladder = createLadder({ handDig, shun: (bot, spot) => fairLegsOf(bot)?.shun?.(spot.x, spot.y, spot.z), holdStuck: stuckHolder(agent) });
        setLastResorts({
            walk: (bot, goal, log, go) => ladder.walk(bot, goal, log, go),
            digPrice: (bot, block) => handDig.price(bot, block),
        });
        Object.assign(installed, { handDig, ladder });
    }
    return Object.keys(installed).length ? installed : null;
}
