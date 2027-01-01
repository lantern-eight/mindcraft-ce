// SPDX-License-Identifier: CC0-1.0
// The fleet runner's planning (tests/helpers/fleet_plan.js): turning a suite into scene jobs, ordering the jobs
// so the longest go out first, reading a scene's result from its exit code and JSON lines, and the limits on how
// many runs a machine takes at once. All plain data; nothing is run or reached over the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { suiteJobs, olderJavaJobs, riskyJobs, riskyLines, triesLines, iceText, sceneFor, sceneModel, allRouteJobs, sceneHistory, expectedMinutes, orderJobs, readScene, chooseJob, weightOf, sizeOf, libraryName, pinsOf, landsThatDiffer, landPlan, byRoom, readUnit } from './helpers/fleet_plan.js';
import { SUITES, VIEWS, TYPICAL_MINUTES, SIZES, RISKY, RISKY_RUNS, OLDER_JAVA } from './live/live_suites.js';
import { ROUTES, routeIsOn, routesFor } from './live/routing_meter.js';

test('a suite becomes one scene job for each script and view', () => {
    const jobs = suiteJobs(['java'], ['narrow', 'all'], []);
    assert.equal(jobs.length, SUITES.java.length * 2);
    assert.deepEqual(jobs[0], { edition: 'java', scene: SUITES.java[0], args: [], label: SUITES.java[0], view: 'narrow', size: 1, run: 1 });
    assert.equal(jobs.find(job => job.scene === 'danger_scenarios').size, 'half', 'a script named in SIZES takes its size');
    assert.ok(jobs.some(job => job.scene === 'smelting_scenarios' && job.view === 'all'));
    const both = suiteJobs(['java', 'bedrock'], VIEWS, []);
    assert.equal(both.length, (SUITES.java.length + SUITES.bedrock.length) * 2);
    assert.throws(() => suiteJobs(['pocket'], VIEWS), /java or bedrock/);
    assert.throws(() => suiteJobs(['java'], ['wide']), /narrow or all/);
});

test('a script named for fair play off runs once more, with it off, on each edition whose suite has it', () => {
    const scene = SUITES.java[0];
    const jobs = suiteJobs(['java', 'bedrock'], ['narrow'], [scene, 'no_such_scenarios']);
    const off = jobs.filter(job => job.args.includes('--fair=off'));
    assert.equal(off.length, [SUITES.java, SUITES.bedrock].filter(suite => suite.includes(scene)).length);
    assert.deepEqual(off[0], { edition: 'java', scene, args: ['--fair=off'], label: `${scene} (fair off)`, view: 'all', size: 1, run: 1 });
    assert.equal(jobs.length, SUITES.java.length + SUITES.bedrock.length + off.length);
});

