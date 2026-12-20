// SPDX-License-Identifier: CC0-1.0
// goToGoal ends a walk the pathfinder gives as stuck four times in one spot. With a module's way of walking (the LAST_RESORTS slot) that
// deals with getting stuck (stuck recovery: look round, back out, try another way), that way decides when the walk
// gives up: counted in both places, the walk was ended by goToGoal's count right after the recovery's first try.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import minecraftData from 'minecraft-data';
import { Vec3 } from 'vec3';
import settings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { initBot } from '../../src/utils/mcdata.js';
import { goToPosition } from '../../src/agent/library/skills.js';
import { LAST_RESORTS } from '../../src/agent/library/points.js';
import { answer } from '../helpers/slots.js';
import { walkHandlesStuck } from '../../src/agent/library/last_resort.js';
import { installStuckRecovery } from '../../src/agent/recovery/install.js';

const version = '1.21.11';
const registry = minecraftData(version);

function loadGameData() {
    setSettings({ ...settings, minecraft_version: version, minecraft_edition: 'java', host: '127.0.0.1', port: 1, auth: 'offline' });
    const loader = initBot('GameData');
    loader.on('error', () => {});
    loader.emit('login');
    loader.end();
}

// A bot whose first walk is given as stuck four times in one spot and then ends, and whose second is given as stuck
// once more before it arrives, unless its goal is taken away first.
function stickingBot() {
    const bot = new EventEmitter();
    let walks = 0, reject = null;
    Object.assign(bot, {
        registry, version, game: { minY: -64 }, output: '', heldItem: null,
        entity: { position: new Vec3(0, 64, 0) },
        modes: { isOn: () => false },
        blockAt: () => null,
        inventory: { items: () => [] },
        pathfinder: {
            goal: null,
            *getPathFromTo() { yield { result: { status: 'success', path: [] } }; },
            setMovements() {},
            bestHarvestTool: () => null,
            stop() {},
            setGoal(goal) {
                bot.pathfinder.goal = goal;
                if (goal === null && reject) { const r = reject; reject = null; r(Object.assign(new Error('The goal was changed'), { name: 'GoalChanged' })); }
            },
            goto(goal) {
                bot.pathfinder.goal = goal;
                const walk = ++walks;
                return new Promise((resolve, fail) => {
                    reject = fail;
                    setImmediate(() => {
                        for (let i = 0; i < (walk === 1 ? 4 : 1) && reject; i++) bot.emit('path_reset', 'stuck');
                        setTimeout(() => {
                            if (!reject) return;
                            reject = null;
                            if (walk === 1) return fail(new Error('stuck'));
                            bot.entity.position = new Vec3(5, 64, 0);
                            resolve();
                        }, 50);
                    });
                });
            },
        },
    });
    return bot;
}

test('a module\'s walk that deals with getting stuck is not ended by goToGoal\'s own count', async () => {
    loadGameData();
    let tries = 0;
    // As stuck recovery does: a walk that sticks is tried again after something else.
    const bot = stickingBot();
    answer(bot, LAST_RESORTS, { walk: async (bot, goal, log, go) => { tries++; try { await go(); } catch { tries++; await go(); } } });
    assert.equal(await goToPosition(bot, 5, 64, 0, 1), true, bot.output);
    assert.equal(tries, 2);
    assert.doesNotMatch(bot.output, /Got stuck/);
});

test('with no module\'s walk, four stuck resets in one spot end the walk', async () => {
    loadGameData();
    const bot = stickingBot();
    assert.equal(await goToPosition(bot, 5, 64, 0, 1), false);
    assert.match(bot.output, /Got stuck at/);
});

test('the count asks each bot\'s own walk: stuck recovery on one bot leaves another bot\'s count standing', () => {
    const recovering = { bot: stickingBot(), name: 'A' }, plain = { bot: stickingBot(), name: 'B' };
    installStuckRecovery(recovering, { config: { stuck_recovery: true } });
    assert.equal(walkHandlesStuck(recovering.bot), true);
    assert.equal(walkHandlesStuck(plain.bot), false);
    assert.equal(walkHandlesStuck(undefined), false, 'asked with no bot, nothing deals with it');
});
