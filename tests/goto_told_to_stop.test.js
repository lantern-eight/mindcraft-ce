// SPDX-License-Identifier: CC0-1.0
// Whoever runs a trip stops its walk with the pathfinder's stop: the bot is hurt, or this part of the trip has taken too
// long. The walk is over then. Tried again, or gone on with in hops, it walked a hurt bot on, and ran beside the
// walk that came after it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import minecraftData from 'minecraft-data';
import pf from 'mineflayer-pathfinder';
import { Vec3 } from 'vec3';
import settings from '../settings.js';
import { setSettings } from '../src/agent/settings.js';
import { initBot } from '../src/utils/mcdata.js';
import { goToGoal, goToPosition } from '../src/agent/library/skills.js';
import { LAST_RESORTS } from '../src/agent/library/points.js';
import { answer } from './helpers/slots.js';

const version = '1.21.11';

// A bot that walks and never arrives, until it is stopped or its goal is taken away. A walk it is sent on counts.
function walkingBot() {
    const bot = new EventEmitter();
    const named = (name, message) => Object.assign(new Error(message), { name });
    let end = null;
    Object.assign(bot, {
        registry: minecraftData(version), version, game: { minY: -64 }, output: '', heldItem: null, walks: 0,
        entity: { position: new Vec3(0, 64, 0) },
        modes: { isOn: () => false },
        blockAt: () => null,
        inventory: { items: () => [] },
        pathfinder: {
            goal: null,
            *getPathFromTo() { yield { result: { status: 'success', path: [] } }; },
            setMovements() {},
            bestHarvestTool: () => null,
            stop() { if (!end) return; const over = end; end = null; bot.emit('path_stop'); over(named('PathStopped', 'Path was stopped before it could be completed!')); },
            setGoal(goal) { bot.pathfinder.goal = goal; if (goal === null && end) { const over = end; end = null; over(named('GoalChanged', 'The goal was changed')); } },
            goto(goal) { bot.pathfinder.goal = goal; bot.walks++; return new Promise((resolve, reject) => { end = reject; }); },
        },
    });
    return bot;
}

function loadGameData() {
    setSettings({ ...settings, minecraft_version: version, minecraft_edition: 'java', host: '127.0.0.1', port: 1, auth: 'offline' });
    const loader = initBot('GameData');
    loader.on('error', () => {});
    loader.emit('login');
    loader.end();
}
/** Until the bot has been sent on this many walks, or a few seconds have gone by. */
async function walking(bot, walks = 1) {
    for (let i = 0; i < 600 && bot.walks < walks; i++) await new Promise(resolve => setTimeout(resolve, 5));
}

test('a walk to a far spot that is told to stop ends there, and is not gone on with in hops', async () => {
    loadGameData();
    const bot = walkingBot();
    const walk = goToPosition(bot, 100, 64, 0, 1);
    await walking(bot);
    bot.pathfinder.stop();
    try {
        assert.equal(await Promise.race([walk, walking(bot, 2)]), false, 'the walk is over');
        assert.equal(bot.walks, 1);
        assert.match(bot.output, /Pathfinding stopped: .*stop/);
        assert.equal(bot.listenerCount('path_stop'), 0);
    } finally {
        // One that did go on is ended, for the test to end.
        bot.interrupt_code = true;
        bot.pathfinder.setGoal(null);
    }
});

test('a walk to a far spot that fails for another reason goes on in hops, each marked as one', async () => {
    loadGameData();
    const bot = walkingBot();
    const walk = goToPosition(bot, 100, 64, 0, 1);
    await walking(bot);
    assert.equal(bot.pathfinder.goal.isHop, undefined);
    bot.pathfinder.setGoal(null);
    await walking(bot, 2);
    try {
        assert.equal(bot.pathfinder.goal?.isHop, true);
    } finally {
        bot.pathfinder.stop();
    }
    assert.equal(await walk, false);
});

test('a way of walking that tries again after a walk failed has no walk to make once the bot was told to stop', async () => {
    loadGameData();
    const bot = walkingBot();
    answer(bot, LAST_RESORTS, { walk: async (b, goal, log, go) => { for (;;) { try { await go(); return; } catch (error) { if (error.name === 'PathStopped') throw error; } } } });
    const walk = assert.rejects(goToGoal(bot, new pf.goals.GoalNear(100, 64, 0, 1)), { name: 'PathStopped' });
    await walking(bot);
    bot.pathfinder.setGoal(null);
    await walking(bot, 2);
    // Told so by whoever runs the trip while the walk ends for a reason of its own, it is as over.
    bot.emit('path_stop');
    bot.pathfinder.setGoal(null);
    await walk;
    assert.equal(bot.walks, 2);
});
