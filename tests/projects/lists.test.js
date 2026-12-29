// SPDX-License-Identifier: CC0-1.0
// The shared project lists as the MindServer keeps them: one per world, handed to its bots and the page as it changes,
// kept on disk and in a session, and changed by the page only with the control token.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { pageServer } from '../helpers/page_server.js';
import { tempDir } from '../helpers/temp_dir.js';
import { createProjectLists } from '../../src/mindcraft/projects/lists.js';
import { LIMITS } from '../../src/mindcraft/projects/board.js';

const house = { name: 'A house', asker: 'Sam', request: 'build us a house please', parts: [{ what: 'gather logs', item: 'oak_log', count: 20 }, { what: 'build the walls' }] };

/** Lists with bots that only write down what they are told. `answers`: whether each takes what it is offered. */
function setup(t, { dir = null, answers = {} } = {}) {
    const clock = { at: 1_000_000 }, told = {}, there = new Set(), shown = [];
    const lists = createProjectLists({ now: () => clock.at, dir: () => dir, saveMs: 1, onChange: views => shown.push(views), socketOf: name => (there.has(name) ? {
        emit: (event, view) => (told[name] ??= []).push([event, view]),
        timeout: () => ({ emit: (event, say, callback) => { (told[name] ??= []).push([event, say]); callback(null, answers[name] ?? true); } }),
    } : null) });
    t.after(() => lists.close());
    const join = (name, given = {}) => { there.add(name); return lists.join(name, { world: 'here', ...given }); };
    const last = name => told[name].filter(([event]) => event === 'projects').at(-1)[1];
    return { lists, clock, told, there, join, last, shown };
}

