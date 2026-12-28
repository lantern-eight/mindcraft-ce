// SPDX-License-Identifier: CC0-1.0
// Several agents on one shared project list, for tests: the MindServer's own lists and each agent's own goals and Brain,
// whose replies a test writes down, with sockets that hand things over at once.
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { createProjectLists } from '../../src/mindcraft/projects/lists.js';
import { AgentSystem } from '../../src/agent/agents/system.js';
import { brainToolsOf } from '../../src/agent/agents/brain.js';
import { installProjects } from '../../src/agent/projects/install.js';
import { installGoalKeeping } from '../../src/agent/goal_keeping/install.js';
import { SITUATION } from '../../src/models/points.js';
import { kernelFor, run } from '../../src/agent/framework/index.js';
import { setSettings } from '../../src/agent/settings.js';
import convoManager from '../../src/agent/conversation.js';

export const call = (name, args = {}) => ({ id: `${name}-call`, name, arguments: args });
export const settled = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

/**
 * @param {object} t - the test
 * @param {Record<string, object>} bots - each bot's profile, by name
 * @param {{players?: string[]}} [options]
 * @returns {object} `lists`; `crew`, each bot by name: { agent, bot, goals, replies, asked, use(tool, args, source), told(), leave() }; and
 *   `pass(seconds)`
 */
export function projectCrew(t, bots, { players = ['Sam'] } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 0, 5, 12) });
    setSettings({ agent_max_steps: 8, max_messages: 100 });
    const names = Object.keys(bots), sockets = {}, crew = {};
    convoManager.updateAgents(names.map(name => ({ name, in_game: true })));
    t.after(() => { convoManager.updateAgents([]); setSettings({}); });
    const lists = createProjectLists({ socketOf: name => sockets[name]?.atServer ?? null });
    t.after(() => lists.close());

    function join(name, profile = bots[name], { remembers = false } = {}) {
        const here = new EventEmitter(), listen = here.emit.bind(here);
        here.emit = (event, given, callback) => {
            const does = { 'projects-join': 'join', 'projects-do': 'act', 'projects-told': 'told', 'projects-heard': 'heard', 'projects-leave': 'leave' }[event];
            let answer;
            try { answer = lists[does](name, given) ?? {}; } catch (error) { answer = { error: error.message }; }
            callback?.(answer);
            return true;
        };
        sockets[name] = { atServer: { emit: (event, ...args) => listen(event, ...args), timeout: () => ({ emit: (event, say, callback) => listen(event, say, answer => callback(null, answer)) }) } };
        const asked = [], replies = [], said = [];
        const bot = Object.assign(new EventEmitter(), { username: name, worldIdentity: '12345', entity: { type: 'player', username: name, position: new Vec3(0, 64, 0) }, entities: {}, health: 20, food: 20,
            players: Object.fromEntries([...names, ...players].map(each => [each, { username: each }])), inventory: { slots: [], items: () => bot.inventory.slots.filter(Boolean) },
            game: { dimension: 'overworld' }, time: { timeOfDay: 1000, isDay: true } });
        Object.defineProperty(bot, 'bag', { set(items) { bot.inventory.slots = [...Array(9).fill(null), ...Object.entries(items).map(([item, count]) => ({ name: item, count }))]; } });
        const agent = { name, bot, remembers, blocked_actions: [], idle: true, isIdle: () => agent.idle, actions: { stop: () => Promise.resolve() },
            history: { add: () => Promise.resolve(), save: () => Promise.resolve() }, routeResponse: (to, text) => { said.push(text); return Promise.resolve(); },
            prompter: { use_brain: true, profile: { use_rp_agent: false, ...profile }, selectTaskModel: () => null, requestTools: () => new Promise(() => {}),
                handleRequest: (_role, messages) => { asked.push(messages.at(-1).content); return Promise.resolve(['', [replies.shift() ?? call('wait')]]); } } };
        const system = agent.agentSystem = new AgentSystem(agent);
        system.onSpawn();
        const config = { shared_projects: true, goal_keeping: true, agent_mode: 'companion' };
        const handle = installProjects(agent, { config, socket: here });
        installGoalKeeping(agent, { config });
        kernelFor(agent).enter('scope', 'world:12345/overworld');
        return crew[name] = {
            agent, bot, system, goals: system.brain.goals, asked, replies, said, handle,
            tools: () => brainToolsOf(agent).map(tool => tool.function.name),
            use: (tool, args, source = 'system') => system.apply(call(tool, args), source),
            told: (role = 'brain') => run(agent, SITUATION, () => [], role).join('\n'),
            leave() { sockets[name] = null; kernelFor(agent).end({ deadlineMs: 0 }); lists.leave(name); },
        };
    }
    for (const name of names) join(name);
    const pass = async seconds => {
        for (let i = 0; i < seconds; i += 5) {
            t.mock.timers.tick(5000);
            for (const name of Object.keys(crew)) if (sockets[name]) crew[name].system.tick();
            await settled();
        }
    };
    return { lists, crew, pass, join };
}
