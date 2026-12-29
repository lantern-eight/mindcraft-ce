// SPDX-License-Identifier: CC0-1.0
// Too hungry to sprint: at 6 food or less a player walks, on both editions, until they have eaten.
//
// The game's own client keeps to that, not the server, so nothing stops a bot that presses the key. Everything that
// makes the bot sprint presses it through `bot.setControlState` (the walk, the reflexes, the fight, code the model
// writes), so the rule stands there, in the `hold` band of `CONTROL` (body/points.js): while the bot is too hungry
// the key stays up, a sprint under way ends on the tick the food falls that far, and one still asked for once the
// bot has eaten begins by itself, as it does for a player who kept the key down. A player who can fly, in creative
// or spectator mode, sprints however hungry.
//
// And a route counts on no sprint meanwhile (`ROUTE_SPRINT`, library/route_search.js): a jump over three or four
// blocks is out of a walker's reach. A route planned before the bot got hungry, with such a jump still ahead, is
// planned again, from the ground and never out of a jump the bot is in.
import { CONTROL } from '../body/points.js';
import { followPlannedRoute } from '../body/planned_route.js';
import { ROUTE_SPRINT } from '../library/route_search.js';

/** The most food at which a player can't sprint. */
export const TOO_HUNGRY = 6;
const FLIES = new Set(['creative', 'spectator']);

/** Whether the bot has the food to sprint, as the game has it for a player. Before the server has said, it has. */
export const fedToSprint = bot => !(bot.food <= TOO_HUNGRY) || FLIES.has(bot.game?.gameMode);

/**
 * Keeps the bot from sprinting while it is too hungry to.
 * @param {object} ctx - the module's context
 */
export function walkWhenHungry(ctx) {
    const bot = ctx.bot;
    let wanted = false;                 // the sprint key, as whoever moves the bot has it
    let own = false;                    // the press is this file's, not one asked for
    let fed = true, planAgain = false;
    ctx.intercept(CONTROL, 'hold', (next, control, state) => {
        if (control !== 'sprint') return next(control, state);
        if (!own) wanted = state;
        return next(control, state && fedToSprint(bot));
    });
    ctx.provide(ROUTE_SPRINT, () => fedToSprint(bot));

    if (typeof bot.on !== 'function') return; // a stand-in with no clock, in a test of something else
    const plan = followPlannedRoute(ctx);
    ctx.listen(bot, 'physicsTick', () => {
        const now = fedToSprint(bot);
        if (now !== fed) {
            fed = now;
            planAgain = !fed;
            // Pressed again as it is asked for: the rule above lets it go on, or lets the key up.
            if (wanted) {
                own = true;
                try { bot.setControlState('sprint', true); } finally { own = false; }
            }
        }
        if (!planAgain || !bot.entity?.onGround) return;
        planAgain = false;
        if (plan.path?.some(step => step.parkour)) bot.pathfinder.setMovements(bot.pathfinder.movements);
    });
}
