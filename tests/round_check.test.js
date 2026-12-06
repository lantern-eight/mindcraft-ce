// SPDX-License-Identifier: CC0-1.0
// The counts behind tests/live/round_check.js, over made-up trips: trapped spells, deaths in a loop, and a
// round flagged where it did worse than another.
import test from 'node:test';
import assert from 'node:assert/strict';
import { trappedSpells, respawnsOf, loopedDeaths, checkTrip, summarize, worseThan } from './helpers/round_check.js';

// A track of one sample a second along a list of [seconds, x, y, z] stops, held at each stop until the next.
function trackOf(stops) {
    const track = [];
    for (let i = 0; i < stops.length; i++) {
        const [from, x, y, z] = stops[i], to = stops[i + 1]?.[0] ?? from + 1;
        for (let t = from; t < to; t++) track.push([t, x, y, z, 'travel']);
    }
    return track;
}
const walking = (from, to, x0, x1) => Array.from({ length: to - from }, (_, i) => [from + i, x0 + (x1 - x0) * i / (to - from), 70, 0]);

test('a spell of twenty seconds or more within a couple of blocks is a trapped spell; a shorter one is not', () => {
    const track = trackOf([...walking(0, 10, 0, 50), [10, 50, 60, 0], ...walking(40, 50, 50, 100), [50, 100, 70, 0], ...walking(60, 70, 100, 150)]);
    const spells = trappedSpells({ track, arrived: false });
    assert.deepEqual(spells.map(([from, to, x, y]) => [from, to, x, y]), [[10, 39, 50, 60]]);
    // Standing at the goal at the end of a trip that arrived is no spell.
    const done = trackOf([...walking(0, 10, 0, 50), [10, 50, 70, 0], [40, 50, 70, 0]]);
    assert.equal(trappedSpells({ track: done, arrived: true }).length, 0);
    assert.equal(trappedSpells({ track: done, arrived: false }).length, 1);
});

test('a jump across the land is a respawn, and deaths close together are a loop', () => {
    // Each death puts the bot back at the spawn point, 45 blocks or more from where it was.
    const track = trackOf([...walking(0, 10, 0, 50), [10, 0, 70, 0], ...walking(11, 40, 0, 50), [40, 0, 70, 0], ...walking(41, 200, 0, 50), [200, 0, 70, 0], [210, 0, 70, 0]]);
    assert.deepEqual(respawnsOf({ track }), [10, 40, 200]);
    assert.equal(loopedDeaths({ track }), 1, 'the second death came 30 s after the first; the third long after');
    const check = checkTrip({ track, deaths: 1, dug: 4, corridor: { failed: [1, 2] }, resets: { stuck: 3 } });
    assert.equal(check.deaths, 3, 'the track counts deaths the record missed');
    assert.equal(check.dug, 4);
    assert.equal(check.failedLegs, 2);
    assert.equal(check.stuckResets, 3);
});

test('a round is flagged where it arrived less, died in a loop, or dug much more, and not for a little more', () => {
    const trip = (route, more = {}) => ({ edition: 'java', route, leg: 'there', arrived: true, seconds: 100, track: [], dug: 2, ...more });
    const before = summarize([trip('peaks'), trip('peaks'), trip('canyon'), trip('canyon')]);
    const after = summarize([trip('peaks', { dug: 12 }), trip('peaks', { dug: 14 }), trip('canyon', { dug: 3 }), trip('canyon', { arrived: false })]);
    const flags = worseThan(after, before).map(f => `${f.key}: ${f.what}`);
    assert.ok(flags.some(f => f.startsWith('java peaks there: dug')), flags.join('\n'));
    assert.ok(flags.some(f => f.startsWith('java canyon there: arrived 1/2')), flags.join('\n'));
    assert.ok(!flags.some(f => f.startsWith('java canyon there: dug')), 'one more dig a trip is no alarm');
    assert.equal(after.get('java all').trips, 4);
    assert.equal(after.get('java peaks there').secondsMid, 100);
});
