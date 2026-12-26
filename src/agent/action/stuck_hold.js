// SPDX-License-Identifier: CC0-1.0
// Holding the agent's stuck handling, for a module whose walk gets the bot unstuck by itself.
//
// Mindcraft-CE's action manager has one flag for it, `handlesStuck`: while something holds it, the `unstuck` mode
// and a routed trip's own stuck watch stand aside instead of moving the bot off partway. A routed trip holds it for
// itself (library/route_travel.js); the modules' walks (stuck recovery's rungs, routing's climb out of a hollow)
// hold it here, one inside another when they meet.
import { actionContext } from '../action_context.js';

const BY = 'a walk';

/** Whether a walk of the agent's is getting itself unstuck now. A routed trip, which holds the flag all the way, is not. */
export const gettingUnstuck = agent => agent?.actions?.handlesStuck?.by === BY;

/**
 * Says that the action running now handles being stuck itself, for as long as it is held. What held the flag before
 * gets it back after, unless the action has been stopped meanwhile: then nobody holds it. A flag something else has
 * taken since is left with it.
 * @param {object} agent
 * @returns {(bot: object) => () => void} called with the agent's bot, takes the hold and answers what lets it go
 */
export function stuckHolder(agent) {
    return bot => {
        const actions = agent.actions;
        if (!actions || bot !== agent.bot) return () => {};
        const hold = { by: BY }, before = actions.handlesStuck, owner = actionContext(bot);
        actions.handlesStuck = hold;
        return () => {
            if (actions.handlesStuck !== hold) return;
            actions.handlesStuck = owner?.signal?.aborted ? null : before;
        };
    };
}
