// SPDX-License-Identifier: CC0-1.0
// Going to a player by the locator bar: until they are in view, and no longer than they are on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seek } from '../../src/agent/locator/seek.js';

const SAM = { username: 'Sam' };

/** A bot at 0, 64, 0 whose walks end where they were sent, `step` at a time. `mark` and `view` go by where it is. */
function walker({ mark, view = () => false, step = Infinity, stopAt = Infinity }) {
    const bot = { at: { x: 0, y: 64, z: 0 }, walks: [], looks: [], said: [] };
    const done = seek('Sam', {
        mark: () => mark(bot), inView: () => (view(bot) ? SAM : null), here: () => bot.at,
        walk: (to, close) => {
            bot.walks.push({ ...to, close });
            const flat = Math.hypot(to.x - bot.at.x, to.z - bot.at.z), part = flat ? Math.min(1, step / flat) : 1;
            bot.at = { x: bot.at.x + (to.x - bot.at.x) * part, y: to.y ?? bot.at.y, z: bot.at.z + (to.z - bot.at.z) * part };
            return Promise.resolve();
        },
        halt() {}, look: arrow => { bot.looks.push(arrow); return Promise.resolve(); },
        stopped: () => bot.walks.length >= stopAt, say: text => bot.said.push(text),
    });
    return { bot, done };
}
const at = (x, y, z) => ({ name: 'Sam', x, y, z });

test('across the ground first, then toward their height, until they are in view', async () => {
    const { bot, done } = walker({ mark: () => at(100, 20, 0), view: b => b.at.y < 25 });
    assert.equal(await done, SAM);
    assert.equal(bot.walks[0].y, null, 'their height does not matter from afar');
    assert.equal(bot.walks.at(-1).y, 20);
    assert.ok(bot.looks.includes('below'), 'and it looks down when beside them');
    assert.match(bot.said[0], /shows them east, within 180 blocks: going that way/);
    assert.doesNotMatch(bot.said.join(' '), /\b(100|20)\b/, 'no position is told');
});

test('the bar is read again on the way: a player who moves is followed', async () => {
    const { bot, done } = walker({ step: 60, mark: b => (b.walks.length < 1 ? at(0, 64, 200) : at(200, 64, 60)), view: b => b.at.x > 150 });
    assert.equal(await done, SAM);
    assert.equal(bot.walks[1].x, 200);
});

test('one who leaves the bar is not gone after', async () => {
    const { bot, done } = walker({ step: 50, mark: b => (b.walks.length < 2 ? at(300, 64, 0) : null) });
    assert.equal(await done, null);
    assert.equal(bot.walks.length, 2);
    assert.match(bot.said.at(-1), /no longer on the locator bar/);
});

test('one on neither the bar nor in view is said to be on neither', async () => {
    const { bot, done } = walker({ mark: () => null });
    assert.equal(await done, null);
    assert.deepEqual(bot.walks, []);
    assert.match(bot.said[0], /not on the locator bar, and no name tag/);
});

test('one so far off that only the way is known: a stretch that way, and another look at the bar', async () => {
    const { bot, done } = walker({ mark: b => (b.at.z < 300 ? { name: 'Sam', heading: 0 } : at(0, 64, 400)), view: b => b.at.z > 380 });
    assert.equal(await done, SAM);
    assert.deepEqual(bot.walks.slice(0, 2).map(walk => Math.round(walk.z)), [128, 256]);
});

test('with no way any nearer it stops, and says where the bar shows them', async () => {
    const { bot, done } = walker({ step: 0, mark: () => at(4, 100, 0) });
    bot.at.y = 64;
    // Its walks bring it nowhere.
    Object.defineProperty(bot, 'at', { get: () => ({ x: 0, y: 64, z: 0 }), set() {} });
    assert.equal(await done, null);
    assert.equal(bot.walks.length, 3);
    assert.ok(bot.looks.includes('above'));
    assert.match(bot.said.at(-1), /Could not get to Sam: the locator bar shows them .*above you.* no way that gets any nearer/);
});

test('stopped, it goes no further and says nothing more', async () => {
    const { bot, done } = walker({ step: 10, stopAt: 1, mark: () => at(500, 64, 0) });
    assert.equal(await done, null);
    assert.equal(bot.walks.length, 1);
    assert.equal(bot.said.length, 1);
});
