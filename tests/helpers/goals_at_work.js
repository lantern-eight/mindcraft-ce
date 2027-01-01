// SPDX-License-Identifier: CC0-1.0
// An agent with a Brain that waits, or says what a test has written down, and goal keeping, on a clock of its own.
import { EventEmitter } from 'node:events';
import { AgentSystem } from '../../src/agent/agents/system.js';
import { installCharacter } from '../../src/agent/character/install.js';
import { installGoalKeeping } from '../../src/agent/goal_keeping/install.js';
import { setSettings } from '../../src/agent/settings.js';

/** A tool call as the Brain makes one. */
export const call = (name, args = {}) => ({ id: `${name}-call`, name, arguments: args });
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

/**
 * @param {object} t - the test
 * @param {object} [options]
 * @param {boolean} [options.job] - whether a job is under way all the time
 * @param {any[]} [options.replies] - what the Brain answers, in turn: `[text, calls]`. After those, it waits
 * @param {any[]} [options.jobs] - how its jobs end, in turn: a result of the Task. After those, each is done
 * @param {object} [options.profile]
 * @param {boolean} [options.keeping] - whether goal keeping is on
 * @returns {{bot: object, system: object, goals: object, asked: string[], update: (args: object) => Promise<string>,
 *   pass: (seconds: number) => Promise<void>}} `bot.bag = items` fills its bag; `asked` is what the Brain was told
 */
export function goalsAtWork(t, { job = false, replies = [], jobs = [], profile = {}, keeping = true } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
    setSettings({ agent_max_steps: 8, max_messages: 100, brain_check_in_seconds: job ? 0 : 60 });
    const asked = [];
    const bot = Object.assign(new EventEmitter(), { players: {}, time: { timeOfDay: 1000 }, inventory: { slots: [], items: () => bot.inventory.slots.filter(Boolean) } });
    Object.defineProperty(bot, 'bag', { set(items) { bot.inventory.slots = [...Array(9), ...items]; } });
    const agent = { name: 'Andy', blocked_actions: [], bot, isIdle: () => true, actions: { stop: () => Promise.resolve() },
        history: { add: () => Promise.resolve(), save: () => Promise.resolve() }, routeResponse: () => Promise.resolve(),
        prompter: { use_brain: true, profile: { use_rp_agent: false, ...profile }, selectTaskModel: () => null,
            handleRequest: (_role, messages) => { asked.push(messages.at(-1).content); return Promise.resolve(replies.shift() ?? ['', [call('wait')]]); } } };
    const system = agent.agentSystem = new AgentSystem(agent);
    system.task.performTask = () => Promise.resolve(jobs.shift() ?? { work_done: true, chat_response: 'Done.' });
    system.onSpawn();
    installGoalKeeping(agent, { config: { goal_keeping: keeping } });
    installCharacter(agent, { config: {}, profile });
    if (job) system.setDirective({ id: 'job', objective: 'Dig', source: 'system' });
    const update = args => system.apply(call('updateGoal', args), 'Player');
    const pass = async seconds => { for (let i = 0; i < seconds; i++) { t.mock.timers.tick(1000); system.tick(); await settle(); } };
    return { bot, system, goals: system.brain.goals, asked, update, pass };
}
