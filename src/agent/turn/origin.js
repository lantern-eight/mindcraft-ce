// SPDX-License-Identifier: CC0-1.0
// Who a message is from.
//
// Every message the agent handles names its source: a player's name, another bot's, the bot's own (it prompts
// itself), or "system". What a module makes of a message turns on which of these it is: only a player can grant
// a block, a player or a bot can share a waypoint, and the bot prompting itself asked for nothing.
import convoManager from '../conversation.js';

/**
 * Who a message is from.
 * @param {object} agent - the agent the message is for
 * @param {any} source - the first argument of `agent.handleMessage`
 * @returns {'player'|'bot'|'self'|'system'|'unknown'} `bot` is another of this MindServer's agents; `unknown`
 *   is a source that is no name at all
 */
export function originOf(agent, source) {
    if (typeof source !== 'string' || !source) return 'unknown';
    if (source === 'system') return 'system';
    if (source === agent?.name) return 'self';
    return convoManager.isOtherAgent(source) ? 'bot' : 'player';
}

/** Whether a message is the bot's own prompting: its own name, or the system. */
export const isOwnPrompting = origin => origin === 'self' || origin === 'system';
