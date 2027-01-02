// SPDX-License-Identifier: CC0-1.0
// Looking around through a player's screen: which ways the bot has looked lately, from where; turning to the
// rest; looking round before a search gives up or walks off to a far find; and the model's !lookAround.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { watchLooks, lookAround, lookBeforeSearching, lookAroundCommand, lookUpAround, stalestHeading, turnToLast } from '../../src/agent/perception/look_around.js';
import { screenOf } from '../../src/agent/perception/sight.js';
import { lookBeforeSearch } from '../../src/agent/library/search_look.js';
import { SEARCH_LOOK } from '../../src/agent/library/points.js';
import { answer } from '../helpers/slots.js';

function looker({ narrow = true, takeIn } = {}) {
    let t = 1_000_000;
    const now = () => t;
    const bot = new EventEmitter();
    const turns = [];
    Object.assign(bot, {
        entity: { position: new Vec3(0.5, 64, 0.5), yaw: 0, pitch: 0 },
        look: async (yaw, pitch) => { bot.entity.yaw = yaw; bot.entity.pitch = pitch; turns.push(yaw); t += 300; },
    });
    const looks = watchLooks(bot, { getScreen: () => (narrow ? screenOf(bot.entity.yaw, bot.entity.pitch, 70) : null), takeIn, now });
    return { bot, looks, turns, advance: ms => { t += ms; } };
}
const quick = { holdMs: 0 };

test('turning round takes a few looks, and then every way is fresh from here', async () => {
    const { bot, looks, turns } = looker();
    looks.note();
    assert.equal(looks.unseen().length, 5, 'facing north, three of eight headings are on screen');
    const n = await lookAround(bot, quick);
    assert.ok(n >= 2 && n <= 4, `${n} looks`);
    assert.equal(looks.unseen().length, 0);
    assert.equal(await lookAround(bot, quick), 0, 'nothing left to look at');
    assert.equal(turns.length, n);
});

test('each look is held until world memory has taken it in', async () => {
    const taken = [];
    const { bot } = looker({ takeIn: async () => { const yaw = bot.entity.yaw; await new Promise(resolve => setTimeout(resolve, 30)); taken.push([yaw, bot.entity.yaw]); } });
    const looks = await lookAround(bot, { ...quick, each: () => assert.equal(taken.at(-1)?.[0], bot.entity.yaw) });
    assert.equal(taken.length, looks);
    assert.ok(taken.every(([from, to]) => from === to), 'it turned on only when that was done');
});

test('looking up all round goes over every way afresh, level and then up', async () => {
    const { bot, turns } = looker();
    const pitches = [], { look } = bot;
    bot.look = (yaw, pitch) => { pitches.push(pitch); return look(yaw, pitch); };
    await lookAround(bot, quick);
    const before = turns.length;
    await lookUpAround(bot, quick);
    const after = pitches.slice(before), up = after.filter(pitch => pitch > 0.4).length;
    assert.ok(up >= 3 && after.length - up >= 2, `level and up, though every way was looked at a moment ago: ${after}`);
    assert.ok(after.slice(-up).every(pitch => pitch > 0.4), 'level first');
    const { bot: seer, turns: none } = looker({ narrow: false });
    assert.equal(await lookUpAround(seer, quick), 0);
    assert.deepEqual(none, [], 'seeing all around, there is nothing to turn for');
});

test('a look counts from about where it was made, and for a while', async () => {
    const { bot, looks, advance } = looker();
    await lookAround(bot, quick);
    bot.entity.position = new Vec3(10.5, 64, 0.5);
    assert.ok(looks.unseen().length >= 5, 'ten blocks on, the ways behind are unseen again');
    bot.entity.position = new Vec3(0.5, 64, 0.5);
    assert.equal(looks.unseen().length, 0);
    advance(60_000);
    assert.ok(looks.unseen().length >= 5, 'a minute later, they are stale');
    const stalest = stalestHeading(bot);
    assert.ok(stalest && Number.isFinite(stalest.yaw));
});

test('seeing all around, there is nothing to turn for', async () => {
    const { bot, looks, turns } = looker({ narrow: false });
    assert.deepEqual(looks.unseen(), []);
    assert.equal(await lookAround(bot, quick), 0);
    assert.equal(await lookAroundCommand(bot), 'You see all around you already.');
    assert.deepEqual(turns, []);
});

test('a search looks round first when it found nothing, or only something far; not for a find at its feet', async () => {
    const { bot, turns } = looker();
    assert.equal(await lookBeforeSearching(bot, { x: 1, y: 64, z: 1 }), false, 'a find within a step or two');
    assert.equal(turns.length, 0);
    assert.equal(await lookBeforeSearching(bot, { x: 20, y: 64, z: 0 }), true, 'a far find: something nearer may be behind');
    const after = turns.length;
    assert.equal(await lookBeforeSearching(bot, null), false, 'already looked every way from here');
    assert.equal(turns.length, after);

    // Through the hook the skills call: nothing installed, nothing happens; installed, fair play's answer.
    const other = looker();
    assert.equal(await lookBeforeSearch(other.bot, null), false);
    answer(other.bot, SEARCH_LOOK, lookBeforeSearching);
    assert.equal(await lookBeforeSearch(other.bot, null), true);
    answer(other.bot, SEARCH_LOOK, null);
});

test('a search for a mob turns to where one was last seen or heard, the freshest first, until it sees one', async () => {
    const { bot } = looker(), looked = [];
    bot.lookAt = ({ x, y, z }) => { looked.push([x, y, z]); return Promise.resolve(); };
    const places = [9, -9, 20, 30].map(x => ({ x, y: 60, z: 0, told: { heard: true, msAgo: 2000, text: `from ${x}` } }));
    const asked = [];
    const perception = { lastKnown: (...about) => { asked.push(about); return places; } };
    const fits = () => true;
    assert.deepEqual(await turnToLast(bot, perception, 'sheep', { fits, found: () => looked.length === 2, ...quick }), places[0].told);
    assert.deepEqual(asked, [['sheep', fits]]);
    assert.deepEqual(looked, [[9, 60.5, 0], [-9, 60.5, 0]], 'level or not, to the spot itself');
    looked.length = 0;
    await turnToLast(bot, perception, 'sheep', quick);
    assert.equal(looked.length, 3, 'a few places at most');
    looked.length = 0;
    bot.interrupt_code = true;
    await turnToLast(bot, perception, 'sheep', quick);
    assert.equal(looked.length, 0);
    assert.equal(await turnToLast(bot, { lastKnown: () => [] }, 'sheep', quick), null);
    assert.equal(await turnToLast(bot, null, 'sheep', quick), null, 'before the first spawn');
    const { bot: seer } = looker({ narrow: false });
    seer.lookAt = () => assert.fail('seeing all around, there is nothing to turn for');
    assert.deepEqual(await turnToLast(seer, perception, 'sheep', quick), places[0].told);
});

test('!lookAround looks every way afresh, even right after a look round', async () => {
    const { bot, turns } = looker();
    await lookAround(bot, quick);
    const before = turns.length;
    const said = await lookAroundCommand(bot);
    assert.equal(said, 'Looked around.', 'with nobody to take in what is on screen');
    assert.ok(turns.length > before);
});
