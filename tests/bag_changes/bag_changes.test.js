// SPDX-License-Identifier: CC0-1.0
// Under an action's result the model reads what changed in the bag: on the real action runner, the way both the text
// commands and the native tools read a result.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ActionManager } from '../../src/agent/action_manager.js';
import { asAction } from '../../src/agent/action/as_action.js';
import { TaskAgent } from '../../src/agent/agents/task.js';
import { ToolStallGuard } from '../../src/agent/agents/tool_stall_guard.js';
import { installBagChanges } from '../../src/agent/bag_changes/index.js';
import { bagLine, changesBetween, saysAll } from '../../src/agent/bag_changes/changes.js';
import { COMMANDS } from '../../src/agent/commands/points.js';
import { setSettings } from '../../src/agent/settings.js';
import { readByModel } from '../../src/agent/turn/result.js';
import { toolResultText } from '../../src/agent/tool_result.js';
import { attach } from '../helpers/attach.js';

const stack = (name, count) => ({ name, count });

function makeAgent({ on = true } = {}) {
    const slots = new Array(46).fill(null);
    const bot = Object.assign(new EventEmitter(), {
        output: '', interrupt_code: false, inventory: { slots, items: () => slots.slice(9, 45).filter(Boolean) },
    });
    const agent = { name: 'Bot', bot, clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; }, requestInterrupt: () => { bot.interrupt_code = true; } };
    agent.actions = new ActionManager(agent);
    assert.equal(installBagChanges(agent, { config: { bag_changes: on } }), on || null);
    return { agent, slots };
}
/** A command whose work is `work(slots)`, which answers what it says. Read as a text command and as a native tool. */
async function both(label, start, work) {
    const read = [];
    for (const structured of [false, true]) {
        const { agent, slots } = makeAgent();
        start?.(slots);
        const perform = asAction(label, () => {
            const said = work(slots, agent.bot);
            if (typeof said === 'string') agent.bot.output += said;
            else return said;
        });
        const result = await (structured ? perform.structured : perform)(agent);
        read.push(structured ? readByModel(agent, result).text : readByModel(agent, result));
    }
    assert.equal(read[0], read[1], 'a text command and a native tool read the same');
    return read[0];
}

test('what an action brought and used up is told under its words', async () => {
    const text = await both('smeltItem', slots => { slots[9] = stack('raw_iron', 3); slots[10] = stack('coal', 1); },
        slots => { slots[9] = stack('iron_ingot', 3); slots[10] = null; return 'Smelted the iron.'; });
    assert.equal(text, 'Smelted the iron.\n[Bag: +3 iron_ingot, -3 raw_iron, -1 coal]');
});

test('an action whose words give the same counts is left as it is', async () => {
    assert.equal(await both('collectBlocks', null, slots => { slots[9] = stack('raw_iron', 3); return 'Collected 3 raw_iron.'; }), 'Collected 3 raw_iron.');
    assert.equal(await both('discard', slots => { slots[9] = stack('oak_log', 5); }, slots => { slots[9] = stack('oak_log', 3); return 'Dropped 2 oak logs.'; }), 'Dropped 2 oak logs.');
    // Another count, or something besides, is told.
    assert.match(await both('collectBlocks', null, slots => { slots[9] = stack('raw_iron', 2); return 'Collected 3 raw_iron.'; }), /\[Bag: \+2 raw_iron\]$/);
    assert.match(await both('collectBlocks', null, slots => { slots[9] = stack('raw_iron', 3); slots[10] = stack('cobblestone', 4); return 'Collected 3 raw_iron.'; }),
        /\[Bag: \+3 raw_iron, \+4 cobblestone\]$/);
});

test('no change is told for an action that failed, or that was meant to bring something', async () => {
    const failed = (_slots, bot) => { bot.output += 'No iron near.'; return false; };
    assert.equal(await both('attack', null, failed), 'No iron near.\n[Bag: no change]');
    assert.equal(await both('collectBlocks', null, () => 'Done looking.'), 'Done looking.\n[Bag: no change]');
    assert.equal(await both('goToPlayer', null, () => 'You have reached Sam.'), 'You have reached Sam.');
    // A refusal started nothing.
    assert.equal(await both('collectBlocks', null, () => ({ status: 'blocked', text: 'That is somebody\'s.', code: 'refused' })), 'That is somebody\'s.');
});

