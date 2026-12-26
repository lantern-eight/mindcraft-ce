// SPDX-License-Identifier: CC0-1.0
// What the bot fails at, counted by tool, code and subject, kept in a file of its own, and ranked over all bots.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ActionManager } from '../../src/agent/action_manager.js';
import { TaskAgent } from '../../src/agent/agents/task.js';
import { getCommand } from '../../src/agent/commands/index.js';
import { asTable, createFailures, merged, subjectOf } from '../../src/agent/failure_log/failures.js';
import { installFailureLog } from '../../src/agent/failure_log/index.js';
import { kernelOf } from '../../src/agent/framework/index.js';
import { setSettings } from '../../src/agent/settings.js';
import { Facts } from '../../src/utils/facts.js';
import { tempDir } from '../helpers/temp_dir.js';

const PRINT = fileURLToPath(new URL('../../src/agent/failure_log/print.js', import.meta.url));
const plain = groups => groups.map(({ tool, code, subject, count, jobs }) => [tool, code, subject, count, jobs]);

/** An agent with an agent system's facts, and the log on it. */
function withLog(t, { native = true, file = path.join(tempDir('failures-'), 'Bot', 'failures.json') } = {}) {
    const events = new Facts();
    const agent = { name: 'Bot', bot: Object.assign(new EventEmitter(), { output: '' }), ...(native ? { agentSystem: { events, currentDirective: null } } : {}) };
    const log = installFailureLog(agent, { config: { failure_log: true }, file });
    t.after(() => kernelOf(agent)?.dispose());
    const end = (name, args, result) => events.tell('tool_end', { call: { name, arguments: args }, result, ms: 1 });
    const job = (outcome, extra = {}) => {
        agent.agentSystem.currentDirective = null;
        events.tell('directive', { previous: { id: 1 }, current: null, last: { id: 1, outcome, ...extra } });
    };
    return { agent, events, log, end, job, file, saved: () => JSON.parse(readFileSync(file, 'utf8')).failures };
}
const failed = (text, code) => ({ status: 'failed', text, ...(code ? { code } : {}) });

test('failures are grouped by tool, code and subject, and what worked is not counted', t => {
    const { end, log } = withLog(t);
    end('craftRecipe', { recipe_name: 'iron_pickaxe', num: 1 }, failed('You do not have the resources.'));
    end('craftRecipe', { recipe_name: 'iron_pickaxe', num: 2 }, failed('You still do not.'));
    end('craftRecipe', { recipe_name: 'stick', num: 1 }, failed('No.'));
    end('goToCoordinates', { x: 1, y: 64, z: 2 }, failed('No path.', 'no_path'));
    end('goToCoordinates', { x: 90, y: 70, z: -5 }, failed('No path.', 'no_path'));
    end('collectBlocks', { type: 'oak_log', num: 1 }, { status: 'blocked', text: 'Not yours.', code: 'refused' });
    end('collectBlocks', { type: 'oak_log', num: 1 }, { status: 'ok', text: 'Collected 1 oak_log.' });
    end('attack', { type: 'cow' }, { status: 'cancelled', text: 'Stopped.' });
    end('craftRecipe', { recipe_name: 'stick', num: 1 }, { status: 'blocked', text: 'Budget.', code: 'tool_budget' });
    end('taskBlocked', { reason: 'no iron' }, { status: 'blocked', text: 'no iron' });
    assert.deepEqual(plain(log.groups()).sort(), [
        ['collectBlocks', 'refused', 'oak_log', 1, 0], ['craftRecipe', 'failed', 'iron_pickaxe', 2, 0],
        ['craftRecipe', 'failed', 'stick', 1, 0], ['goToCoordinates', 'no_path', 'coordinates', 2, 0]]);
    assert.equal(log.groups().find(group => group.subject === 'iron_pickaxe').words, 'You still do not.', 'the latest words');
});

