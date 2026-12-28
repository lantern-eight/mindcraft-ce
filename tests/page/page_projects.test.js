// SPDX-License-Identifier: CC0-1.0
// The shared projects at the top of the MindServer page (src/mindcraft/public/panels_projects.js): what they show, and
// what a filled-in form asks of the MindServer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { panels, text } from '../helpers/panels.js';

const FILE = 'panels_projects.js';
const part = (id, given = {}) => ({ id, text: `part ${id}`, item: null, count: null, had: 0, place: null, state: 'open', who: null, person: false, note: null, ...given });
const list = (parts, given = {}) => ({ world: 'here', members: ['Ada', 'Ben'], changes: [], projects: [{ id: 1, name: 'Beds', why: 'to sleep', asker: 'Sam', closedAt: null, parts }], ...given });
const drawn = (lists, form = null, error = '') => panels(['projectsHTML', 'projectHTML', 'partHTML', 'partFormHTML', 'newPartsFormHTML', 'projectButton'],
    { projectForm: form, projectError: error, PART_STATES: { open: 'open', taken: '', done: 'done', stuck: 'stuck' } }, FILE).projectsHTML(lists);

test('each part shows its count, its place and who has it, and only what can be done with it', () => {
    const html = drawn([list([part(1, { text: 'gather wool', item: 'white_wool', count: 9, had: 6, state: 'taken', who: 'Ada', place: 'the pen' }), part(2, { state: 'taken', who: 'Sam', person: true }),
        part(3, { state: 'stuck', note: 'no table' }), part(4, { state: 'done', who: 'Ben', item: 'oak_log', count: 16, had: 1 })])]);
    const words = text(html);
    assert.match(words, /Beds for Sam · to sleep · 1 of 4 done/);
    assert.match(words, /#1 gather wool 6 \/ 9 white wool · at the pen Ada Done Free Edit/);
    assert.match(words, /#2 part 2 Sam \(player\)/);
    assert.match(words, /#3 part 3 no table stuck Done Edit/);
    assert.match(words, /#4 part 4 16 oak log done, Ben ✕/, 'what was handed over since is not missing');
    assert.doesNotMatch(words, /undefined|null/);
});

test('what bots and people wrote is never markup', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const html = drawn([list([part(1, { text: evil, note: evil, place: evil, who: evil, state: 'taken' })], { world: evil, changes: [{ text: evil }], members: [evil, 'Ben'] })]);
    assert.doesNotMatch(html, /<img/);
    assert.doesNotMatch(drawn([list([part(1, { text: '"><img>' })])], { world: 'here', project: 1, part: 1 }), /<img/);
});

test('the section is there for two bots, or a list with something on it', () => {
    const { worthShowing } = panels(['worthShowing'], {}, FILE);
    assert.equal(worthShowing([list([part(1)], { members: ['Ada'] }), list([], { projects: [] }), { ...list([]), projects: [], members: ['Ada'] }]).length, 2);
});

test('a line of the form is read as words, or as an amount of an item', () => {
    const { readPartLine } = panels(['readPartLine'], {}, FILE);
    assert.deepEqual(readPartLine('gather wool: 9 white_wool'), { what: 'gather wool', item: 'white_wool', count: 9 });
    assert.deepEqual(readPartLine('24 Oak Log'), { what: 'get oak log', item: 'oak_log', count: 24 });
    assert.deepEqual(readPartLine(' craft the beds '), { what: 'craft the beds' });
    assert.deepEqual(readPartLine('build the 2 towers'), { what: 'build the 2 towers' });
});

test('a form asks only for what was changed in it', () => {
    const { formChanges } = panels(['formChanges', 'readPartLine'], {}, FILE);
    const before = part(4, { text: 'gather wool', item: 'white_wool', count: 9, who: 'Ada', state: 'taken' });
    const form = { text: 'gather wool', item: 'white_wool', count: '9', place: '', who: 'Ada' };
    const asks = given => formChanges('part', { ...form, ...given }, { project: 1, part: 4 }, before);
    assert.deepEqual(asks({}), []);
    assert.deepEqual(asks({ who: 'Ben' }), [{ op: 'give', part: 4, who: 'Ben' }]);
    assert.deepEqual(asks({ who: '' }), [{ op: 'free', part: 4 }]);
    assert.deepEqual(asks({ count: '12' }), [{ op: 'edit', part: 4, changes: { text: 'gather wool', item: 'white_wool', count: 12, place: '' } }]);
    assert.deepEqual(formChanges('parts', { parts: 'dye them\n\n' }, { project: 1, part: null }), [{ op: 'extend', project: 1, parts: [{ what: 'dye them' }] }]);
});

test('changes are sent one after another, and a refusal stops them and is shown', () => {
    const sent = [], errors = [], opened = [];
    const { changeProjects } = panels(['changeProjects'], { projectError: '', openProjectForm: form => opened.push(form), showProjectError: () => errors.push(1),
        socket: { emit: (_event, _world, change, then) => { sent.push(change.op); then(change.op === 'give' ? { error: 'no' } : { success: true }); } } }, FILE);
    changeProjects('here', [{ op: 'edit' }, { op: 'give' }, { op: 'free' }]);
    assert.deepEqual([sent, errors.length, opened.length], [['edit', 'give'], 1, 0]);
    changeProjects('here', [{ op: 'edit' }]);
    assert.deepEqual(opened, [null]);
});
