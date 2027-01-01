// SPDX-License-Identifier: CC0-1.0
// Sheep are told of by the color of their wool, and a search or an attack can name one ("white sheep").
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import minecraftData from 'minecraft-data';
import * as skills from '../src/agent/library/skills.js';
import { isAsked, lookOf, mobAsked, woolAmong, woolCounts } from '../src/agent/library/sheep.js';
import { LAST_KNOWN, LAST_SEEN } from '../src/agent/library/points.js';
import { getCommand } from '../src/agent/commands/index.js';
import { realLegs, targetsOf } from '../src/agent/explore/legs.js';
import { withSearchHint } from '../src/agent/fairplay/commands.js';
import { answer } from './helpers/slots.js';
import { GAME_VERSION } from './helpers/game_version.js';
import { loadGameData } from './helpers/game_data.js';

const registry = minecraftData(GAME_VERSION);
const WOOL = registry.entitiesByName.sheep.metadataKeys.indexOf('wool');
const COLORS = { white: 0, gray: 7, light_gray: 8, red: 14, shorn: 0x10 };
const sheep = (id, color, x) => ({ id, name: 'sheep', type: 'animal', height: 1.3, position: new Vec3(x, 64, 0), metadata: { [WOOL]: COLORS[color] } });

/** A bot with these mobs about, which walks nowhere. */
function botAmong(...mobs) {
    const me = { id: 0, type: 'player', username: 'Bot', name: 'player', position: new Vec3(0, 64, 0), height: 1.8 };
    return { username: 'Bot', registry, entity: me, entities: Object.fromEntries([me, ...mobs].map(mob => [mob.id, mob])), players: {}, output: '',
        inventory: { items: () => [] }, modes: { isOn: () => false, pause() {} },
        nearestEntity(fits) {
            const near = mobs.filter(fits).sort((a, b) => a.position.distanceTo(me.position) - b.position.distanceTo(me.position));
            return near[0] ?? null;
        } };
}

test('sheep can be asked for by color, as a model may write it', () => {
    assert.deepEqual(mobAsked('white sheep'), { kind: 'sheep', wool: 'white' });
    assert.deepEqual(mobAsked('light_gray_sheep'), { kind: 'sheep', wool: 'light_gray' });
    assert.deepEqual(mobAsked('Light Grey Sheep'), { kind: 'sheep', wool: 'light_gray' });
    assert.deepEqual(mobAsked('shorn sheep'), { kind: 'sheep', wool: 'shorn' });
    for (const other of ['sheep', 'cow', 'angry sheep', 'white cow']) assert.deepEqual(mobAsked(other), { kind: other, wool: null });
    const bot = botAmong();
    assert.equal(isAsked(bot, mobAsked('red sheep'), sheep(1, 'red', 2)), true);
    assert.equal(isAsked(bot, mobAsked('red sheep'), sheep(1, 'white', 2)), false);
    assert.equal(isAsked(bot, mobAsked('sheep'), sheep(1, 'white', 2)), true);
    assert.equal(lookOf(bot, sheep(1, 'light_gray', 2)), 'light_gray sheep');
    assert.equal(lookOf(bot, { name: 'cow' }), 'cow');
    assert.equal(woolCounts(woolAmong(bot, [sheep(1, 'gray', 2), sheep(2, 'white', 2), sheep(3, 'white', 2), { name: 'cow' }])), '2 white, 1 gray');
    assert.equal(woolAmong(bot, [{ name: 'cow' }]), null);
});

test('!entities says what color each sheep is', () => {
    const bot = botAmong(sheep(1, 'white', 2), sheep(2, 'gray', 3), sheep(3, 'shorn', 4), ...[5, 6, 7].map(x => sheep(x, 'white', x)), sheep(8, 'red', 8), sheep(9, 'red', 9), sheep(10, 'gray', 10));
    const text = getCommand('!entities').perform({ name: 'Bot', bot });
    assert.match(text, /9 sheep\(s\): id 1 \(white\) at \(2, 64, 0\), 2 away; id 2 \(gray\) at [^;]*; id 3 \(shorn\) at /);
    assert.match(text, /, and 3 more further away \(2 red, 1 gray\)\n/);
});

for (const [name, search, none] of [
    ['!searchForEntity', bot => skills.goToNearestEntity(bot, 'white sheep', 4, 48), 'Could not find any white sheep in 48 blocks\\.'],
    ['!attack', bot => skills.attackNearest(bot, 'white sheep'), 'Could not find any white sheep to attack\\.'],
]) {
    test(`${name} for a sheep of one color passes over the others, and says which there are`, async () => {
        const bot = botAmong(sheep(1, 'gray', 2), sheep(2, 'shorn', 3), { ...sheep(3, 'red', 4), name: 'cow' });
        const asked = [];
        let last = null;
        answer(bot, LAST_KNOWN, (_bot, kind, { fits }) => { asked.push([kind, fits(sheep(8, 'white', 1)), fits(sheep(9, 'gray', 1))]); return Promise.resolve(last); });
        answer(bot, LAST_SEEN, what => { asked.push(what); return 'You remember 2 at 90, 64, 0: 90 blocks east, seen just now.'; });
        assert.equal(await search(bot), false);
        assert.deepEqual(asked, [['sheep', true, false], { mob: 'white sheep' }]);
        assert.match(bot.output, new RegExp(`${none} Other sheep in view: 1 gray, 1 shorn\\. You remember 2 at 90`));
        last = { heard: true, msAgo: 2000, text: 'east, close' };
        assert.equal(await search(bot), false);
        assert.match(bot.output, /in view: 1 gray, 1 shorn\. The last sheep heard was 2 seconds ago: east, close\. You remember/, 'a sound has no color');
        last = { heard: false, msAgo: 2000, x: 9, y: 64, z: 0 };
        bot.output = '';
        assert.equal(await search(bot), false);
        assert.match(bot.output, /The last white sheep seen was 2 seconds ago at 9, 64, 0: 9 blocks east\./);
        assert.equal(withSearchHint(bot.output), bot.output, 'it says where to look, so it needs no hint');
    });
}

test('the shears go to a sheep of the color asked for', async () => {
    await loadGameData();
    const bot = botAmong(sheep(1, 'gray', 2));
    Object.assign(bot.inventory, { slots: [{ name: 'shears', count: 1 }] });
    assert.equal(await skills.useToolOn(bot, 'shears', 'white sheep'), false);
    assert.match(bot.output, /Could not find any white sheep\./);
});

test('exploring can look for a sheep of one color, and says what it found', () => {
    const targets = targetsOf(registry, 'white sheep, cow, blue cow');
    assert.deepEqual(targets, { blocks: [], mobs: ['white_sheep', 'cow'], unknown: ['blue_cow'], all: ['white_sheep', 'cow'] });
    const find = (...mobs) => realLegs(botAmong(...mobs), { targets, movements: () => ({}) }).find();
    assert.equal(find(sheep(1, 'gray', 2)), null);
    assert.deepEqual(find(sheep(1, 'gray', 2), sheep(2, 'white', 5)), { name: 'white sheep', x: 5, y: 64, z: 0 });
});
