// SPDX-License-Identifier: CC0-1.0
// Bots that are each after something by themselves: one of them is asked whether it is the same thing and belongs on the
// list, and the others hear when it is there.
import '../../src/agent/bedrock/edition.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { projectCrew } from '../helpers/project_crew.js';
import { LIMITS } from '../../src/mindcraft/projects/board.js';

const ASKED = /nothing is on the shared project list/, THERE = /on the shared project list, for all of you/;
const times = ({ asked }, what) => asked.filter(text => what.test(text)).length;
const kit = { name: 'Diamond kit', parts: [{ what: 'gather wool', item: 'white_wool', count: 9 }, { what: 'find iron', item: 'raw_iron', count: 16 }] };
const CREW = { Ada: {}, Ben: {}, Cal: {} };

test('one of them is asked once, with what each is after, and the others are not', async t => {
    const { crew, pass } = projectCrew(t, CREW);
    crew.Ada.goals.addGoal('Diamond armor', 'For the crew');
    crew.Ben.goals.addGoal('Diamond armor for all');
    await pass(30);
    assert.equal(times(crew.Ada, ASKED), 0, 'they may still be settling in');
    await pass(60);
    assert.deepEqual(['Ada', 'Ben', 'Cal'].map(name => times(crew[name], ASKED)), [1, 0, 0]);
    assert.match(crew.Ada.asked.find(text => ASKED.test(text)), /- you: "Diamond armor: For the crew"\n- Ben: "Diamond armor for all"/);
    await pass(LIMITS.askShare / 1000 + 60);
    assert.equal(times(crew.Ada, ASKED), 1, 'the same goals are asked about once');
    crew.Ben.goals.addGoal('A castle');
    await pass(90);
    assert.equal(times(crew.Ada, ASKED), 2, 'new ones again');
});

test('once it is there, each of the others with a goal of its own is told once', async t => {
    const { crew, pass } = projectCrew(t, CREW);
    crew.Ada.goals.addGoal('Diamond armor');
    crew.Ben.goals.addGoal('Diamond armor for all');
    await pass(90);
    await crew.Ada.use('shareProject', kit);
    await pass(60);
    assert.deepEqual(['Ada', 'Ben', 'Cal'].map(name => times(crew[name], THERE)), [0, 1, 0]);
    assert.match(crew.Ben.asked.find(text => THERE.test(text)), /Ada put "Diamond kit" on the shared/);
});

test('nobody is asked while only one has a goal, or something is on the list, or the other is a helper', async t => {
    const { crew, pass } = projectCrew(t, { Ada: {}, Ben: {}, Hal: { agent_mode: 'helper' } });
    crew.Ada.goals.addGoal('Diamond armor');
    crew.Hal.goals.addGoal('Diamond armor');
    await pass(120);
    assert.equal(times(crew.Ada, ASKED), 0);
    await crew.Ada.use('shareProject', kit, 'Sam');
    crew.Ben.goals.addGoal('A castle');
    await pass(120);
    assert.equal(times(crew.Ada, ASKED) + times(crew.Ben, ASKED), 0);
    assert.equal(times(crew.Ben, THERE), 0, 'what a player asked for is no news of a bot\'s own');
});
