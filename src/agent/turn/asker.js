// SPDX-License-Identifier: CC0-1.0
// Who is behind what the bot is doing right now: a player who asked, or the bot's own idea?
//
// Several modules need to know. Chest sorting, for two things: a chest that is neither the bot's own nor marked
// "always" is sorted only when a player asks, so the bot acting on its own idea must leave it alone. And a chest
// the bot places while doing what a player asked is most likely that player's, where one it places on its own
// idea is its own. Farming tends another's field only when asked, and world memory keeps what the bot builds
// for whoever asked.
//
// The agent never says outright who a command is for, so this pieces it together from two places:
//   - Every message the agent answers, and every command a player runs on it, is the agent's turn (`TURN`,
//     points.js): the model answering a message in history, or the command running. A turn lasts until
//     whatever it led to is done. One interceptor in its `turn` band keeps the list of who is being answered,
//     for every module that asks. A player's chat waiting on the listen cooldown counts once its answer starts.
//   - With native tools on, a task can outlive the message that started it. The task keeps who it is for
//     (`agent.taskAgent.source`) for as long as it runs.
// A message from the system or the bot's own name is the bot prompting itself (origin.js). Another bot counts
// as a player here: what it asks for, it asked for. The MindServer page's user under its default name (ADMIN) is
// no player in the game, so no one: what they ask for is neither a player's nor the bot's own idea.
//
// The answer errs one way on purpose. When a player is anywhere in the picture, the request counts as asked
// for: the bot must never refuse a player because of a guess. And when nothing can be told, the answer is
// "unknown", which the modules treat as allowed.
import { kernelFor } from '../framework/index.js';
import { ASKER, TURN } from './points.js';
import { originOf, isOwnPrompting } from './origin.js';

/**
 * @typedef {object} Asker
 * @property {() => {asked: boolean|null, by: string|null}} behind - who is behind what the bot is doing now:
 *   `asked` is true with the player's name in `by`, false when the bot is prompting itself, or null when that
 *   cannot be told
 * @property {() => {asked: boolean|null, by: string|null}} soleAsker - the same, only when it is plain: one
 *   player, or the bot alone. With anyone else in the picture too (another player chatting, the bot prompting
 *   itself), it is unknown
 */

/**
 * Who the agent is answering. It is kept from the first time anyone asks, once for the agent, until the agent's
 * modules are taken down. So a module that will ask calls this at its setup, and then again each time it wants
 * to know: the answer is not one to hold on to.
 * @param {object} agent
 * @returns {Asker}
 */
export function askerOf(agent) {
    const kernel = kernelFor(agent);
    return kernel.ask(ASKER) ?? keep(agent, kernel);
}

/** Starts keeping the list of who is being answered, and answers `ASKER` with it. */
function keep(agent, kernel) {
    const answering = [];       // the messages being handled now, oldest first
    const origin = source => originOf(agent, source);
    const isSelf = source => isOwnPrompting(origin(source));
    const isName = source => !['unknown', 'admin'].includes(origin(source));

    kernel.intercept(TURN, 'turn', (next, source, ...rest) => {
        const entry = { source };
        answering.push(entry);
        const done = () => { const i = answering.indexOf(entry); if (i >= 0) answering.splice(i, 1); };
        return next(source, ...rest).finally(done);
    }, 'turn');

    /** @type {Asker} */
    const asker = {
        behind() {
            // A player being answered right now, the latest one first.
            const player = answering.findLast(entry => isName(entry.source) && !isSelf(entry.source));
            if (player) return { asked: true, by: player.source };
            // A task still running from an earlier message.
            const task = agent.taskAgent;
            if (task?.is_running && isName(task.source)) return isSelf(task.source) ? { asked: false, by: null } : { asked: true, by: task.source };
            // Only the bot's own prompting.
            if (answering.some(entry => isSelf(entry.source))) return { asked: false, by: null };
            return { asked: null, by: null };
        },
        soleAsker() {
            // Everyone in the picture: each message being handled, and a task still running.
            const sources = new Set(answering.map(entry => entry.source).filter(isName));
            const task = agent.taskAgent;
            if (task?.is_running && isName(task.source)) sources.add(task.source);
            const players = [...sources].filter(source => !isSelf(source));
            if (players.length === 1 && players.length === sources.size) return { asked: true, by: players[0] };
            if (sources.size > 0 && players.length === 0) return { asked: false, by: null };
            return { asked: null, by: null };
        },
    };
    kernel.provide(ASKER, asker, 'turn');
    return asker;
}
