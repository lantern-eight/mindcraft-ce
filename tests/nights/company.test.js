// SPDX-License-Identifier: CC0-1.0
// Who keeps the night from being skipped, told by name as far as a player could know it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCompany } from '../../src/agent/nights/company.js';

test('with one other in the world it is that one', () => {
    assert.equal(createCompany({ names: () => ['Tess'] }).whoIsUp(), 'Not in bed: Tess.');
    assert.equal(createCompany({ names: () => [] }).whoIsUp(), 'Somebody is not.');
});

test('the game counts the sleepers, and a name is left out once it is seen in bed', () => {
    const company = createCompany({ names: () => ['Tess', 'Bram', 'Juno'] });
    assert.equal(company.whoIsUp(), 'Not in bed, as far as you know: Tess, Bram, Juno.');
    company.counted({ asleep: 2, of: 4 });
    assert.equal(company.whoIsUp(), 'Not in bed: 2 of Tess, Bram, Juno.');
    company.seen('Bram', true);
    assert.equal(company.whoIsUp(), 'Not in bed: Tess, Juno.');
    company.seen('Bram', false);
    company.counted({ asleep: 1, of: 4 });
    assert.equal(company.whoIsUp(), 'Not in bed: Tess, Bram, Juno.');
    company.forget();
    assert.equal(company.whoIsUp(), 'Not in bed, as far as you know: Tess, Bram, Juno.');
});

// ---- Whether the bot's own lying down counts ----

/** A company on a clock of its own, with what it keeps of the world in `kept`. `night` plays one: what the game counted in it, and how it ended. */
function together({ others = ['Tess', 'Bram'], lies = () => false } = {}) {
    const kept = [], clock = { ms: 0 };
    const company = createCompany({ names: () => others, lies, learned: known => kept.push(known), now: () => clock.ms });
    const look = (time, more = {}) => { clock.ms += 1000; company.clock({ time: { timeOfDay: time }, game: { dimension: 'overworld' }, ...more }); };
    return { company, kept, look, clock, night({ counts = [], ends = [0], lay = false } = {}) {
        look(12600);
        for (const count of counts) company.counted(count);
        if (lay) company.notSkipped();
        for (const time of ends) look(time);
    } };
}
const GOES_BY = [23450, 23470, 23990, 10];

test('in a world it knows nothing of it goes to bed with the rest', () => {
    const { company, kept } = together();
    assert.equal(company.counts(), true);
    assert.deepEqual(kept, []);
});

test('after a night it lay in bed for nothing it goes first again only three nights later, and till then once somebody lies in one', () => {
    const { company, kept, night } = together();
    night({ lay: true, ends: GOES_BY });
    for (let off = 0; off < 3; off++) {
        assert.equal(company.counts(), false, `${off} nights after`);
        company.seen('Tess', true);
        assert.equal(company.counts(), true);
        company.seen('Tess', false);
        company.counted({ asleep: 1, of: 3 });
        assert.equal(company.counts(), true, 'by the game\'s count');
        company.counted({ asleep: 0, of: 3 });
        night({ ends: GOES_BY });
    }
    assert.equal(company.counts(), true);
    assert.deepEqual(kept.map(known => known.nightsOff), [4, 3, 2, 1, 0]);
});

test('the bot itself is not somebody who lies in bed, and alone it always counts', () => {
    const others = ['Tess'], { company, night } = together({ others, lies: () => true });
    night({ lay: true, ends: GOES_BY });
    company.counted({ asleep: 1, of: 2 });
    assert.equal(company.counts(), false);
    others.pop();
    assert.equal(company.counts(), true);
});

test('somebody who goes to bed while the bot is up calls it, and one who lay there already when it gave up does not', () => {
    let lying = false;
    const { company } = together({ lies: () => lying });
    assert.equal(company.calls(), false);
    company.seen('Tess', true);
    assert.equal(company.calls(), true);
    company.notSkipped();
    company.seen('Tess', true);
    assert.equal(company.calls(), false);
    company.counted({ asleep: 1, of: 3 });
    assert.equal(company.calls(), true, 'by the game\'s count');
    company.counted({ asleep: 0, of: 3 });
    company.seen('Tess', false);
    assert.equal(company.calls(), false, 'and is up again');
    lying = true;
    company.counted({ asleep: 1, of: 3 });
    assert.equal(company.calls(), false, 'the bot itself');
});

test('told in the morning that it lay there for nothing, it counts the nights from there', () => {
    const { company, kept, look } = together();
    look(12600);
    look(23500);
    company.notSkipped();
    assert.equal(kept.at(-1).nightsOff, 3);
});

test('a night that is skipped with somebody up shows that it takes fewer than all, and from then on it goes', () => {
    // Where one is enough Java counts nobody, and Bedrock one of one.
    for (const counts of [[], [{ asleep: 1, of: 1 }], [{ asleep: 1, of: 2 }, { asleep: 2, of: 2 }]]) {
        const { company, kept, night } = together();
        night({ counts });
        assert.deepEqual(kept, [{ withoutAll: true, nightsOff: 0 }], JSON.stringify(counts));
        night({ ends: GOES_BY });
        assert.equal(company.counts(), true);
        night({ lay: true, ends: GOES_BY });
        assert.equal(company.counts(), false, 'until it lies there for nothing');
    }
});

test('one skipped with everybody in bed shows no more than that the others do go', () => {
    for (const counts of [[{ asleep: 1, of: 3 }, { asleep: 2, of: 3 }], [{ asleep: 1, of: 3 }, { asleep: 3, of: 3 }]]) { // Java leaves the last one out
        const { company, kept, night } = together();
        night({ counts });
        assert.deepEqual(kept, []);
        night({ lay: true, ends: GOES_BY });
        night({ counts });
        assert.deepEqual(kept.at(-1), { withoutAll: false, nightsOff: 0 });
        assert.equal(company.counts(), true);
    }
});

test('a night that went by as nights do, had its clock set, or passed while the bot was elsewhere was not skipped', () => {
    for (const ends of [GOES_BY, [1000], [12300]]) {
        const { kept, night } = together();
        night({ ends });
        assert.deepEqual(kept, [], String(ends));
    }
    const { kept, look, clock } = together();
    look(12600);
    look(12700, { game: { dimension: 'the_nether' } });
    look(100);
    look(12600);
    clock.ms += 11_000 / 20 * 1000;
    look(50);
    assert.deepEqual(kept, [], 'nor one with no look at the clock for as long as it takes');
});

test('what was kept of a world is taken up again, whatever the file holds', () => {
    const { company } = together();
    company.recall({ withoutAll: false, nightsOff: 2 });
    assert.equal(company.counts(), false);
    company.recall({ withoutAll: true, nightsOff: 2 });
    assert.equal(company.counts(), true);
    for (const kept of [null, {}, { nightsOff: 'many' }]) { company.recall(kept); assert.equal(company.counts(), true); }
});
