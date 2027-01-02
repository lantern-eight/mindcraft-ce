// SPDX-License-Identifier: CC0-1.0
// A walk kept off what pricks beside its way (src/agent/fairplay/steer_clear.js), in the real player physics: a lane one block
// wide between cactus, entered round a corner at a sprint while the head still turns.
import test from 'node:test';
import assert from 'node:assert/strict';
import { landedBot } from '../helpers/landed_bot.js';

const ALL = [...Array(16).keys()];
const FLOOR = ALL.flatMap(x => ALL.map(z => [x, z, 69, 'sand']));
const CACTUS = [5, 7, 9, 11].flatMap(x => [6, 8, 10].flatMap(z => [[x, z, 70, 'cactus'], [x, z, 71, 'cactus']]));
// Along the middle row, round the first cactus and on between two rows of it.
const ROUTE = [...[1, 2, 3].map(x => [x, 8]), ...[4, 5, 6, 7, 8, 9, 10, 11, 12].map(x => [x, 7])];

/** Walks the route as the pathfinder does, each tick toward the next cell's middle: every place the body was at. */
async function walk({ x, blocks = CACTUS, route = ROUTE }) {
    const { bot, tick, move } = landedBot({ floor: [...FLOOR, ...blocks], x, speed: 0 });
    bot.entity.position.z = 8.5;
    const ahead = route.map(([cx, cz]) => ({ x: cx + 0.5, z: cz + 0.5 })), places = [];
    for (let i = 0; i < 120 && ahead.length; i++) {
        const { position } = bot.entity;
        if (Math.abs(ahead[0].x - position.x) <= 0.35 && Math.abs(ahead[0].z - position.z) <= 0.35) { ahead.shift(); continue; }
        void bot.look(Math.atan2(position.x - ahead[0].x, position.z - ahead[0].z), 0);
        bot.setControlState('forward', true);
        bot.setControlState('sprint', true);
        tick();
        await move();
        places.push(bot.entity.position.clone());
    }
    return { places, arrived: !ahead.length };
}
/** How far the body was from the nearest of these cells, across: nothing or less when it touched one. */
const clearance = (places, cells) => Math.min(...places.flatMap(p => cells.map(([cx, cz]) => Math.max(cx - p.x - 0.3, p.x - 0.3 - cx - 1, cz - p.z - 0.3, p.z - 0.3 - cz - 1))));

test('a sprint round a corner into a lane between cactus or berry bushes touches none of them', async () => {
    const BUSHES = CACTUS.map(([x, z, y]) => [x, z, y, 'sweet_berry_bush', { age: 3 }]).filter(([, , y]) => y === 70);
    // From a stand a little farther on each time: how far it drifts depends on where its ticks fall.
    for (const blocks of [CACTUS, BUSHES]) for (let x = 0.5; x < 0.8; x += 0.02) {
        const { places, arrived } = await walk({ x, blocks }), left = clearance(places, blocks);
        assert.ok(arrived && left > 0.02, `from ${x.toFixed(2)} past ${blocks[0][3]}: ${left.toFixed(3)} of a block away, ${arrived}`);
    }
});

test('a walk straight at a bush goes on as the walk says: there is no other way', async () => {
    const straight = ALL.slice(1, 13).map(x => [x, 8]), bush = [[6, 8, 70, 'sweet_berry_bush', { age: 3 }]];
    const { places, arrived } = await walk({ x: 0.5, blocks: bush, route: straight });
    assert.ok(arrived);
    assert.ok(places.every(({ z }) => Math.abs(z - 8.5) < 0.01), 'and never to the side');
});
