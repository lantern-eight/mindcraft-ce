// SPDX-License-Identifier: CC0-1.0
// Exploring round the bend of a tunnel with the bot's real eyes and memory, in a hand-built world: the passage on opens
// just past where a leg ends, and the corner the bot stops against hides all of it but the first step or two.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { createPerception } from '../../src/agent/perception/perception.js';
import { fairQueries, registerFairPlay } from '../../src/agent/fairplay/fair_queries.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';
import { WORLD_QUERIES } from '../../src/agent/library/world_queries.js';
import { createRecorder } from '../../src/agent/memory/recorder.js';
import { RECORDER, STORE, memoryQuestions } from '../../src/agent/memory/handle.js';
import { openMemory } from '../../src/agent/memory/store.js';
import { explore } from '../../src/agent/explore/explorer.js';
import { realLegs } from '../../src/agent/explore/legs.js';
import { answer } from '../helpers/slots.js';
import { fixtureWorld, stubBot, NO_BUDGETS } from '../helpers/fixture_world.js';
import { tempDir } from '../helpers/temp_dir.js';

// A tunnel three wide and two high through rock, north for 30 blocks and then east for 30, seen through a player's
// screen. A walk stops a little short of its goal, as the pathfinder's does within a block of it.
function tunnel(t, { x, z }) {
    const world = fixtureWorld({ min: [-8, -4, -8], max: [40, 16, 40] }).fill('stone', [-6, 0, -6], [38, 6, 38])
        .fill('air', [1, 1, -2], [3, 2, 28]).fill('air', [1, 1, -2], [30, 2, 0]);
    const bot = stubBot(world, { position: [x, 1, z] });
    const policy = resolvePolicy({ fair_play: 'strict' });
    const perception = createPerception({ bot, rules: policy, ...NO_BUDGETS });
    registerFairPlay(bot, { policy, perception });
    answer(bot, WORLD_QUERIES, fairQueries);
    const store = openMemory({ baseDir: tempDir('explore-bend-'), scope: 'world:w1/overworld' });
    const recorder = createRecorder({ bot, memory: store, perception });
    const looking = setInterval(() => recorder.tick({ budgetMs: Infinity }), 5);
    t.after(() => clearInterval(looking));
    Object.assign(bot, {
        interrupt_code: false,
        pathfinder: {
            setMovements() {}, setGoal() {},
            async goto(goal) {
                const from = bot.entity.position, to = new Vec3(goal.x + 0.5, 1, goal.z + 0.5);
                const short = to.plus(from.minus(to).normalize().scaled(0.95));
                const at = bot.blockAt(short)?.name === 'air' ? short : to;
                bot.moveTo(at.x, 1, at.z);
                await bot.lookAt(at.plus(to.minus(from)).offset(0, 1.62, 0));
            },
        },
    });
    const handle = { [STORE]: store, [RECORDER]: recorder };
    return { bot, legs: realLegs(bot, { memory: memoryQuestions(handle), movements: () => ({}) }) };
}

for (const from of [{ x: 2.5, z: 23.3 }, { x: 2.5, z: 23.7 }, { x: 3.3, z: 27.5 }])
    test(`from ${from.x}, ${from.z} in a tunnel that bends east, told east, the bot goes round the bend to its end`, async t => {
        const { bot, legs } = tunnel(t, from);
        const { status, text } = await explore({ legs, direction: 0, distance: 96 });
        assert.ok(bot.entity.position.x > 25, text);
        assert.equal(status, 'blocked', 'and says that it can go no farther');
    });