test('a job that ends blocked, or runs out of steps, counts for the last failure in it', t => {
    const { events, end, job, saved } = withLog(t);
    events.tell('directive', { previous: null, current: { id: 1 }, last: null });
    end('smeltItem', { item_name: 'raw_iron', num: 1 }, failed('No furnace.'));
    end('craftRecipe', { recipe_name: 'furnace', num: 1 }, failed('No stone.'));
    job('blocked', { result: { blocker: 'craftRecipe: No stone.' } });
    job('blocked', { result: { chat_response: 'I give up.' } }); // nothing failed in this one
    end('craftRecipe', { recipe_name: 'furnace', num: 1 }, failed('No stone.'));
    job('done');
    end('craftRecipe', { recipe_name: 'furnace', num: 1 }, failed('No stone.'));
    job('stopped');
    end('equip', { item_name: 'shield' }, failed('None.'));
    job('blocked', { error: 'gateway down' });
    assert.deepEqual(plain(saved()).slice(0, 2), [['job', 'blocked', null, 2, 2], ['craftRecipe', 'failed', 'furnace', 3, 1]]);
    assert.ok(saved().slice(2).every(group => group.jobs === 0), 'the others ended none');
});

test('a tool run through another counts as itself', t => {
    const { events, log } = withLog(t);
    const args = { recipe_name: 'shield', num: 1 };
    events.tell('tool_end', { call: { name: 'useTool', arguments: { name: 'craftRecipe', args } }, ran: 'craftRecipe', args, result: failed('No iron.'), ms: 1 });
    assert.deepEqual(plain(log.groups()), [['craftRecipe', 'failed', 'shield', 1, 0]]);
});

test('neither a call its owner turned away nor a usage limit is a failure', t => {
    const { end, job, log } = withLog(t);
    for (const code of ['skipped', 'told']) end('equip', { item_name: 'shield' }, { status: 'blocked', text: 'NOT carried out.', code });
    assert.deepEqual(log.groups(), []);
    end('equip', { item_name: 'shield' }, failed('None.'));
    job('paused', { result: { chat_response: 'Model usage budget reached', limited: true } });
    assert.deepEqual(plain(log.groups()), [['equip', 'failed', 'shield', 1, 0]]);
});

test('work that stalled with no failure behind it is not blamed on an old one', t => {
    const { end, events, job, log } = withLog(t);
    end('equip', { item_name: 'shield' }, failed('None.'));
    events.tell('stalled', { kind: 'cycle', blocker: null });
    end('equip', { item_name: 'shield' }, failed('None.'));
    job('blocked', { result: { stalled: true, chat_response: 'I am stuck.' } });
    const groups = plain(log.groups());
    assert.deepEqual(groups.find(([tool]) => tool === 'equip'), ['equip', 'failed', 'shield', 2, 0]);
    assert.equal(groups.filter(([tool]) => tool === 'job').reduce((sum, group) => sum + group[4], 0), 2);
});

test('a single agent\'s work that got nowhere counts, told by the Task itself', async t => {
    setSettings({ agent_max_steps: 9, agent_max_tool_calls: 80, max_tool_calls_per_response: 12, tool_narration: 'none', blocked_actions: [] });
    const { agent, events, log } = withLog(t);
    const command = getCommand('!digDown'), original = command.perform;
    t.after(() => { command.perform = original; });
    command.perform = () => 'Error: lava is under this block.';
    let id = 0;
    Object.assign(agent, { routeResponse: () => Promise.resolve(), prompter: { profile: { tool_narration: 'none' }, promptTools: () => Promise.resolve(['', [{ id: `d${++id}`, name: 'digDown', arguments: { distance: 3 } }]]) } });
    const result = await new TaskAgent(agent, undefined, { events }).runLoop([{ role: 'user', content: 'dig' }]);
    assert.equal(result.stalled, true);
    assert.deepEqual(plain(log.groups()), [['digDown', 'failed', null, 3, 1]]);
});

test('on text commands its actions are watched', async t => {
    const { agent, log } = withLog(t, { native: false });
    Object.assign(agent, { clearBotLogs() { agent.bot.output = ''; }, requestInterrupt() {} });
    agent.actions = new ActionManager(agent);
    await agent.actions.runAction('action:goToBed', () => { agent.bot.output += 'No bed.'; return false; });
    await agent.actions.runAction('mode:unstuck', () => false);
    assert.deepEqual(plain(log.groups()), [['goToBed', 'failed', null, 1, 0]]);
});

