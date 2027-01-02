// SPDX-License-Identifier: CC0-1.0
// A lead and its helpers, for tests: the MindServer's own hand-over between them (src/mindcraft/teams.js) and the real agent of
// each, whose models answer what a test has written down. All of them hear what any of them says in the game's chat.
import { EventEmitter } from 'node:events';
import minecraftData from 'minecraft-data';
import { Vec3 } from 'vec3';
import { createTeams, serveTeams } from '../../src/mindcraft/teams.js';
import { brainToolsOf } from '../../src/agent/agents/brain.js';
import { installTeamwork } from '../../src/agent/teamwork/install.js';
import { installAddressing } from '../../src/agent/addressing/install.js';
import { ask, kernelFor, run } from '../../src/agent/framework/index.js';
import { OPEN_CHAT } from '../../src/agent/turn/points.js';
import { INSTRUCTIONS, SITUATION } from '../../src/models/points.js';
import convoManager from '../../src/agent/conversation.js';
import { createBotTalk } from '../../src/agent/bot_talk.js';
import { agentAtWork, call } from './brain_at_work.js';

export { call };
const registry = minecraftData('1.21.4');
/** What a Brain answers: the tools it calls. */
export const calls = (...each) => ['', each.map(([name, args]) => call(name, args))];
export const settled = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };

/**
 * @param {object} t - the test
 * @param {Record<string, object>} bots - each bot's profile by name, one with a `lead` a helper. `replies`: what its models
 *   answer in turn (agentAtWork's), with a function as `brain` for one that always has an answer
 * @param {object} [options]
 * @param {object} [options.config] - settings, for all
 * @param {(ctx: {agent: object, config: object, name: string}) => void} [options.also] - sets up more on each agent, before this
 * @returns {object} by name: { agent, bot, system, said, asked(), told(), tools(), instructions(), leave(), join() }; and
 *   `teams`, and `pass(seconds)`
 */
export async function team(t, bots, { config = {}, also = () => {} } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 0, 5, 12) });
    const names = Object.keys(bots), sockets = {}, crew = {};
    const teams = createTeams({ socketOf: name => sockets[name] ?? null });
    convoManager.talk = createBotTalk(); // all the agents here have one between them, and so has the next test
    const status = () => convoManager.updateAgents(names.map(name => ({ name, in_game: Boolean(sockets[name]) })));
    t.after(() => convoManager.updateAgents([]));

    function join(name) {
        const { replies = {}, ...profile } = bots[name];
        const settings = { chat_bot_messages: false, addressing: true, agent_mode: profile.lead ? 'helper' : 'companion', ...config };
        // The two ends of one connection: what is emitted at the one comes in at the other.
        const atServer = new EventEmitter(), atBot = new EventEmitter();
        const hear = atBot.emit.bind(atBot), serve = atServer.emit.bind(atServer);
        atBot.emit = serve;
        sockets[name] = { emit: hear };
        serveTeams(atServer, teams, () => (sockets[name]?.emit === hear ? name : null));
        const always = typeof replies.brain === 'function' ? replies.brain : null;
        const { agent, said, turns, asked } = agentAtWork(t, { replies: always ? { ...replies, brain: { shift: always } } : replies, settings });
        agent.name = name;
        agent.idle = true;
        Object.assign(agent, { isIdle: () => agent.idle });
        Object.assign(agent.prompter.profile, profile);
        Object.assign(agent.bot, { username: name, entity: { type: 'player', username: name, position: new Vec3(0, 64, 0) }, entities: {}, health: 20, food: 20,
            players: Object.fromEntries([...names, 'Sam'].map(each => [each, { username: each }])), time: { timeOfDay: 1000, isDay: true },
            chat: text => { said.push(text); for (const other of names) if (other !== name && sockets[other]) ask(crew[other].agent, OPEN_CHAT)?.(name, text); } });
        agent.bot.registry = registry;
        agent.bot.inventory = { slots: [], items: () => agent.bot.inventory.slots.filter(Boolean) };
        status();
        also({ agent, config: settings, name });
        installAddressing(agent, { config: settings });
        installTeamwork(agent, { config: settings, socket: atBot });
        return crew[name] = {
            agent, bot: agent.bot, system: agent.agentSystem, goals: agent.agentSystem.brain.goals, said, turns,
            /** What each request to its Brain was about: the message it had to answer, its first line alone. */
            asked: () => asked.filter(({ role }) => role === 'brain').map(({ messages }) => messages.findLast(({ role }) => role === 'user').content.split('\nGoals:')[0]),
            /** What its Brain's conversation holds that nobody asked it about. */
            noted: () => agent.agentSystem.brain.message_history.filter(({ role }) => role === 'system').map(({ content }) => content),
            tools: () => brainToolsOf(agent).map(tool => tool.function.name),
            use: (tool, args, source = 'Sam') => agent.agentSystem.apply(call(tool, args), source),
            told: (role = 'brain') => run(agent, SITUATION, () => [], role).join('\n'),
            instructions: (role = 'brain') => run(agent, INSTRUCTIONS, text => text, '', role),
            /** What it has in its bag: { item: count }. */
            bag(items) { agent.bot.inventory.slots = [...Array(9).fill(null), ...Object.entries(items).map(([item, count]) => ({ name: item, count, type: registry.itemsByName[item].id }))]; },
            stands(x, y, z) { agent.bot.entity.position = new Vec3(x, y, z); },
            /** A player says something to it. */
            hears: (text, who = 'Sam') => agent.handleMessage(who, text),
            /** Its process ends: nothing it says arrives any more. */
            leave() { sockets[name] = null; teams.left(name); status(); },
        };
    }
    for (const name of names) join(name);
    for (const name of names) kernelFor(crew[name].agent).enter('firstSpawn');
    const pass = async (seconds, step = 5) => {
        for (let i = 0; i < seconds; i += step) {
            t.mock.timers.tick(step * 1000);
            for (const name of names) if (sockets[name]) crew[name].system.tick();
            await settled();
        }
    };
    await pass(5);
    return { ...crew, crew, teams, pass, join: name => { join(name); kernelFor(crew[name].agent).enter('firstSpawn'); return crew[name]; } };
}
