// SPDX-License-Identifier: CC0-1.0
// Words a player types to the bot themselves, which no model may say for them.
//
// Some things are a player's alone to say: that the bot may break their block (grants.js), hunt in their pen
// (hunt_leave.js). Each is typed in chat as a command of its own, read here from the player's own message
// before any model sees it, and is not a command the model has. So the model can never say it on a player's
// behalf, whatever it is asked.

/**
 * Listens to what players say. Wraps the agent's `handleMessage` (no inherited file is edited): a player's own
 * message that `take` takes is answered there and never reaches the model. Messages from the bot itself, from
 * the system, or from another bot are passed on untouched: none of them speaks as a player.
 * @param {object} agent
 * @param {object} options
 * @param {(player: string, message: string) => boolean} options.take - handles the message when it is one of
 *   these words, and says whether it was
 * @param {(name: string) => boolean} [options.isBot] - is this the name of another bot?
 * @returns {{stop: () => void}}
 */
export function listenToPlayers(agent, { take, isBot = () => false }) {
    const original = agent.handleMessage;
    if (typeof original !== 'function') return { stop() {} };
    const isPlayer = source => typeof source === 'string' && source && source !== 'system' && source !== agent.name && !isBot(source);
    let on = true;
    const wrapped = agent.handleMessage = function (source, message, ...rest) {
        if (on && isPlayer(source)) {
            let taken = true;
            try { taken = take(source, message); }
            catch (error) { console.warn('[good neighbor] a player\'s word could not be taken:', error?.message ?? error); }
            if (taken) return Promise.resolve(true);
        }
        return original.call(this, source, message, ...rest);
    };
    // Another wrap may have gone on over this one since: then this one stays where it is and passes everything on.
    return { stop() { on = false; if (agent.handleMessage === wrapped) agent.handleMessage = original; } };
}