test('the count goes on from one run to the next, and a file that cannot be read is put aside', t => {
    const first = withLog(t);
    first.end('equip', { item_name: 'shield' }, failed('None.'));
    first.log.save();
    assert.deepEqual(readdirSync(path.dirname(first.file)), ['failures.json'], 'written whole, nothing left beside it');
    const second = withLog(t, { file: first.file });
    second.end('equip', { item_name: 'shield' }, failed('None.'));
    assert.deepEqual(plain(second.log.groups()), [['equip', 'failed', 'shield', 2, 0]]);

    writeFileSync(first.file, '{"version":1,"fail');
    const warn = console.warn;
    console.warn = () => {};
    t.after(() => { console.warn = warn; });
    assert.deepEqual(withLog(t, { file: first.file }).log.groups(), []);
    assert.ok(existsSync(`${first.file}.broken`));
});

test('switched off while the bot plays, what it counted is kept', t => {
    const { agent, end, saved } = withLog(t);
    end('equip', { item_name: 'shield' }, failed('None.'));
    kernelOf(agent).dispose();
    assert.deepEqual(plain(saved()), [['equip', 'failed', 'shield', 1, 0]]);
});

test('off, nothing is heard and nothing is written', () => {
    const agent = { name: 'Bot', bot: new EventEmitter(), agentSystem: { events: new Facts() } };
    assert.equal(installFailureLog(agent, { config: {} }), null);
});

test('no more than so many groups are kept: what ended no job goes first, the oldest before the rest', () => {
    let at = 0;
    const failures = createFailures([], { most: 3, now: () => ++at * 1000 });
    failures.endedJob(failures.add({ tool: 'a', code: 'x' }));
    for (const tool of ['b', 'c', 'd', 'e']) failures.add({ tool, code: 'x' });
    assert.deepEqual(failures.groups().map(group => group.tool), ['a', 'e', 'd']);
});

test('what a call was about: an item, block or mob, and never where or who', () => {
    const params = name => getCommand(name).params;
    assert.equal(subjectOf({ item_name: 'minecraft:Shield' }, params('!equip')), 'shield');
    assert.equal(subjectOf({ type: 'oak_log', num: 3 }, params('!collectBlocks')), 'oak_log');
    assert.equal(subjectOf({ player_name: 'Sam', item_name: 'stick', num: 1 }, params('!givePlayer')), 'stick');
    assert.equal(subjectOf({ player_name: 'Sam', closeness: 2 }, params('!goToPlayer')), 'a player');
    assert.equal(subjectOf({ name: 'our secret base' }, params('!goToRememberedPlace')), 'a saved place');
    assert.equal(subjectOf({ x: 1, y: 2, z: 3 }), 'coordinates');
    assert.equal(subjectOf(undefined, undefined), null);
});

test('the ranking over all bots puts the failures that ended the most jobs first', () => {
    const dir = tempDir('bots-');
    const write = (bot, failures) => { mkdirSync(path.join(dir, bot)); writeFileSync(path.join(dir, bot, 'failures.json'), typeof failures === 'string' ? failures : JSON.stringify({ version: 1, failures })); };
    const group = (tool, count, jobs, last, words = '') => ({ tool, code: 'failed', subject: null, count, jobs, last, words });
    write('Ann', [group('equip', 40, 0, '2026-01-01T00:00:00Z'), group('goToBed', 2, 1, '2026-01-02T00:00:00Z', 'Old words.')]);
    write('Ben', [group('goToBed', 3, 2, '2026-01-05T00:00:00Z', 'New words.')]);
    write('Cat', 'not json');
    mkdirSync(path.join(dir, 'Dan'));
    const print = (...args) => execFileSync(process.execPath, [PRINT, `--dir=${dir}`, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const lines = print().split('\n');
    assert.equal(lines[0], 'What Ann, Ben failed at:');
    assert.match(lines[2], /^Jobs ended {2}Times {2}Tool/);
    assert.match(lines[3], /^ +3 +5 {2}goToBed +- +failed +2026-01-05$/);
    assert.equal(lines[4].trim(), 'New words.');
    assert.match(lines[5], /^ +0 +40 {2}equip/);
    assert.match(print('--bot=Ann', '--top=1'), /goToBed[\s\S]*1 more\. --top=2/);
    assert.match(print('--bot=Nobody'), /No failures are written down yet/);
    assert.equal(asTable(merged([[], [{ bad: true }]])), 'No failures are written down yet.');
});
