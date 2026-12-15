// SPDX-License-Identifier: CC0-1.0
// Notes said once go only on a result the model reads: an action it asked for, not one run again from idle.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resultReadByModel } from '../src/agent/read_by_model.js';
import { ActionManager } from '../src/agent/action_runtime.js';

test('only an action the model asked for has its result read', () => {
    assert.equal(resultReadByModel('action:collectBlocks', { timeout: 10 }), true);
    assert.equal(resultReadByModel('action:followPlayer', { resume: true }), true, 'the first run of a resumable action');
    assert.equal(resultReadByModel('action:followPlayer', { resume: true, resumed: true }), false, 'run again from idle');
    assert.equal(resultReadByModel('mode:self_defense'), false);
    assert.equal(resultReadByModel('itemGoal:explore'), false);
    assert.equal(resultReadByModel(undefined), false);
});

test('an action run again from idle says so to the action runner', async () => {
    const manager = new ActionManager({ bot: {}, self_prompter: { isActive: () => false } });
    const fn = async () => {};
    Object.assign(manager, { resume_func: fn, resume_name: 'action:followPlayer', resume_timeout: -1 });
    let asked;
    manager.runAction = async (label, run, options) => { asked = { label, run, options }; return { success: true }; };
    await manager.resumeAction();
    assert.equal(asked.label, 'action:followPlayer');
    assert.equal(asked.run, fn);
    assert.equal(resultReadByModel(asked.label, asked.options), false);
});