test("a script only the other edition's suite runs is refused for this edition, any other is taken", () => {
    // Suites of the test's own, with a pair of twins: the real ones may have a script for one edition only or not.
    const suites = { java: ['turning_scenarios', 'pond_scenarios'], bedrock: ['turning_scenarios', 'bedrock_pond'] };
    assert.throws(() => sceneFor('bedrock', 'pond_scenarios', suites), /Java Edition's.*bedrock_pond/s);
    assert.throws(() => sceneFor('java', 'bedrock_pond', suites), /Bedrock Edition's.*pond_scenarios/s);
    assert.doesNotThrow(() => sceneFor('bedrock', 'turning_scenarios', suites), 'a script in both suites');
    assert.doesNotThrow(() => sceneFor('java', 'fairplay_perception_bench', suites), 'a script in neither suite');
    assert.throws(() => sceneFor('pocket', 'turning_scenarios', suites), /java or bedrock/);
    assert.doesNotThrow(() => sceneFor('bedrock', 'turning_scenarios'), 'the real suites, when none are given');
});

test('a scene is handed a model only when its own arguments ask for a real one and name it', () => {
    assert.equal(sceneModel(['--live-model', '--model=claude-haiku-5-5', '--runs=5']), 'claude-haiku-5-5');
    assert.equal(sceneModel(['--only=3']), null, 'recorded replies ask no model');
    assert.equal(sceneModel(['--model=claude-haiku-5-5']), null, 'a model named without --live-model is not played with');
    assert.equal(sceneModel(['--live-model']), null, 'the profile names the model, and its key is the machine\'s own');
});

test('every route becomes a job for each run on each edition that has it', () => {
    const routes = [{ name: 'lake' }, { name: 'cave', editions: ['java'] }];
    assert.deepEqual(allRouteJobs(['java', 'bedrock'], routes, 2), [
        { edition: 'java', route: 'lake', run: 1 }, { edition: 'java', route: 'lake', run: 2 },
        { edition: 'java', route: 'cave', run: 1 }, { edition: 'java', route: 'cave', run: 2 },
        { edition: 'bedrock', route: 'lake', run: 1 }, { edition: 'bedrock', route: 'lake', run: 2 },
    ]);
    assert.throws(() => allRouteJobs(['pocket'], routes, 2), /java or bedrock/);
    assert.throws(() => allRouteJobs(['java'], routes, 0), /whole number/);
    assert.throws(() => allRouteJobs(['java'], routes, NaN), /whole number/);
});

test('every script in the suites has a typical length to order the first round by', () => {
    for (const script of [...SUITES.java, ...SUITES.bedrock]) assert.ok(TYPICAL_MINUTES[script] > 0, script);
});

test('a script needs one run, half or all of a machine; half is rounded up, and never more than the machine', () => {
    for (const [script, size] of Object.entries(SIZES)) assert.ok(['half', 'all'].includes(size), `${script}: ${size}`);
    assert.equal(sizeOf('threat_scenarios'), 1);
    assert.equal(weightOf(1, 12), 1);
    assert.equal(weightOf('half', 12), 6);
    assert.equal(weightOf('half', 3), 2);
    assert.equal(weightOf('half', 1), 1);
    assert.equal(weightOf('all', 14), 14);
    assert.equal(weightOf('all', 1), 1);
});

test('a scene is expected to take as long as its past runs did, else its typical length', () => {
    const rounds = [
        { sceneRuns: [
            { edition: 'java', label: 'smelting_scenarios', view: 'narrow', minutes: 10 },
            { edition: 'java', label: 'smelting_scenarios', view: 'narrow', minutes: 12 },
            { edition: 'java', label: 'smelting_scenarios', view: 'narrow', minutes: 30 },
            // Runs from before views were recorded ran with the narrow view.
            { edition: 'java', label: 'legs_scenarios --only=8', minutes: 2 },
        ] },
        { trips: [] },
    ];
    const history = sceneHistory(rounds);
    const job = (scene, view = 'narrow', label = scene) => ({ edition: 'java', scene, label, view, args: [] });
    assert.equal(expectedMinutes(job('smelting_scenarios'), history), 12, 'the middle run, not the mean');
    // No run with this view: the other view's runs stand in for it.
    assert.equal(expectedMinutes(job('smelting_scenarios', 'all'), history), 12);
    assert.equal(expectedMinutes(job('legs_scenarios', 'narrow', 'legs_scenarios --only=8'), history), 2);
    assert.equal(expectedMinutes(job('mob_scenarios'), history), TYPICAL_MINUTES.mob_scenarios);
    // A script with arguments and no runs is unknown: its typical length is for the whole script.
    assert.equal(expectedMinutes(job('mob_scenarios', 'narrow', 'mob_scenarios --stock'), history), Infinity);
    assert.equal(expectedMinutes(job('routing_replay'), history), Infinity);
    // A round slowed on purpose says nothing of how long its scenes take.
    assert.equal(sceneHistory([{ slow: 2, sceneRuns: [{ edition: 'java', label: 'mob_scenarios', view: 'narrow', minutes: 90 }] }]).size, 0);
});

test('scenes go out before routes; the big ones first, then the longest', () => {
    const scene = (name, minutes, size = 1) => ({ edition: 'java', scene: name, label: name, view: 'narrow', args: [], minutes, size });
    const route = (name, deadline) => ({ edition: 'java', route: name, deadline });
    const jobs = [route('ravine', 5), scene('short', 1), route('lake', 20), scene('long', 9), scene('unknown'),
        scene('half-short', 1, 'half'), scene('all-short', 0.5, 'all')];
    const minutes = job => job.minutes ?? Infinity;
    const ordered = orderJobs(jobs, { sceneMinutes: minutes, routeMinutes: job => job.deadline });
    assert.deepEqual(ordered.map(job => job.scene ?? job.route), ['all-short', 'half-short', 'unknown', 'long', 'short', 'lake', 'ravine']);
    assert.equal(jobs[0].route, 'ravine', 'the list given is left as it was');
});

test('a scene passed when it exited 0 and its summary does not say failed', () => {
    const steps = [{ name: 'a', status: 'passed' }, { name: 'b', status: 'passed' }];
    // A script whose summary has a count of steps.
    assert.equal(readScene(0, [...steps, { status: 'passed', steps: 2 }]).passed, true);
    // Scripts that end another way: a count of scenarios, a count passed, or nothing at all.
    assert.equal(readScene(0, [...steps, { status: 'passed', scenarios: 2 }]).passed, true);
    assert.equal(readScene(0, [...steps, { summary: 'smelting scenarios', passed: 2 }]).passed, true);
    assert.equal(readScene(0, []).passed, true);
    // Lines that are neither steps nor a summary are passed over.
    const read = readScene(0, [...steps, { status: 'passed', steps: 2 }, { connection: 'quiet', quietMs: 900 }]);
    assert.deepEqual(read.summary, { status: 'passed', steps: 2 });
    assert.equal(read.steps.length, 2);
});

test('a failed scene says why: its failed steps, else its error, else the end of its log', () => {
    const failedStep = readScene(1, [{ name: 'a', status: 'passed' }, { name: 'b', status: 'failed', error: 'no path' }, { status: 'failed', steps: 2 }]);
    assert.equal(failedStep.passed, false);
    assert.equal(failedStep.why, 'b: no path');
    assert.equal(readScene(1, [{ status: 'failed', error: 'server never started' }]).why, 'server never started');
    assert.equal(readScene(1, [], ['Error: boom', '    at x']).why, 'Error: boom | at x');
    assert.equal(readScene(null, []).why, 'exit none, given up');
    // Exit 0 with a summary that says failed is a failure too.
    assert.equal(readScene(0, [{ status: 'failed', error: '--only names no scene' }]).passed, false);
});

// Runs going on a machine, by slot port: [port, kind, weight].
const running = (...runs) => new Map(runs.map(([port, kind, weight = 1]) => [port, { kind, weight }]));

test('a slot takes the next job of its edition while its machine is under its limits', () => {
    const queue = [
        { id: 1, edition: 'bedrock', scene: 'smoke_scenarios', size: 1 },
        { id: 2, edition: 'java', scene: 'mob_scenarios', size: 1 },
        { id: 3, edition: 'java', route: 'lake' },
    ];
    const pick = (edition, inUse, more = {}) => chooseJob(queue, { edition, machine: 'pc', capacity: 12, inUse, ...more }).index;
    assert.equal(pick('java', running()), 1);
    assert.equal(pick('bedrock', running()), 0);
    // The machine's limit counts every run on it, either edition, any round.
    assert.equal(pick('java', running([8361, 'scene'], [8261, 'route']), { capacity: 2 }), -1);
    assert.equal(pick('java', running([8361, 'scene']), { capacity: 2 }), 1);
    // A run that took half the machine counts as half of it.
    assert.equal(pick('java', running([8361, 'scene', 6], [8362, 'scene', 6])), -1);
    // At the scene cap a slot can still take a route.
    assert.equal(pick('java', running([8361, 'scene'], [8362, 'scene']), { sceneCap: 2 }), 2);
    assert.equal(pick('bedrock', running([8361, 'scene'], [8362, 'scene']), { sceneCap: 2 }), -1);
    assert.equal(pick('java', running([8261, 'route']), { sceneCap: 1 }), 1, 'routes do not count against the scene cap');
});

test('a script that starts the whole bot never runs twice at once on one machine, since its runs would share its bot folder', () => {
    const queue = [
        { id: 1, edition: 'java', scene: 'storage_agent_scenarios', size: 1 },
        { id: 2, edition: 'java', scene: 'mob_scenarios', size: 1 },
        { id: 3, edition: 'java', scene: 'danger_scenarios', size: 'half' },
    ];
    const reservations = new Map();
    const choose = (inUse, machine = 'pc') => chooseJob(queue, { edition: 'java', machine, capacity: 12, inUse, reservations });
    const scene = (port, script, weight = 1) => [port, { kind: 'scene', script, weight }];
    // The other view of the same script is running there: the next script is taken instead.
    assert.deepEqual(choose(new Map([scene(8361, 'storage_agent_scenarios')])), { index: 1 });
    assert.deepEqual(choose(new Map([scene(8361, 'mob_scenarios')]), 'pc-2'), { index: 0 }, 'another machine, running something else, takes it');
    // A big job held back only by its own script running is not held for: room is not what it lacks.
    const big = [{ ...queue[0], size: 'half' }];
    assert.deepEqual(chooseJob(big, { edition: 'java', machine: 'pc', capacity: 12, inUse: new Map([scene(8361, 'storage_agent_scenarios', 6)]), reservations }), { index: -1 });
    // A script with no whole bot keeps nothing its other runs use: asked for many times, it runs side by side.
    assert.deepEqual(chooseJob([queue[1]], { edition: 'java', machine: 'pc', capacity: 12, inUse: new Map([scene(8361, 'mob_scenarios')]), reservations }), { index: 0 });
    // Routes run side by side: many runs of the head-to-head on one machine is what the slots are for.
    assert.deepEqual(chooseJob([{ id: 4, edition: 'java', route: 'lake' }], { edition: 'java', machine: 'pc', capacity: 12, inUse: new Map([[8261, { kind: 'route', weight: 1 }]]) }), { index: 0 });
});

test('a job that needs half the machine waits for half of it to be free, and the machine holds for it', () => {
    const queue = [
        { id: 1, edition: 'java', scene: 'danger_scenarios', size: 'half' },
        { id: 2, edition: 'java', scene: 'mob_scenarios', size: 1 },
        { id: 3, edition: 'bedrock', scene: 'smoke_scenarios', size: 1 },
    ];
    const reservations = new Map();
    const choose = (edition, inUse, machine = 'pc') => chooseJob(queue, { edition, machine, capacity: 12, inUse, reservations });
    // Room for it: taken first.
    assert.deepEqual(choose('java', running([8261, 'route'], [8262, 'scene'])), { index: 0 });
    // No room: the machine starts holding for it, and takes nothing this time.
    const busy = running(...[1, 2, 3, 4, 5, 6, 7].map(n => [8260 + n, 'scene']));
    assert.deepEqual(choose('java', busy), { index: -1, reserve: 1 });
    reservations.set(1, 'pc');
    // While it holds, neither edition's slots there take anything else...
    assert.deepEqual(choose('java', busy), { index: -1 });
    assert.deepEqual(choose('bedrock', running()), { index: -1 }, 'a Bedrock slot keeps off the machine too');
    // ...until enough has ended for the job to fit.
    assert.deepEqual(choose('java', running([8261, 'scene'])), { index: 0 });
    // Another machine goes on: it doesn't hold for a job already held for, and takes what fits.
    assert.deepEqual(choose('java', busy, 'pc-2'), { index: 1 }, 'the next Java job that fits there');
    assert.deepEqual(choose('bedrock', busy, 'pc-2'), { index: 2 });
    // A job for the whole machine on a machine that runs one at a time is the whole of it, and fits when idle.
    const whole = [{ id: 9, edition: 'java', scene: 'x', size: 'all' }];
    assert.deepEqual(chooseJob(whole, { edition: 'java', machine: 'slow', capacity: 1, inUse: running() }), { index: 0 });
});

test('a library set is named by its package files and patches, not by the version a release sets', () => {
    const lock = version => JSON.stringify({ name: 'm', version, lockfileVersion: 3, packages: {
        '': { name: 'm', version, dependencies: { mineflayer: 'github:x/mineflayer#abc' } },
        'node_modules/mineflayer': { version: '4.0.0', resolved: 'git+ssh://git@github.com/x/mineflayer.git#abc1234def' },
        'node_modules/vec3': { version: '0.1.10', resolved: 'https://registry.npmjs.org/vec3/-/vec3-0.1.10.tgz' },
        'node_modules/mineflayer-pathfinder/node_modules/mineflayer': { version: '4.0.0', resolved: 'git+ssh://git@github.com/x/mineflayer.git#abc1234def' },
    } });
    const set = (version, patch = 'a patch') => new Map([
        ['package.json', JSON.stringify({ name: 'm', version, dependencies: { mineflayer: 'github:x/mineflayer#abc' } })],
        ['package-lock.json', lock(version)],
        ['patches/prismarine-block+1.0.0.patch', patch],
    ]);
    assert.match(libraryName(set('1.0.0')), /^[0-9a-f]{12}$/);
    assert.equal(libraryName(set('1.0.0')), libraryName(set('2.0.0')), 'a release alone keeps the name');
    assert.notEqual(libraryName(set('1.0.0')), libraryName(set('1.0.0', 'another patch')), 'a patch changes it');
    const files = set('1.0.0');
    files.set('package-lock.json', files.get('package-lock.json').replace(/abc1234def/g, 'fff0000aaa'));
    assert.notEqual(libraryName(set('1.0.0')), libraryName(files), 'a new pin changes it');
    assert.deepEqual(pinsOf(lock('1.0.0')), ['mineflayer#abc1234'], 'each pin once, releases left out');
});

test('a kept land held in two versions is named, with who holds which; one copy everywhere, or none yet, is fine', () => {
    const print = (machine, land, value) => ({ machine, land, print: value });
    assert.deepEqual(landsThatDiffer([print('a', 'land-1', 'x'), print('b', 'land-1', 'x'), print('c', 'land-1', null)]), [],
        'the same copy on two machines, and a machine that has yet to make its own');
    assert.deepEqual(landsThatDiffer([
        print('a', 'land-1', 'x'), print('b', 'land-1', 'y'), print('c', 'land-1', 'y'),
        print('a', 'land-2', 'z'), print('b', 'land-2', 'z'),
    ]), [{ land: 'land-1', copies: [['b', 'c'], ['a']] }], 'the version most machines hold comes first');
    assert.deepEqual(landsThatDiffer([]), []);
});

test('a route runs only where the land has its place: an edition, and a game version of Java', () => {
    const cave = { name: 'cave', notOn: ['26.3'] }, bedrockOnly = { name: 'b', editions: ['bedrock'] };
    assert.equal(routeIsOn(cave, 'java', '26.4'), true);
    assert.equal(routeIsOn(cave, 'java', '26.3'), false);
    assert.equal(routeIsOn(cave, 'bedrock', '26.3'), true, "the version is Java's, and Bedrock's land is its own");
    assert.equal(routeIsOn(bedrockOnly, 'java', '26.4'), false);
    assert.deepEqual(allRouteJobs(['java', 'bedrock'], [cave], 1, (route, edition) => routeIsOn(route, edition, '26.3')), [{ edition: 'bedrock', route: 'cave', run: 1 }]);
    assert.ok(routesFor(['ice-cave'], 'bedrock').length, 'an ice cave is on both editions');
});

test('the risky scripts and routes run many times each, marked apart from a round of every route', () => {
    const risky = [{ edition: 'bedrock', scene: 'danger_scenarios', why: 'x' }, { edition: 'java', route: 'lake', why: 'y' }];
    const jobs = riskyJobs(['java', 'bedrock'], { risky, runs: 3 });
    assert.equal(jobs.length, 6);
    assert.deepEqual(jobs[0], { edition: 'bedrock', scene: 'danger_scenarios', args: [], label: 'danger_scenarios', view: 'narrow', size: 'half', run: 1, risky: true });
    assert.deepEqual(jobs.at(-1), { edition: 'java', route: 'lake', run: 3, risky: true });
    assert.deepEqual(riskyJobs(['java'], { risky, runs: 1 }), [{ edition: 'java', route: 'lake', run: 1, risky: true }], 'only the editions asked for');
    assert.throws(() => riskyJobs(['pocket']), /java or bedrock/);
    assert.throws(() => riskyJobs(['java'], { runs: 0 }), /whole number/);
    assert.equal(riskyJobs(['java', 'bedrock']).length, RISKY.length * RISKY_RUNS);
});

test('every risky one is a script of its edition\'s suite or a route that edition has, and says why it is there', () => {
    for (const { edition, scene, route, why } of RISKY) {
        assert.ok(why?.length > 10, `${scene ?? route} says why`);
        if (scene) assert.ok(SUITES[edition].includes(scene), `${edition} ${scene}`);
        else assert.ok(ROUTES.some(r => r.name === route && r.editions?.includes(edition) !== false), `${edition} ${route}`);
    }
});

test('a round of the risky ones is told as so many of all the runs, with each step that failed', () => {
    const scene = (run, extra = {}) => ({ kind: 'scene', edition: 'bedrock', label: 'neighbor_scenarios', view: 'narrow', run, passed: true, steps: [], log: `log-${run}`, ...extra });
    const trip = (run, leg, extra = {}) => ({ edition: 'bedrock', route: 'highland', leg, run, arrived: true, deaths: 0, falls: [], log: `trip-${run}`, ...extra });
    const failed = { passed: false, steps: [{ name: 'a pillar', status: 'failed' }], why: 'a pillar: no dirt' };
    const lines = riskyLines([
        scene(1), scene(2, failed), scene(3, failed), scene(4, { passed: false, why: 'the server ended' }),
        trip(1, 'there', { falls: [{ inWater: true }] }), trip(1, 'back', { falls: [{}] }), trip(2, 'there', { arrived: false, deaths: 1 }), trip(3, undefined, { arrived: undefined, error: 'no result', falls: undefined }),
    ]).join('\n');
    assert.match(lines, /bedrock neighbor_scenarios \(narrow\): passed 1 of 4/);
    assert.match(lines, /failed 2 of 4: a pillar\n {4}log-2\n {4}log-3/);
    assert.match(lines, /failed 1 of 4: the server ended/);
    assert.match(lines, /bedrock highland: arrived there 1 of 3, back 1 of 1; deaths 1, long falls 1, dives 1/, 'a run with no result is a run that did not arrive');
    assert.match(lines, /run 1 back: long falls 1\n {4}trip-1/);
    assert.doesNotMatch(lines, /run 1 there/, 'a dive into water is no trouble');
    assert.match(lines, /run 2 there: died/);
    assert.deepEqual(riskyLines([]), []);
});

test('the check of the Java version before is scripts of the suite, played once on that version', () => {
    const jobs = olderJavaJobs();
    assert.equal(jobs.length, OLDER_JAVA.scenes.length);
    assert.ok(jobs.every(job => job.edition === 'java' && job.version === OLDER_JAVA.version && SUITES.java.includes(job.scene)));
    assert.equal(jobs[0].label, `${jobs[0].scene} (${OLDER_JAVA.version})`, 'told apart from the same script on the current version');
    assert.equal(expectedMinutes(jobs[0], new Map()), TYPICAL_MINUTES[jobs[0].scene]);
});

test('a step made many times in each run is summed over the runs; the ice of a group of trips over the trips', () => {
    const run = (made, passed) => ({ steps: [{ name: 'a pillar', status: passed === made ? 'passed' : 'failed', tries: { made, passed } }, { name: 'other', status: 'passed' }] });
    assert.deepEqual(triesLines([run(10, 10), run(10, 7)]), ['passed 17 of 20 tries: a pillar']);
    assert.deepEqual(triesLines([{ steps: [] }]), []);
    assert.equal(iceText([{ ice: { cracked: 2, broke: 1, icicles: 0 } }, {}, { ice: { cracked: 1, broke: 0, icicles: 3 } }]), '  ice cracked 3, gave way 1, icicles down 3');
    assert.equal(iceText([{ ice: { cracked: 0, broke: 0, icicles: 0 } }, {}]), '', 'nothing said of a route without ice');
});

test('the kept lands are evened out from the copy most machines hold, or made once where none holds any', () => {
    const print = (machine, land, value) => ({ machine, land, print: value });
    assert.deepEqual(landPlan([print('a', 'l', 'x'), print('b', 'l', 'x')]), [], 'the same everywhere: nothing to do');
    assert.deepEqual(landPlan([print('a', 'l', 'x'), print('b', 'l', null), print('c', 'l', 'x')], { here: 'c' }),
        [{ land: 'l', from: 'c', make: false, missing: ['b'], differing: [] }], "this machine's own copy is taken when it is the one kept");
    assert.deepEqual(landPlan([print('a', 'l', 'y'), print('b', 'l', 'x'), print('c', 'l', 'x')], { here: 'a' }),
        [{ land: 'l', from: 'b', make: false, missing: [], differing: ['a'] }], 'never from this machine when its copy is the odd one');
    assert.deepEqual(landPlan([print('a', 'l', null), print('b', 'l', null)]), [{ land: 'l', from: 'a', make: true, missing: ['b'], differing: [] }]);
});

test('the unit tests go to the machine that has the most to give them', () => {
    const machine = (name, capacity, used, load, cores) => ({ name, capacity, used, load, cores });
    const names = machines => byRoom(machines).map(({ name }) => name);
    assert.deepEqual(names([machine('small', 1, 0, 0.2, 4), machine('big', 12, 12, 20, 20)]), ['big', 'small'], 'a big machine that is full before an idle small one');
    assert.deepEqual(names([machine('a', 10, 8, 2, 16), machine('b', 10, 1, 2, 16)]), ['b', 'a'], 'the one with fewer runs going');
    assert.deepEqual(names([machine('a', 10, 0, 30, 16), machine('b', 10, 0, 1, 16)]), ['b', 'a'], 'or, with none, the one less loaded by other work');
});

test('a run of the unit tests passed when it exited 0 and says none failed; else it names those that did', () => {
    assert.deepEqual(readUnit(0, 'ok 1 - a\n# pass 12\n# fail 0\n'), { passed: true, counts: '12 passed, 0 failed', failed: [] });
    assert.deepEqual(readUnit(1, 'not ok 3 - it digs\n# pass 11\n# fail 1\n'), { passed: false, counts: '11 passed, 1 failed', failed: ['it digs'] });
    assert.deepEqual(readUnit(1, '✖ it digs (12.5ms)\nℹ pass 11\nℹ fail 1\n✖ failing tests:\n✖ it digs (12.5ms)\n').failed, ['it digs']);
    assert.equal(readUnit(null, 'ok 1 - a\n').passed, false, 'given up, or its connection lost');
    assert.equal(readUnit(0, '').passed, false, 'an answer with no count in it is no pass');
});
