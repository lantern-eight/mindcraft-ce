// SPDX-License-Identifier: CC0-1.0
// Models that answer from a list, over the real request path, for tests of the prompter.
import { EventEmitter } from 'node:events';
import { Prompter } from '../../src/models/prompter.js';
import { AgentSystem } from '../../src/agent/agents/system.js';
import { setSettings } from '../../src/agent/settings.js';
import { Facts } from '../../src/utils/facts.js';

/** A tool as a request offers it. */
export const tool = (name, properties = {}) => ({ type: 'function', function: { name, description: `The ${name} tool`, parameters: { type: 'object', properties } } });
/** A reply of OpenAI's chat completions: words, tool calls as [name, arguments as written, id], and why it ended. */
export const completion = (content, calls = [], { finish = calls.length ? 'tool_calls' : 'stop', usage = { prompt_tokens: 10, completion_tokens: 5 }, ...message } = {}) => ({
    choices: [{ finish_reason: finish, message: { role: 'assistant', content, ...(calls.length ? { tool_calls: calls.map(([name, args = '{}', id = `${name}-1`]) => (
        { id, type: 'function', function: { name, arguments: args } })) } : {}), ...message } }], usage,
});

/**
 * A model behind OpenAI's protocol that answers each request with the next thing in `line`: a completion, an error to
 * throw, or a function called with the request (its result is taken the same way). `sent` keeps each request.
 */
export function openaiModel(name, line = []) {
    const sent = [];
    class Stub { static prefix = 'stub'; }
    return Object.assign(new Stub(), { model_name: name, params: {}, sent, line, openai: { chat: { completions: { create: async (pack, options) => {
        sent.push(structuredClone(pack));
        let next = line.shift();
        if (typeof next === 'function') next = await next(pack, options);
        if (next === undefined) throw new Error(`${name} has no answer left`);
        if (next instanceof Error) throw next;
        return next;
    } } } } });
}

/**
 * An agent with the real prompter and agent system on these models, that stands still. `models` names a model for each
 * role (`chat`, `brain`, `task`, `rp`), `chat` for those left out.
 */
export function agentOn(models, { profile = {}, settings = {} } = {}) {
    setSettings({ base_profile: 'assistant', num_examples: 0, blocked_actions: [], agent_max_steps: 8, agent_max_tool_calls: 10,
        max_messages: 100, host: 'local', port: 1, tool_narration: 'none', only_chat_with: [], language: 'en', ...settings });
    const said = [], turns = [], opened = [];
    const agent = {
        name: 'TestBot', blocked_actions: [], said, turns, opened,
        bot: Object.assign(new EventEmitter(), { entity: { position: { x: 0, y: 64, z: 0 } }, game: { dimension: 'overworld' }, inventory: { items: () => [] },
            players: { TestBot: {}, Player: {} }, modes: { flushBehaviorLog: () => '' } }),
        actions: { currentActionLabel: '', stop: async () => {}, cancelResume() {} }, isIdle: () => true,
        history: { memory: '', events: new Facts(), getHistory: () => structuredClone(turns), save: () => Promise.resolve(),
            add: (name, content) => { turns.push({ role: name === 'system' ? 'system' : name === 'TestBot' ? 'assistant' : 'user', content }); return Promise.resolve(); } },
        decisions: { enabled: false },
        routeResponse: (_to, text) => { said.push(text); return Promise.resolve(); },
        openChat: text => { opened.push(text); },
    };
    const prompter = agent.prompter = new Prompter(agent, { name: 'TestBot', model: 'ollama/test', cooldown: 0, use_rp_agent: false, ...profile });
    prompter.replaceStrings = text => Promise.resolve(text);
    const { chat } = models;
    Object.assign(prompter, { chat_model: chat, code_model: chat, vision_model: chat, brain_model: models.brain ?? chat, task_model: models.task ?? chat, rp_model: models.rp ?? chat });
    for (const model of new Set(Object.values(models))) prompter.usage.instrument(model);
    agent.agentSystem = new AgentSystem(agent);
    return agent;
}
