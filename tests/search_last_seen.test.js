// SPDX-License-Identifier: CC0-1.0
// A search for a mob that finds none says where the bot remembers some, and doesn't walk there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import * as skills from '../src/agent/library/skills.js';
import { LAST_SEEN } from '../src/agent/library/points.js';
import { answer } from './helpers/slots.js';

const botAlone = () => {
    const me = { id: 1, type: 'player', username: 'Andy', position: new Vec3(0, 64, 0) };
    return { username: 'Andy', players: {}, entities: { 1: me }, entity: me, output: '', modes: { isOn: () => false, pause() {} },
        pathfinder: { goto() { assert.fail('it walks nowhere'); } } };
};

test('what is remembered goes after what was found, however far off it is', async () => {
    const bot = botAlone(), asked = [];
    answer(bot, LAST_SEEN, (what, options) => { asked.push([what, options]); return 'You remember 4 at 800, 64, 0.'; });
    assert.equal(await skills.goToNearestEntity(bot, 'sheep', 4, 48), false);
    assert.deepEqual(asked, [[{ mob: 'sheep' }, {}]]);
    assert.match(bot.output, /Could not find any sheep in 48 blocks\. You remember 4 at 800, 64, 0\./);
});

test('with nothing remembered, or nobody to ask, it only says it found none', async () => {
    for (const known of [() => null, null]) {
        const bot = botAlone();
        answer(bot, LAST_SEEN, known);
        assert.equal(await skills.goToNearestEntity(bot, 'sheep', 4, 48), false);
        assert.match(bot.output, /Could not find any sheep in 48 blocks\.\s*$/);
    }
});
