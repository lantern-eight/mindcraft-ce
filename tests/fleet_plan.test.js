// SPDX-License-Identifier: CC0-1.0
// The fleet runner's planning (tests/helpers/fleet_plan.js): turning a suite into scene jobs, ordering the jobs
// so the longest go out first, reading a scene's result from its exit code and JSON lines, and the limits on how
// many runs a machine takes at once. All plain data; nothing is run or reached over the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { suiteJobs, sceneHistory, expectedMinutes, orderJobs, readScene, pickJob } from './helpers/fleet_plan.js';
import { SUITES, VIEWS, TYPICAL_MINUTES } from './live/live_suites.js';

test('a suite becomes one scene job for each script and view', () => {
    const jobs = suiteJobs(['java'], ['narrow', 'all']);
    assert.equal(jobs.length, SUITES.java.length * 2);
    assert.deepEqual(jobs[0], { edition: 'java', scene: SUITES.java[0], args: [], label: SUITES.java[0], view: 'narrow', run: 1 });
    assert.ok(jobs.some(job => job.scene === 'smelting_scenarios' && job.view === 'all'));
    const both = suiteJobs(['java', 'bedrock'], VIEWS);
    assert.equal(both.length, (SUITES.java.length + SUITES.bedrock.length) * 2);
    assert.throws(() => suiteJobs(['pocket'], VIEWS), /java or bedrock/);
    assert.throws(() => suiteJobs(['java'], ['wide']), /narrow or all/);
});

test('every script in the suites has a typical length to order the first round by', () => {
    for (const script of [...SUITES.java, ...SUITES.bedrock]) assert.ok(TYPICAL_MINUTES[script] > 0, script);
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
});

test('scenes go out before routes, the longest of each first', () => {
    const scene = (name, minutes) => ({ edition: 'java', scene: name, label: name, view: 'narrow', args: [], minutes });
    const route = (name, deadline) => ({ edition: 'java', route: name, deadline });
    const jobs = [route('ravine', 5), scene('short', 1), route('lake', 20), scene('long', 9), scene('unknown')];
    const minutes = job => job.minutes ?? Infinity;
    const ordered = orderJobs(jobs, { sceneMinutes: minutes, routeMinutes: job => job.deadline });
    assert.deepEqual(ordered.map(job => job.scene ?? job.route), ['unknown', 'long', 'short', 'lake', 'ravine']);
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

test('a slot takes the next job of its edition while its machine is under its limits', () => {
    const queue = [
        { edition: 'bedrock', scene: 'bedrock_smoke' },
        { edition: 'java', scene: 'mob_scenarios' },
        { edition: 'java', route: 'lake' },
    ];
    const inUse = entries => new Map(entries);
    assert.equal(pickJob(queue, 'java', { inUse: inUse([]) }), 1);
    assert.equal(pickJob(queue, 'bedrock', { inUse: inUse([]) }), 0);
    // The machine's limit counts every run on it, either edition, any round.
    assert.equal(pickJob(queue, 'java', { inUse: inUse([[8361, 'scene'], [8261, 'route']]), maxRuns: 2 }), -1);
    assert.equal(pickJob(queue, 'java', { inUse: inUse([[8361, 'scene']]), maxRuns: 2 }), 1);
    // At the scene cap a slot can still take a route.
    assert.equal(pickJob(queue, 'java', { inUse: inUse([[8361, 'scene'], [8362, 'scene']]), sceneCap: 2 }), 2);
    assert.equal(pickJob(queue, 'bedrock', { inUse: inUse([[8361, 'scene'], [8362, 'scene']]), sceneCap: 2 }), -1);
    assert.equal(pickJob(queue, 'java', { inUse: inUse([[8261, 'route']]), sceneCap: 1 }), 1, 'routes do not count against the scene cap');
});
