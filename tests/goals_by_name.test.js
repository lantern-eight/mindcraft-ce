// Which goal a name stands for, when a goal is set again under the name of one that is done.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Goals } from '../src/agent/goals/goals.js';

const bagOf = (...items) => ({ inventory: { items: () => items } });

test('a goal set again under the name of a finished one is the one that is completed', () => {
    const goals = new Goals();
    const first = goals.addGoal('iron', 'the first time');
    goals.complete('iron', bagOf());
    const second = goals.addGoal('iron', 'once more', 1, [], { item: 'iron_ingot', count: 3 });
    assert.notEqual(second, first);
    assert.throws(() => goals.complete('iron', bagOf()), /needs 3 iron_ingot/, 'its own target is what is checked');
    assert.equal(goals.complete('iron', bagOf({ name: 'iron_ingot', count: 3 })), second);
    assert.deepEqual(goals.active(), []);
});

test('setting an open goal again does not add another', () => {
    const goals = new Goals();
    goals.addGoal('iron');
    goals.complete('iron', bagOf());
    const second = goals.addGoal('iron');
    assert.equal(goals.addGoal('iron'), second);
    assert.equal(goals.listGoals().length, 2);
});

test('with none open the name stands for the latest, and an id for its own goal', () => {
    const goals = new Goals();
    const first = goals.addGoal('iron');
    goals.complete('iron', bagOf());
    const second = goals.addGoal('iron');
    goals.complete('iron', bagOf());
    assert.equal(goals.getGoal('iron'), second);
    assert.equal(goals.getGoal(first.id), first);
    assert.equal(goals.getGoal('gold'), undefined);
});

test('a name that no goal has is answered with the goal it is a step of, or the goals there are', () => {
    const goals = new Goals();
    const ask = name => { try { goals.complete(name, bagOf()); } catch (error) { return error.message; } return null; };
    assert.equal(ask('iron'), 'Unknown goal: iron. You have no open goal.');
    goals.addGoal('settle in', 'a home before night', 1, [{ description: 'Get a bed: 3 wool and 3 planks', completed: false }, { description: 'Dig in', completed: false }]);
    goals.addGoal('iron tools');
    goals.addGoal('wood');
    goals.complete('wood', bagOf());
    for (const step of ['Get a bed', 'get a bed: 3 wool and 3 planks', 'Dig in for the night'])
        assert.equal(ask(step), `Unknown goal: ${step}. It is a step of the goal "settle in".`);
    assert.equal(ask('iron'), 'Unknown goal: iron. Your open goals: "settle in", "iron tools".');
    assert.match(ask(''), /Your open goals/);
});
