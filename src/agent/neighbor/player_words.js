// SPDX-License-Identifier: CC0-1.0
// Words a player types to the bot themselves, which no model may say for them.
//
// Some things are a player's alone to say: that the bot may break their block (grants.js), hunt in their pen
// (hunt_leave.js). Each is typed in chat as a command of its own, read here from the player's own message
// before any model sees it, and is not a command the model has. So the model can never say it on a player's
// behalf, whatever it is asked.
//
// Whoever runs the bot says them from the MindServer page too. Under a name they gave there they speak as that
// player. Under the page's default name nobody can tell which player they are (`nameless`): what holds for any
// player's word holds for theirs, and what turns on whose something is asks for their name (`WHO_ARE_YOU`).
import { MESSAGE } from '../turn/points.js';
import { originOf } from '../turn/origin.js';

/** What the MindServer page's user is told where a rule has to know which player they are. */
export const WHO_ARE_YOU = 'I can\'t tell who you are: put your name in the game in the username box at the top of the MindServer page, and say it again.';

/**
 * Listens to what players say, for as long as the module is on: in the `answer` band of `MESSAGE`
 * (turn/points.js), a player's own message that `take` takes is answered there and never reaches the model; one
 * that `take` throws on is passed on.
 * Messages from the bot itself, from the system, or from another bot are passed on untouched: none of them
 * speaks as a player.
 * @param {object} ctx - the module's context
 * @param {object} options
 * @param {(player: string, message: string, who: {nameless: boolean}) => boolean} options.take - handles the
 *   message when it is one of these words, and says whether it was. `nameless` is the MindServer page's user
 *   under the page's default name
 * @param {(source: string) => string} [options.origin] - who a message is from (turn/origin.js): `'player'` and
 *   `'admin'` are listened to
 */
export function listenToPlayers(ctx, { take, origin = source => originOf(ctx.agent, source) }) {
    ctx.intercept(MESSAGE, 'answer', (next, source, message, ...rest) => {
        const from = origin(source);
        if (from === 'player' || from === 'admin') {
            // A word that could not be taken goes on to the model, as any other message: what a player said is
            // never lost to a fault here, and the model has no command that would act on it in their place.
            let taken = false;
            try { taken = take(source, message, { nameless: from === 'admin' }); }
            catch (error) { console.warn('[good neighbor] a player\'s word could not be taken:', error?.message ?? error); }
            if (taken) return true;
        }
        return next(source, message, ...rest);
    });
}
