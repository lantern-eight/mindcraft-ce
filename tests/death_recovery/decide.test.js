// SPDX-License-Identifier: CC0-1.0
// Whether the bot goes back for what it dropped, and what the Brain is told of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { advice, decide, inWords, itemsInWords, lostItems, onFoot, worthTheWay } from '../../src/agent/death_recovery/decide.js';
import { mobIn } from '../../src/agent/death_recovery/killer.js';

const NOW = 10_000_000;
const died = (more = {}) => ({ at: NOW - 10_000, spot: { x: 30, y: 64, z: 0 }, dimension: 'overworld', mob: null, lost: { iron_pickaxe: 1 }, ...more });
const ask = (death, more = {}) => decide({ death, others: [death], now: NOW, here: { x: 0, y: 64, z: 0 }, dimension: 'overworld', night: false, emptyHanded: true, ...more });

test('by day, with the drops near, it goes back, and says how long the walk takes and how long is left', () => {
    const answer = ask(died({ mob: 'zombie' }));
    assert.equal(answer.go, true);
    assert.equal(answer.why, 'It is 30 blocks away, about 20 s on foot, and lies there for 4 min 50 s more, so there is time.');
    assert.equal(onFoot(114), 'about 1 min 10 s on foot');
    assert.equal(onFoot(2), 'about 10 s on foot');
});

test('it does not go back for nothing, into another dimension, or for what will be gone', () => {
    assert.match(ask(died({ lost: {} })).why, /^Nothing was dropped/);
    assert.equal(ask(died({ dimension: 'the_nether' })).why, 'It lies there for 4 min 50 s more, and you are in another dimension (overworld).');
    assert.match(ask(died({ at: NOW - 301_000 })).why, /^It is gone by now/);
    assert.match(ask(died({ at: NOW - 301_000, dimension: 'the_nether' })).why, /^It is gone by now/);
    // 30 blocks take 19 s; with half a minute to spare that needs 49 s.
    assert.equal(ask(died({ at: NOW - 250_000 })).go, true, '50 s left');
    assert.match(ask(died({ at: NOW - 255_000 })).why, /30 blocks away, about 20 s on foot, and gone in 45 s, before you could be there/);
    assert.match(ask(died({ spot: { x: 900, y: 64, z: 0 } })).why, /900 blocks away, about 9 min 20 s on foot, and gone in/);
    assert.equal(ask(died({ spot: { x: 400, y: 64, z: 0 } })).go, true);
});

test('at night it does not go back to a mob, nor anywhere with empty hands, and says what speaks against it', () => {
    const armed = ask(died({ mob: 'zombie' }), { night: true, emptyHanded: false });
    assert.equal(armed.go, false);
    assert.equal(armed.why, 'It is 30 blocks away, about 20 s on foot, and lies there for 4 min 50 s more. It is night, and you died there to a mob (zombie).');
    assert.match(ask(died(), { night: true }).why, /more\. It is night, and you carry nothing to fight with\.$/);
    assert.match(ask(died({ mob: 'zombie' }), { night: true }).why, /more\. It is night, you died there to a mob \(zombie\), and you carry nothing to fight with\.$/);
    assert.equal(ask(died(), { night: true, emptyHanded: false }).go, true, 'a fall, and it is armed');
});

test('it does not go back where it died twice, or when it died before it got there', () => {
    const before = died({ at: NOW - 400_000, spot: { x: 38, y: 60, z: 4 } });
    assert.match(ask(died(), { others: [before, died()] }).why, /more\. You have died there twice within 10 minutes\.$/);
    assert.equal(ask(died(), { others: [{ ...before, at: NOW - 700_000 }] }).go, true, 'long ago');
    assert.equal(ask(died(), { others: [{ ...before, spot: { x: 60, y: 64, z: 0 } }] }).go, true, 'somewhere else');
    assert.equal(ask(died(), { others: [{ ...before, dimension: 'the_nether' }] }).go, true);
    assert.match(ask(died(), { diedGoingBack: true }).why, /more\. You died there on your way back to what you had lost before\.$/);
});

test('what a death took is what was in the bag and is not any more', () => {
    assert.deepEqual(lostItems({ dirt: 10, bread: 3, shield: 1 }, { dirt: 4, bread: 3 }), { dirt: 6, shield: 1 });
    assert.deepEqual(lostItems({ dirt: 10 }, { dirt: 10 }), {}, 'a world that keeps it');
});

test('the words name what was lost, dearest first, where, and what fetching it takes, and give no order', () => {
    const lost = { dirt: 64, bread: 3, diamond: 2, iron_pickaxe: 1 };
    assert.equal(itemsInWords(lost), '2 diamond, 1 iron_pickaxe, 64 dirt, 3 bread');
    const many = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`thing_${i}`, 1]));
    assert.match(itemsInWords(many), /and 3 more kinds of things$/);
    const death = died({ lost, spot: { x: -30.5, y: 64, z: 2.2 } });
    const yes = advice(death, ask(death), { now: 'It is day.' });
    assert.match(yes, /What you lost: 2 diamond.*It was dropped at -31, 64, 2 \(overworld\)\.\nIt is 31 blocks away, about 20 s on foot, and lies there for 4 min 50 s more, so there is time\.\nIt is day\.$/);
    assert.match(advice(death, ask(death, { night: true })), /more\. It is night, and you carry nothing to fight with\.$/);
    assert.match(advice(died({ lost: {} }), ask(died({ lost: {} }))), /^Nothing was dropped: your bag was empty, or this world keeps what you carry\.$/);
    const missed = advice(death, ask(death), { missedBed: { bed: { x: 5, y: 64, z: 5 }, at: { x: 100.5, y: 70, z: -3.5 } } });
    assert.match(missed, /You did not come back at your bed at 5, 64, 5, but at 100, 70, -4/);
    assert.equal(inWords(160_000), '2 min 40 s');
    assert.equal(inWords(59_600), '1 min');
});

test('a pile with nothing in it but what lies about everywhere is not one to drop everything for', () => {
    assert.equal(worthTheWay({ dirt: 64, oak_leaves: 3, leaf_litter: 2, feather: 1, oak_log: 12, cobblestone: 90, wheat_seeds: 4, red_tulip: 1 }), false);
    for (const name of ['bread', 'white_wool', 'coal', 'raw_iron', 'wooden_pickaxe', 'white_bed', 'bed', 'a_thing_of_a_newer_version']) assert.equal(worthTheWay({ dirt: 64, [name]: 1 }), true, name);
    const death = died({ lost: { dirt: 20, feather: 1 } });
    assert.match(advice(death, ask(death)), /\nIt is 30 blocks away, .*so there is time\. Nothing in it is hard to get again\.$/);
});

test('the mob in a death message is found on both editions, and nobody else is taken for one', () => {
    const mobs = new Set(['zombie', 'skeleton', 'cave_spider', 'creeper', 'enderman']);
    const mob = text => mobIn(text, name => mobs.has(name));
    assert.equal(mob('Bob was slain by Zombie'), 'zombie');
    assert.equal(mob('Bob was slain by %entity.zombie.name'), 'zombie');
    assert.equal(mob('Bob was shot by Skeleton using Bow'), 'skeleton');
    assert.equal(mob('Bob was slain by Cave Spider'), 'cave spider');
    assert.equal(mob('Bob was blown up by %entity.creeper.name'), 'creeper');
    assert.equal(mob('Bob hit the ground too hard while trying to escape Enderman'), 'enderman');
    assert.equal(mob('Bob hit the ground too hard'), null);
    assert.equal(mob('Bob was slain by Steve'), null);
    assert.equal(mob('Bob drowned'), null);
});
