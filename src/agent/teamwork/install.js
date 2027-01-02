// SPDX-License-Identifier: CC0-1.0
// A helper and its lead, as a module of the agent: the bot that a helper's profile names as the one it helps (`lead`).
// Both ends are here, and either does nothing until there is the other.
//
//   - Each tells the other how it is (state.js), and its Brain reads that with every request, in one line (lines.js).
//   - What the lead tells it wakes the helper's Brain (leader.js, helper.js). What the helper says back is a note in the
//     lead's conversation and wakes nobody, so two bots can't keep each other talking.
//   - It goes through the MindServer (src/mindcraft/teams.js), to this one bot and nobody else. In the game's chat a bot only
//     overhears other bots.
import { defineModule, runAlone } from '../framework/index.js';
import { SITUATION } from '../../models/points.js';
import { leadOf } from '../character/mode.js';
import convoManager from '../conversation.js';
import { askServer, onChange } from '../server_talk.js';
import { serverProxy } from '../mindserver_proxy.js';
import { leads } from './leader.js';
import { helps } from './helper.js';
import { teamLine } from './lines.js';
import { stateOf } from './state.js';

const TELL_EVERY_MS = 5000, TELL_AGAIN_MS = 30_000;

/** A helper and its lead, as a module of the agent (docs/framework.md). */
export const teamwork = defineModule({
    name: 'teamwork',
    about: 'What a helper and the bot it helps say to each other, and how each of them is',
    settings: ['agent_mode', 'lead'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. Its option: `socket`, in place of the one to the MindServer. */
export const installTeamwork = (agent, options) => runAlone(teamwork, agent, options);

function setup(ctx) {
    const { agent, bot, config, profile } = ctx;
    const lead = leadOf(config, profile), socket = ctx.options.socket ?? serverProxy.getSocket();
    if (!agent.agentSystem || !agent.prompter?.use_brain || !socket?.on) return;
    const say = (to, text, more = null) => askServer(socket, 'team-say', { to, text, more });
    const mirror = (to, text) => { if (config.chat_bot_messages && !agent.shut_up) agent.openChat(`(To ${to}) ${text}`).catch(error => console.warn('Showing what was said to a bot:', error.message)); };
    const leader = leads(ctx, { say, mirror });
    let ofLead = null; // how its lead is, as it told it: { state, at }
    const helper = lead ? helps(ctx, { lead, say, mirror, whereIsLead: () => ofLead }) : null;
    const state = stateOf(ctx, { follows: helper?.follows, lost: helper?.lost });

    ctx.listen(socket, 'team', ({ name, lead: whose, state: told = null } = {}) => {
        if (name === lead) ofLead = { state: told, at: Date.now() };
        else leader.hearOf(name, whose === agent.name, told);
    });
    ctx.listen(socket, 'team-said', ({ from, text, more } = {}) => {
        if (typeof text !== 'string') return;
        if (from === lead) helper.hear(text, more).catch(error => console.warn(`What ${lead} said:`, error.message));
        else leader.hear(from, text).catch(error => console.warn(`What ${from} said:`, error.message));
    });
    let refused = null; // why the MindServer doesn't take it, as the log has it already
    const tell = onChange(given => {
        socket.emit('team-told', given, ({ error = null } = {}) => {
            if (error && error !== refused) console.warn(`[teamwork] ${error}`);
            refused = error;
        });
    }, { againMs: TELL_AGAIN_MS });
    ctx.at('firstSpawn', life => {
        const tellOfSelf = () => { if (lead || leader.hasHelpers()) tell({ lead, state: withOrders(state()) }); };
        const withOrders = now => (now && helper ? { ...now, orders: helper.orders() } : now);
        life.every(TELL_EVERY_MS, () => { helper?.look(); tellOfSelf(); });
        tellOfSelf();
    });
    ctx.intercept(SITUATION, 'facts', (next, role) => {
        const lines = next(role);
        if (role !== 'brain' || !bot.entity?.position) return lines;
        const now = name => ({ me: agent.name, here: bot.entity.position, dimension: String(bot.game?.dimension ?? ''), now: Date.now(), inGame: convoManager.otherAgentInGame(name) });
        return [...lines, ...(lead ? [teamLine(lead, 'whom you help', ofLead, now(lead)), ...helper.lines()] : []), ...leader.helpers().map(([name, told]) => teamLine(name, 'your helper', told, { ...now(name), needs: true }))].filter(Boolean);
    });
    if (lead) ctx.own(() => { socket.emit('team-told', { lead: null, state: null }); }); // no longer a helper while the bot plays
}