test('armor put on, and what is moved to a hand, is still had', async () => {
    const text = await both('equip', slots => { slots[9] = stack('iron_helmet', 1); slots[10] = stack('shield', 1); },
        slots => { slots[5] = slots[9]; slots[45] = slots[10]; slots[9] = slots[10] = null; return 'Put them on.'; });
    assert.equal(text, 'Put them on.');
});

test('a question, a mode\'s action and an action nobody read add nothing to the next answer', async () => {
    const { agent, slots } = makeAgent();
    assert.equal(readByModel(agent, 'You have 3 sticks.'), 'You have 3 sticks.');
    await agent.actions.runAction('mode:torch_placing', () => { slots[9] = stack('torch', 1); agent.bot.output += 'Placed a torch.'; });
    assert.equal(readByModel(agent, 'Placed a torch.'), 'Placed a torch.');
    await agent.actions.runAction('action:collectBlocks', () => { slots[10] = stack('dirt', 1); agent.bot.output += 'Got it.'; });
    assert.equal(readByModel(agent, 'You have 3 sticks.'), 'You have 3 sticks.', 'its result was not read');
    assert.equal(readByModel(agent, 'Got it.'), 'Got it.\n[Bag: +1 dirt]');
    assert.equal(readByModel(agent, 'Got it.'), 'Got it.', 'told once');
});

test('code the model wrote answers in its own words, and its changes are told all the same', async () => {
    const { agent, slots } = makeAgent();
    await agent.actions.runAction('action:newAction', () => { slots[9] = stack('stick', 4); });
    assert.equal(readByModel(agent, 'Code output: made sticks'), 'Code output: made sticks\n[Bag: +4 stick]');
});

test('off, nothing is added', async () => {
    const { agent, slots } = makeAgent({ on: false });
    const { message } = await agent.actions.runAction('action:collectBlocks', () => { slots[9] = stack('dirt', 1); agent.bot.output += 'Got it.'; });
    assert.equal(readByModel(agent, message), 'Got it.');
});

test('many kinds are told shortly', () => {
    const line = bagLine(Array.from({ length: 14 }, (_, i) => [`item_${i}`, 1]));
    assert.match(line, /\+1 item_9, and 4 more kinds changed\]$/);
    assert.deepEqual(changesBetween({ a: 1, b: 2 }, { b: 2, c: 1 }), [['c', 1], ['a', -1]]);
    assert.equal(saysAll('Collected 13 dirt.', [['dirt', 3]]), false);
});

test('a job\'s stall guard goes by the tool\'s own words, so the line never makes a repeat look new', async () => {
    setSettings({ agent_max_steps: 9, agent_max_tool_calls: 80, max_tool_calls_per_response: 12, tool_narration: 'none', blocked_actions: [] });
    const { agent } = makeAgent();
    attach(agent, ctx => ctx.register(COMMANDS, { name: '!tidyUp', description: 'Tidies.', perform: asAction('tidyUp', () => { agent.bot.output += 'Nothing here.'; return false; }) }, { action: true }));
    const seen = [];
    const record = ToolStallGuard.prototype.record;
    ToolStallGuard.prototype.record = function (call, result, content) { seen.push(content); return record.call(this, call, result, content); };
    const messages = [];
    let id = 0;
    agent.prompter = { profile: {}, promptTools: history => {
        messages.push(...history.filter(m => m.role === 'tool' && !messages.includes(m)));
        return Promise.resolve(id < 2 ? ['', [{ id: `c${++id}`, name: 'tidyUp', arguments: {} }]] : ['done', []]);
    } };
    agent.openChat = () => {}; agent.routeResponse = () => {};
    try { await new TaskAgent(agent).runLoop([{ role: 'user', content: 'tidy' }]); }
    finally { ToolStallGuard.prototype.record = record; }
    assert.deepEqual(seen, ['[failed] Nothing here.', '[failed] Nothing here.']);
    assert.equal(messages.length, 2);
    for (const message of messages) assert.equal(message.content, toolResultText({ status: 'failed', text: 'Nothing here.\n[Bag: no change]' }));
});
