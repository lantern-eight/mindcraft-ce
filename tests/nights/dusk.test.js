// SPDX-License-Identifier: CC0-1.0
// When the night is brought up to the Brain, and when the bot sees to it by itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDusk, DECIDE_MS, duskNews } from '../../src/agent/nights/dusk.js';

const view = (more = {}) => ({ time: 12100, plays: true, open: true, danger: false, forPlayer: false, company: false, asks: true, ...more });
const clocked = () => { const clock = { t: 1_000_000 }; return { clock, dusk: createDusk({ now: () => clock.t }) }; };

test('the Brain is told once a night, and only in the open', () => {
    const { clock, dusk } = clocked();
    assert.equal(dusk.due(view({ time: 6000 })), null, 'by day');
    assert.equal(dusk.due(view({ open: false })), null, 'under a roof');
    assert.equal(dusk.due(view({ plays: false })), null, 'creative, peaceful, another dimension');
    assert.equal(dusk.due(view()), 'tell');
    clock.t += 1000;
    assert.equal(dusk.due(view()), null);
    dusk.decided();
    assert.equal(dusk.due(view({ time: 6000 })), null);
    assert.equal(dusk.due(view()), 'tell', 'the next night');
});

test('half a minute with nothing decided, and the bot sees to it, once it is dark', () => {
    const { clock, dusk } = clocked();
    dusk.due(view());
    clock.t += DECIDE_MS - 1;
    assert.equal(dusk.due(view({ time: 12600 })), null);
    clock.t += 2;
    assert.equal(dusk.due(view({ time: 12300 })), null, 'not before dark');
    assert.equal(dusk.due(view({ time: 12600 })), 'act');
    dusk.tried();
    assert.equal(dusk.due(view({ time: 12620 })), null, 'not over and over');
    clock.t += 46_000;
    assert.equal(dusk.due(view({ time: 13600 })), 'act');
    // One a mob cut short is taken up again as soon as that is over.
    dusk.tried({ cutShort: true });
    clock.t += 2001;
    assert.equal(dusk.due(view({ time: 13700 })), 'act');
});

test('what was decided stands, and a player\'s job, company, or what the bot is at by itself is left alone unless there is danger', () => {
    const { clock, dusk } = clocked();
    dusk.due(view());
    clock.t += 1000;
    dusk.decided();
    clock.t += DECIDE_MS;
    assert.equal(dusk.due(view({ time: 13000 })), null, 'the Brain chose');

    for (const reason of ['forPlayer', 'company', 'atSomething']) {
        const next = clocked();
        next.dusk.due(view({ [reason]: true }));
        next.clock.t += DECIDE_MS + 1;
        assert.equal(next.dusk.due(view({ time: 13000, [reason]: true })), null, reason);
        assert.equal(next.dusk.due(view({ time: 13000, [reason]: true, danger: true })), 'act', `${reason}, in danger`);
    }
});

test('with no Brain to tell, the bot sees to it by itself', () => {
    const { clock, dusk } = clocked();
    assert.equal(dusk.due(view({ asks: false })), null);
    clock.t += DECIDE_MS + 1;
    assert.equal(dusk.due(view({ asks: false, time: 13000 })), 'act');
});

test('back from a death at night with nothing it acts at once, each time, until it is safe', () => {
    const { clock, dusk } = clocked();
    dusk.due(view({ time: 18000 }));
    dusk.decided();
    dusk.cameBackBare();
    assert.equal(dusk.due(view({ time: 18000, company: true })), 'act', 'whatever was decided, whoever is near');
    dusk.tried({ cutShort: true });
    assert.equal(dusk.due(view({ time: 18000 })), null);
    clock.t += 2001;
    assert.equal(dusk.due(view({ time: 18100 })), 'act');
    dusk.tried({ safe: true });
    clock.t += 60_000;
    assert.equal(dusk.due(view({ time: 19000 })), null);
    dusk.cameBackBare();
    assert.equal(dusk.due(view({ time: 19000 })), 'act', 'and the next time');
});

test('badly hurt with mobs about, it digs in whatever was decided', () => {
    const { clock, dusk } = clocked();
    dusk.due(view());
    dusk.decided();
    clock.t += 60_000;
    assert.equal(dusk.due(view({ time: 15000, danger: true })), null);
    assert.equal(dusk.due(view({ time: 15000, danger: true, dire: true, forPlayer: true })), 'act');
    assert.equal(dusk.due(view({ time: 12100, danger: true, dire: true })), null, 'not before dark');
});

test('what the Brain is told: bed, home, blocks, food and mobs, and what it can do', () => {
    const facts = { bed: 'You have a bed 14 blocks east, at 10, 64, -4.', home: null, blocks: 12, food: 3, hostiles: [{ name: 'cave_spider', blocks: 9.4 }], player: false, byItself: true };
    const text = duskNews(facts);
    assert.doesNotMatch(text, /Give a job/, 'facts, and no order');
    assert.match(text, /You have a bed 14 blocks east, at 10, 64, -4\. Home: none that you know of\. Blocks to build with: 12\. Food: 3\. Hostile mobs: a cave spider 9 blocks away\./);
    assert.match(text, /goToBed.*shelter/s);
    assert.match(text, /you sleep or dig in by yourself in half a minute/);
    assert.match(duskNews({ ...facts, food: 0 }), /Food: 0\./);
    assert.match(duskNews({ ...facts, food: 0, rawChicken: 2 }), /Food: only 2 raw chicken\./);
    assert.match(duskNews({ ...facts, bed: null, home: { x: 5, y: 64, z: 5, blocks: 30.4 }, hostiles: [], player: true, byItself: false }), /You know of no bed\. Home: at 5, 64, 5, 30 blocks away.*none in view\. A player is near\.(?!.*half a minute)/s);
});
