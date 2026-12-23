// SPDX-License-Identifier: CC0-1.0
// Words a player types to the bot themselves, which no model may say for them.
//
// Some things are a player's alone to say: that the bot may break their block (grants.js), hunt in their pen
// (hunt_leave.js). Each is typed in chat as a command of its own, read here from the player's own message
// before any model sees it, and is not a command the model has. So the model can never say it on a player's
// behalf, whatever it is asked.
import { MESSAGE } from '../turn/points.js';
import { originOf } from '../turn/origin.js';

/**
 * Listens to what players say, for as long as the module is on: in the `answer` band of `MESSAGE`
 * (turn/points.js), a player's own message that `take` takes is answered there and never reaches the model; one
 * that `take` throws on is passed on.
 * Messages from the bot itself, from the system, or from another bot are passed on untouched: none of them
 * speaks as a player.
 * @param {object} ctx - the module's context
 * @param {object} options
 * @param {(player: string, message: string) => boolean} options.take - handles the message when it is one of
 *   these words, and says whether it was
 * @param {(source: string) => string} [options.origin] - who a message is from (turn/origin.js): only
 *   `'player'` is listened to
 */
export function listenToPlayers(ctx, { take, origin = source => originOf(ctx.agent, source) }) {
    ctx.intercept(MESSAGE, 'answer', (next, source, message, ...rest) => {
        if (origin(source) === 'player') {
            // A word that could not be taken goes on to the model, as any other message: what a player said is
            // never lost to a fault here, and the model has no command that would act on it in their place.
            let taken = false;
            try { taken = take(source, message); }
            catch (error) { console.warn('[good neighbor] a player\'s word could not be taken:', error?.message ?? error); }
            if (taken) return true;
        }
        return next(source, message, ...rest);
    });
}
