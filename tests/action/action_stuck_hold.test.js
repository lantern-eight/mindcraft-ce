// SPDX-License-Identifier: CC0-1.0
// While a module's walk gets the bot unstuck by itself (a rung of stuck recovery, the climb out of a hollow) it holds
// the action manager's handlesStuck flag, so the unstuck mode and a routed trip's own stuck watch stand aside, and
// gives it back after.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stuckHolder } from '../../src/agent/action/stuck_hold.js';
import { withAction } from '../../src/agent/action_context.js';

const agentWith = (handlesStuck = null) => {
    const bot = {};
    return { bot, actions: { handlesStuck } };
};

test('the flag is held while a rung runs, and what held it before gets it back', () => {
    const trip = { trip: true };
    const agent = agentWith(trip);
    const release = stuckHolder(agent)(agent.bot);
    assert.notEqual(agent.actions.handlesStuck, trip);
    assert.ok(agent.actions.handlesStuck);
    release();
    assert.equal(agent.actions.handlesStuck, trip);
});

test('with nobody holding it before, nobody holds it after', () => {
    const agent = agentWith();
    const release = stuckHolder(agent)(agent.bot);
    assert.ok(agent.actions.handlesStuck);
    release();
    assert.equal(agent.actions.handlesStuck, null);
});

test('an action stopped while the rung ran leaves the flag unheld, not with a trip that has ended', async () => {
    const trip = { trip: true };
    const agent = agentWith(trip);
    const controller = new AbortController();
    await withAction({ bot: agent.bot, signal: controller.signal }, async () => {
        const release = stuckHolder(agent)(agent.bot);
        controller.abort();
        release();
    });
    assert.equal(agent.actions.handlesStuck, null);
});

test('a flag something else took meanwhile is left with it', () => {
    const agent = agentWith();
    const release = stuckHolder(agent)(agent.bot);
    const newer = { newer: true };
    agent.actions.handlesStuck = newer;
    release();
    assert.equal(agent.actions.handlesStuck, newer);
});

test('another bot, or an agent with no action manager, is left alone', () => {
    const agent = agentWith();
    stuckHolder(agent)({})();
    assert.equal(agent.actions.handlesStuck, null);
    const bare = { bot: {} };
    assert.doesNotThrow(() => stuckHolder(bare)(bare.bot)());
});
