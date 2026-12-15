// SPDX-License-Identifier: CC0-1.0
// NPC goals as a module (src/agent/npc/): on for a profile that has `npc`, its blueprints read once the bot is in
// the world, and the bot going idle reaching the controller only while the module is on the agent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { kernelOf, runAlone } from '../../src/agent/framework/index.js';
import { npcGoals } from '../../src/agent/npc/index.js';
import { npcOf } from '../../src/agent/npc/points.js';
import { NPCContoller } from '../../src/agent/npc/controller.js';

/** An agent whose bot stands in the world, with the profile given. */
function agentWith(profile) {
    const bot = Object.assign(new EventEmitter(), { entity: { position: { x: 0, y: 64, z: 0 } } });
    return { name: 'Andy', bot, prompter: { profile }, isIdle: () => true, actions: { resume_func: null } };
}

test('the module is on for a profile with NPC goals, and off for one without', () => {
    assert.equal(npcGoals.enabled({}, { npc: { goals: ['wooden_pickaxe'] } }), true);
    assert.equal(npcGoals.enabled({}, { npc: {} }), true, 'an npc with nothing in it yet');
    assert.equal(npcGoals.enabled({}, {}), false);
    const without = agentWith({});
    assert.equal(runAlone(npcGoals, without), null);
    assert.equal(npcOf(without), null, 'and nothing answers for its NPC');
});

test('set up, it makes the controller from the profile, reads the blueprints in the world, and hears the bot go idle', t => {
    const agent = agentWith({ npc: { goals: ['wooden_pickaxe'] } });
    const npc = runAlone(npcGoals, agent);
    t.after(() => kernelOf(agent)?.dispose());
    assert.ok(npc instanceof NPCContoller);
    assert.equal(npcOf(agent), npc);
    assert.deepEqual(npc.data.goals.map(goal => goal.name), ['wooden_pickaxe']);
    assert.ok(Object.keys(npc.constructions).length > 0, 'the blueprints are read once the bot stands in the world');
    let idles = 0;
    npc.onIdle = async () => { idles++; };
    agent.bot.emit('idle');
    assert.equal(idles, 1);
    kernelOf(agent).remove('npc_goals');
    agent.bot.emit('idle');
    assert.equal(idles, 1, 'taken off, the bot going idle no longer reaches it');
    assert.equal(npcOf(agent), null);
});