test('two bots reach for a part at once: one has it, and both read who', async t => {
    const server = await pageServer(t);
    const [ada, ben, page] = [await server.bot('Ada'), await server.bot('Ben'), await server.page()];
    const seen = [];
    ben.on('projects', view => seen.push(view));
    for (const bot of [ada, ben]) await bot.ask('projects-join', { world: 'here' });
    const [one, two] = await Promise.all([ada, ben].map(bot => bot.ask('projects-do', { op: 'add', project: house })));
    assert.deepEqual([one.already, two.already].sort(), [false, true]);
    const answers = await Promise.all([ada, ben].map(bot => bot.ask('projects-do', { op: 'take', part: 1 })));
    assert.equal(answers.filter(({ error }) => error).length, 1);
    assert.match(answers.find(({ error }) => error).error, /has #1.*Open: #2/);
    const { lists } = await page.ask('get-projects');
    assert.deepEqual([lists[0].world, lists[0].members, lists[0].projects.length, lists[0].projects[0].parts[0].state], ['here', ['Ada', 'Ben'], 1, 'taken']);
    assert.ok(seen.length >= 2);
});

test('the page adds, gives, frees and closes; a bot may not use its way in, and a page not a bot\'s', async t => {
    const server = await pageServer(t);
    const [ada, page] = [await server.bot('Ada'), await server.page()];
    await ada.ask('projects-join', { world: 'here' });
    assert.deepEqual(await page.ask('change-projects', 'here', { op: 'add', project: house }), { success: true });
    await page.ask('change-projects', 'here', { op: 'give', part: 1, who: 'Ada' });
    await page.ask('change-projects', 'here', { op: 'give', part: 2, who: 'Sam' });
    const parts = async () => (await page.ask('get-projects')).lists[0].projects[0].parts.map(({ state, who, person }) => [state, who, person]);
    assert.deepEqual(await parts(), [['taken', 'Ada', false], ['taken', 'Sam', true]]);
    await page.ask('change-projects', 'here', { op: 'free', part: 1 });
    await page.ask('change-projects', 'here', { op: 'done', part: 2 });
    assert.deepEqual(await parts(), [['open', null, false], ['done', 'Sam', true]]);
    assert.match((await page.ask('change-projects', 'there', { op: 'free', part: 1 })).error, /no project list/);
    assert.match((await page.ask('change-projects', 'here', { op: 'dance' })).error, /knows no "dance"/);
});

test('a bot that stops leaves its part to the others after a while, and one alone in another world has its own list', t => {
    const { lists, clock, there, join, last } = setup(t);
    join('Ada'); join('Ben'); join('Cal', { world: 'elsewhere' });
    lists.act('Ada', { op: 'add', project: house });
    lists.act('Ada', { op: 'take', part: 1 });
    assert.equal(last('Cal').projects.length, 0);
    there.delete('Ada'); lists.leave('Ada');
    clock.at += LIMITS.away; lists.sweep();
    assert.equal(last('Ben').projects[0].parts[0].state, 'open');
    assert.deepEqual(last('Ben').members, ['Ben']);
});

test('an open part is offered to a free bot; one that turns out busy is asked again', t => {
    const answers = { Ada: false };
    const { lists, clock, told, join } = setup(t, { answers });
    join('Ada');
    lists.act('Ada', { op: 'add', project: house });
    lists.told('Ada', { free: true });
    clock.at += LIMITS.settle;
    lists.sweep(); lists.sweep();
    assert.equal(told.Ada.filter(([event]) => event === 'projects-tell').length, 2);
    answers.Ada = true;
    lists.sweep(); lists.sweep();
    assert.equal(told.Ada.filter(([event]) => event === 'projects-tell').length, 3);
});

test('what a person says is heard once, however many bots tell of it', t => {
    const { lists, join, last } = setup(t);
    join('Ada'); join('Ben');
    lists.act('Ada', { op: 'add', project: house });
    for (const name of ['Ada', 'Ben']) lists.heard(name, { from: 'Sam', text: "I'll get the wood" });
    assert.deepEqual([last('Ben').projects[0].parts[0].who, last('Ben').changes.filter(({ text }) => /Sam/.test(text)).length], ['Sam', 1]);
    lists.heard('Ada', { from: 'Ben', text: "I'll build the walls" });
    assert.equal(last('Ada').projects[0].parts[1].state, 'open', 'a bot takes a part itself');
});

test('parts can be handed out with the project: to its author, another bot or a person', t => {
    const { lists, join, last } = setup(t);
    join('Ada'); join('Ben');
    lists.act('Ada', { op: 'add', project: { ...house, parts: [{ what: 'logs', who: 'Ada' }, { what: 'stone', who: 'Ben' }, { what: 'food', who: 'Sam' }, { what: 'walls' }] } });
    assert.deepEqual(last('Ada').projects[0].parts.map(({ who, person, given }) => [who, person, given]), [['Ada', false, false], ['Ben', false, true], ['Sam', true, true], [null, false, false]]);
    assert.throws(() => lists.act('Ada', { op: 'give', part: 2, who: 'Ada' }), /Ben has #2/);
    lists.act('Ada', { op: 'person-gives', part: 3 });
    assert.throws(() => lists.act('Ada', { op: 'person-done', part: 2 }), /not with a person/);
    assert.equal(last('Ada').projects[0].parts[2].state, 'open');
});

test('the list is kept: it comes back for a bot that loads its memory, and a new start begins a new one', t => {
    const dir = tempDir('project-lists-');
    const first = setup(t, { dir });
    first.join('Ada');
    first.lists.act('Ada', { op: 'add', project: house });
    first.lists.close();
    assert.equal(readdirSync(dir).length, 1);
    const again = setup(t, { dir });
    assert.equal(again.join('Ada', { remembers: true }).projects[0].name, 'A house');
    assert.equal(again.join('Ben').projects.length, 1, 'one that joins it later finds it there');
    again.lists.close();
    const fresh = setup(t, { dir });
    assert.equal(fresh.join('Ada').projects.length, 0);
    assert.equal(fresh.join('Ben', { remembers: true }).projects.length, 1, 'untouched, it still comes back with one that remembers');
});

test('a session keeps its lists, and ending it with its bots takes them away', async t => {
    const server = await pageServer(t, { agent_control: { getAgentProcess() {}, setRestartMessage() {}, stopAgent() {}, startAgent: () => Promise.resolve({ success: true }), createAgent: () => Promise.resolve({ success: true }), destroyAgentAndWait: () => Promise.resolve() } });
    const [ada, page] = [await server.bot('Ada'), await server.page()];
    await ada.ask('projects-join', { world: 'here' });
    await ada.ask('projects-do', { op: 'add', project: house });
    const saved = await page.ask('save-session', { name: 'mine' });
    assert.equal(saved.success, true, saved.error);
    await ada.ask('projects-do', { op: 'drop', project: 1 });
    assert.equal((await page.ask('get-projects')).lists[0].projects.length, 0);
    const loaded = await page.ask('load-session', { name: 'mine' });
    assert.equal(loaded.success, true, loaded.error);
    assert.equal((await page.ask('get-projects')).lists[0].projects[0].name, 'A house');
    await page.ask('end-session', { save: false, remove: true });
    assert.deepEqual((await page.ask('get-projects')).lists, []);
    assert.ok(readdirSync(path.join(server.dir, 'projects_0.lists')).length > 0);
});

test('a name that is no item of the game played there is refused, written down or put in later, and nothing is changed', async t => {
    const server = await pageServer(t);
    const [ada, page] = [await server.bot('Ada'), await server.page()];
    await ada.ask('projects-join', { world: 'here', items: ['white_wool', 'oak_log'] });
    const change = given => page.ask('change-projects', 'here', given), parts = async () => (await page.ask('get-projects')).lists[0].projects.flatMap(project => project.parts.map(({ text, item, count }) => [text, item, count]));
    assert.match((await change({ op: 'add', project: { name: 'Beds', parts: [{ what: 'get wool', item: 'wool', count: 9 }] } })).error, /"get wool" names "wool", which is no item of this game \(there is white_wool\)\. Without an item it is not counted/);
    assert.deepEqual(await parts(), []);
    assert.deepEqual(await change({ op: 'add', project: { name: 'Beds', parts: [{ what: 'get wool', item: 'white_wool', count: 9 }] } }), { success: true });
    assert.match((await change({ op: 'extend', project: 1, parts: [{ what: 'get logs', item: 'log', count: 2 }] })).error, /there is oak_log/);
    assert.match((await change({ op: 'edit', part: 1, changes: { item: 'wool' } })).error, /there is white_wool/);
    assert.deepEqual(await parts(), [['get wool', 'white_wool', 9]]);
    assert.deepEqual(await change({ op: 'edit', part: 1, changes: { item: null, count: null } }), { success: true });
});

test('a part saved with a name that is no item is ticked off from then on, and says how much it was', t => {
    const saved = { version: 1, nextPart: 3, nextProject: 2, nextChange: 1, changes: [], projects: [{ id: 1, name: 'Beds', why: '', by: 'Ada', asker: 'Sam', request: null, at: 1, closedAt: null, team: ['Ada'],
        parts: [{ item: 'wool', count: 9, text: 'gather wool' }, { item: 'oak_log', count: 5, text: 'chop wood' }].map((part, n) => ({ id: n + 1, key: `key-${n}`, place: null, state: 'taken', who: 'Ada', person: false, since: 1, movedAt: 1, had: 0, kept: 0, note: null, left: [], offered: [], askedAt: null, ...part })) }] };
    const items = ['white_wool', 'oak_log'];
    const { lists, join, last } = setup(t);
    lists.restore({ here: structuredClone(saved) });
    const parts = () => last('Ada').projects[0].parts.map(({ text, item, count, state }) => [text, item, count, state]);
    join('Ada', { remembers: true, items });
    assert.deepEqual(parts(), [['gather wool (9 wool)', null, null, 'taken'], ['chop wood', 'oak_log', 5, 'taken']]);
    assert.match(last('Ada').changes.at(-1).text, /#1 gather wool \(9 wool\) is not counted any more: this game has no item "wool"/);
    join('Ada', { remembers: true, items });
    assert.equal(last('Ada').changes.length, 1, 'said once');
    lists.act('Ada', { op: 'done', part: 1 });
    assert.equal(parts()[0][3], 'done');
    // A session loaded while its bots know the game's names, and one that says none.
    lists.restore({ here: structuredClone(saved) });
    assert.equal(lists.views()[0].projects[0].parts[0].item, null);
    const other = setup(t);
    other.lists.restore({ here: structuredClone(saved) });
    other.join('Ada', { remembers: true });
    assert.equal(other.last('Ada').projects[0].parts[0].item, 'wool', 'with no names known, none is doubted');
});
