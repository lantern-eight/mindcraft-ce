// SPDX-License-Identifier: CC0-1.0
// The counts behind tests/live/round_check.js, over made-up trips: trapped spells, deaths in a loop, and a
// round flagged where it did worse than another.
import test from 'node:test';
import assert from 'node:assert/strict';
import { trappedSpells, respawnsOf, loopedDeaths, checkTrip, summarize, worseThan, partShared } from './helpers/round_check.js';
import { tempDir } from './helpers/temp_dir.js';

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

test('a release keeps a short record of its round: per edition, route and leg, naming no machine', async () => {
    const { recordOf, addResult, readResults, lastRecorded, groupsOf } = await import('./helpers/route_results.js');
    const path = await import('node:path');
    const trip = (edition, route, leg, arrived, seconds, extra = {}) => ({ edition, route, leg, arrived, seconds, run: 1,
        machine: 'a-machine-name', view: 'narrow', contender: 'ours', kit: 'none', planner: null, night: false,
        track: trackOf([...walking(0, seconds, 0, 200)]), ...extra });
    const round = {
        routeRuns: 2,
        libraries: { java: { name: 'x', source: 'a-branch', pins: ['mineflayer-pathfinder#a57669f'] } },
        trips: [trip('java', 'lake', 'there', true, 300, { dug: 4 }), trip('java', 'lake', 'there', true, 340),
            trip('java', 'lake', 'back', false, 900, { machine: 'another' }), trip('bedrock', 'lake', 'there', true, 360)],
    };
    const record = recordOf(round, { release: '1.0.0-bedrock.1.0.0', date: '2026-12-07', gameVersions: { java: '26.3' } });
    assert.ok(!('machines' in record), 'nor how many there were');
    assert.doesNotMatch(JSON.stringify(record), /a-machine-name|another|a-branch/, 'no machine or branch named');
    assert.deepEqual(record.libraries, { java: ['mineflayer-pathfinder#a57669f'] });
    assert.deepEqual(record.game_versions, { java: '26.3', bedrock: null });
    const there = record.editions.java.routes['lake there'];
    assert.equal(there.trips, 2); assert.equal(there.arrived, 2);
    assert.equal(there.secondsMid, 340); assert.equal(there.secondsSlowest, 340);
    assert.equal(there.dug, 4);
    assert.equal(record.editions.java.routes['lake back'].secondsMid, null, 'no arrivals, no time');
    assert.equal(record.editions.java.all.trips, 3);
    assert.equal(record.reflexes, false, 'trips that do not say were made without the threat reflexes');
    assert.equal(recordOf({ trips: round.trips.map(t => ({ ...t, reflexes: true })) }, { release: 'x', date: 'y' }).reflexes, true);

    // Kept in a file for its release, once per release and view; a newer release is compared with the one before it.
    const file = path.join(tempDir('route-results-'), 'results');
    addResult(record, file);
    addResult({ ...record }, file);
    assert.equal(readResults(file).length, 1, 'the same release recorded again replaces its record');
    addResult({ ...record, view: 'all' }, file);
    addResult({ ...record, release: '1.1.0-bedrock.1.1.0' }, file);
    assert.equal(lastRecorded(readResults(file), { release: '1.1.0-bedrock.1.1.0', view: 'narrow' }).release, '1.0.0-bedrock.1.0.0');
    assert.equal(lastRecorded(readResults(file), { release: '1.0.0-bedrock.1.0.0', view: 'all' }), null);
    // A plain version, as releases are named from 2.0.0, follows the two-part ones before it.
    addResult({ ...record, release: '2.0.0' }, file);
    assert.deepEqual(readResults(file).filter(r => r.view === 'narrow').map(r => r.release), ['1.0.0-bedrock.1.0.0', '1.1.0-bedrock.1.1.0', '2.0.0']);
    assert.equal(lastRecorded(readResults(file), { release: '2.0.0', view: 'narrow' }).release, '1.1.0-bedrock.1.1.0');
    assert.equal(lastRecorded(readResults(file), { release: '2.1.0', view: 'narrow' }).release, '2.0.0');

    // Its groups compare with a round's as summarize gives them.
    const recorded = groupsOf(record);
    const now = summarize([trip('java', 'lake', 'there', false, 900), trip('java', 'lake', 'there', true, 300)]);
    assert.ok(worseThan(now, recorded).some(flag => flag.key === 'java lake there' && /arrived 1\/2 against 2\/2/.test(flag.what)));
});

test('a route the other side has not got is new, compared with nothing and in no total; a run with no result is a miss of the way there', () => {
    const trips = [{ edition: 'java', route: 'lake', leg: 'there', arrived: true }, { edition: 'java', route: 'ice', leg: 'there', arrived: false }, { edition: 'java', route: 'lake', error: 'no result' }];
    const { shared, fresh } = partShared(trips, key => key === 'java lake there');
    assert.deepEqual(shared, [trips[0], trips[2]]);
    assert.deepEqual(fresh, [trips[1]]);
    const there = summarize(shared).get('java lake there');
    assert.deepEqual([there.arrived, there.trips], [1, 2]);
});

test('only a round with the same number of trips of every route becomes a release\'s record', async () => {
    const { unevenRound, RECORD_TRIPS } = await import('./helpers/route_results.js');
    const runs = (route, count, edition = 'java') => Array.from({ length: count }, (_, i) => [{ edition, route, run: i + 1, leg: 'there' }, { edition, route, run: i + 1, leg: 'back' }]).flat();
    assert.equal(unevenRound({ trips: [...runs('lake', RECORD_TRIPS), ...runs('lake', RECORD_TRIPS, 'bedrock'), ...runs('dry', RECORD_TRIPS)] }), null);
    assert.equal(unevenRound({ trips: [...runs('lake', RECORD_TRIPS - 1), { edition: 'java', route: 'lake', run: RECORD_TRIPS, error: 'no result' }] }), null, 'a run with no result was made');
    assert.equal(unevenRound({ trips: runs('lake', RECORD_TRIPS), riskyTrips: runs('highland', 12, 'bedrock') }), null, 'the risky trips are kept apart');
    assert.match(unevenRound({ trips: [...runs('lake', RECORD_TRIPS), ...runs('highland', 12, 'bedrock')] }), /bedrock highland 12/);
    assert.match(unevenRound({ trips: [] }), /no route trips/);
});
