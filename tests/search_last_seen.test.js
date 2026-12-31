// SPDX-License-Identifier: CC0-1.0
// A search for a mob that finds none says where the bot last saw some, up to twice as far off as it searched, and doesn't walk there.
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

test('what is remembered goes after what was found, asked for as far as twice the range', async () => {
    const bot = botAlone(), asked = [];
    answer(bot, LAST_SEEN, (kind, within) => { asked.push([kind, within]); return 'But you remember seeing sheep: 4 at 80, 64, 0.'; });
    assert.equal(await skills.goToNearestEntity(bot, 'sheep', 4, 48), false);
    assert.deepEqual(asked, [['sheep', 96]]);
    assert.match(bot.output, /Could not find any sheep in 48 blocks\. But you remember seeing sheep: 4 at 80, 64, 0\./);
});

test('with nothing remembered, or nobody to ask, it only says it found none', async () => {
    for (const known of [() => null, null]) {
        const bot = botAlone();
        answer(bot, LAST_SEEN, known);
        assert.equal(await skills.goToNearestEntity(bot, 'sheep', 4, 48), false);
        assert.match(bot.output, /Could not find any sheep in 48 blocks\.\s*$/);
    }
});
