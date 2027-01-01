// SPDX-License-Identifier: CC0-1.0
// A helper and its lead, as a module of the agent: the bot that a helper's profile names as the one it helps (`lead`).
// Both ends are here, and either does nothing until there is the other.
//
//   - What the lead tells it wakes the helper's Brain (leader.js, helper.js). What the helper says back is a note in the
//     lead's conversation and wakes nobody, so two bots can't keep each other talking.
//   - It goes through the MindServer (src/mindcraft/teams.js), to this one bot and nobody else. In the game's chat a bot only
//     overhears other bots.
import { defineModule, runAlone } from '../framework/index.js';
import { leadOf } from '../character/mode.js';
import { askServer, onChange } from '../server_talk.js';
import { serverProxy } from '../mindserver_proxy.js';
import { leads } from './leader.js';
import { helps } from './helper.js';

const TELL_EVERY_MS = 5000, TELL_AGAIN_MS = 30_000;

/** A helper and its lead, as a module of the agent (docs/framework.md). */
export const teamwork = defineModule({
    name: 'teamwork',
    about: 'What a helper and the bot it helps say to each other',
    settings: ['agent_mode', 'lead'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. Its option: `socket`, in place of the one to the MindServer. */
export const installTeamwork = (agent, options) => runAlone(teamwork, agent, options);

function setup(ctx) {
    const { agent, config, profile } = ctx;
    const lead = leadOf(config, profile), socket = ctx.options.socket ?? serverProxy.getSocket();
    if (!agent.agentSystem || !agent.prompter?.use_brain || !socket?.on) return;
    const say = (to, text, more = null) => askServer(socket, 'team-say', { to, text, more });
    const mirror = (to, text) => { if (config.chat_bot_messages) agent.openChat(`(To ${to}) ${text}`).catch(error => console.warn('Showing what was said to a bot:', error.message)); };
    const leader = leads(ctx, { say, mirror });
    const helper = lead ? helps(ctx, { lead, say, mirror }) : null;

    ctx.listen(socket, 'team', ({ name, lead: whose, state } = {}) => { leader.hearOf(name, whose === agent.name, state); });
    ctx.listen(socket, 'team-said', ({ from, text, more } = {}) => {
        if (typeof text !== 'string') return;
        if (from === lead) helper.hear(text, more).catch(error => console.warn(`What ${lead} said:`, error.message));
        else leader.hear(from, text).catch(error => console.warn(`What ${from} said:`, error.message));
    });
    const tell = onChange(given => { socket.emit('team-told', given); }, { againMs: TELL_AGAIN_MS });
    ctx.at('firstSpawn', life => {
        const tellOfSelf = () => { if (lead || leader.hasHelpers()) tell({ lead, state: null }); };
        life.every(TELL_EVERY_MS, tellOfSelf);
        tellOfSelf();
    });
    if (lead) ctx.own(() => { socket.emit('team-told', { lead: null, state: null }); }); // no longer a helper while the bot plays
}
