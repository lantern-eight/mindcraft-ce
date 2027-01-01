// SPDX-License-Identifier: CC0-1.0
// A search for a mob that finds none turns to where one was last seen or heard, says where that was and where the bot
// remembers some, and doesn't walk there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import * as skills from '../src/agent/library/skills.js';
import { LAST_KNOWN, LAST_SEEN } from '../src/agent/library/points.js';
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

const SEARCHES = [
    ['goToNearestEntity', bot => skills.goToNearestEntity(bot, 'sheep', 4, 48), 'Could not find any sheep in 48 blocks\\.'],
    ['attackNearest', bot => skills.attackNearest(bot, 'sheep'), 'Could not find any sheep to attack\\.'],
];

for (const [name, search, none] of SEARCHES) {
    test(`${name} turns to where one was last seen or heard, and says so when it isn't there`, async () => {
        const bot = botAlone(), asked = [];
        answer(bot, LAST_SEEN, (_what, { note }) => { note?.({ x: 800, y: 64, z: 0 }); return 'You remember 4 at 800, 64, 0.'; });
        let last = { heard: true, msAgo: 4300, text: 'east, close' };
        answer(bot, LAST_KNOWN, (_bot, kind, { found }) => { asked.push([kind, found()]); return Promise.resolve(last); });
        assert.equal(await search(bot), false);
        assert.deepEqual(asked, [['sheep', false]]);
        assert.match(bot.output, new RegExp(`${none} The last sheep heard was 4 seconds ago: east, close\\. You remember 4 at 800, 64, 0\\.`));
        last = { heard: false, msAgo: 400, x: -6.5, y: 64.2, z: 0.5 };
        assert.equal(await search(bot), false);
        assert.match(bot.output, new RegExp(`${none} The last sheep seen was 1 second ago at -7, 64, 0: 7 blocks west\\. You remember 4 at 800, 64, 0\\.\\s*$`));
        last = { heard: false, msAgo: 9000, x: 790.5, y: 64, z: 3.5 };
        assert.equal(await search(bot), false);
        assert.match(bot.output, new RegExp(`${none} You remember 4 at 800, 64, 0\\.\\s*$`), 'one of those it remembers is told with them');
        last = null;
        assert.equal(await search(bot), false);
        assert.match(bot.output, new RegExp(`${none} You remember 4 at 800, 64, 0\\.\\s*$`));
    });
}
