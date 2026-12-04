// SPDX-License-Identifier: CC0-1.0
// The fleet runner's planning (tests/live/fleet.js), kept apart from its ssh and process handling so it can be
// tested: which scene jobs a suite makes, the order jobs go out in, whether a scene passed, and whether a
// machine may start another run.
import { SUITES, VIEWS, TYPICAL_MINUTES } from '../live/live_suites.js';

/**
 * One scene job for each script of each suite, with each view: the whole suite spread over the fleet, as
 * java_all.js and bedrock_all.js run it on one machine.
 * @param {string[]} suites - 'java', 'bedrock'
 * @param {string[]} views - 'narrow', 'all'
 */
export function suiteJobs(suites, views) {
    for (const suite of suites) if (!SUITES[suite]) throw new Error(`--suite= takes java or bedrock, not "${suite}"`);
    for (const view of views) if (!VIEWS.includes(view)) throw new Error(`--views= takes narrow or all, not "${view}"`);
    const jobs = [];
    for (const edition of suites) {
        for (const view of views) {
            for (const scene of SUITES[edition]) jobs.push({ edition, scene, args: [], label: scene, view, run: 1 });
        }
    }
    return jobs;
}

/**
 * How long each scene took in the rounds given (round files, as fleet.js saves them): minutes, by edition,
 * label and view. A run from before views were recorded ran with the narrow view.
 * @param {object[]} rounds
 * @returns {Map<string, number[]>}
 */
export function sceneHistory(rounds) {
    const history = new Map();
    for (const round of rounds) {
        for (const run of round.sceneRuns ?? []) {
            if (!Number.isFinite(run.minutes)) continue;
            const key = `${run.edition}:${run.label}:${run.view ?? 'narrow'}`;
            if (!history.has(key)) history.set(key, []);
            history.get(key).push(run.minutes);
        }
    }
    return history;
}

const middle = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/**
 * How many minutes a scene job is expected to take, to order the jobs by: the middle of its past runs with
 * the same view, else with the other view (the view changes a scene's length little), else the script's
 * typical length when it runs whole. Infinity when nothing is known, so an unknown scene goes out early rather
 * than last.
 */
export function expectedMinutes(job, history) {
    const runs = history.get(`${job.edition}:${job.label}:${job.view ?? 'narrow'}`)
        ?? VIEWS.map(view => history.get(`${job.edition}:${job.label}:${view}`)).find(Boolean);
    if (runs?.length) return middle(runs);
    if (job.label === job.scene && TYPICAL_MINUTES[job.scene]) return TYPICAL_MINUTES[job.scene];
    return Infinity;
}

/**
 * The order the jobs go out in: scenes before routes (they are usually what is being waited on), and within
 * each the longest first, so the short ones fill the slots the long ones free at the end instead of a long one
 * started last keeping the round going alone. A new list; the one given is left as it is.
 * @param {object[]} jobs
 * @param {{sceneMinutes: (job: object) => number, routeMinutes: (job: object) => number}} lengths
 */
export function orderJobs(jobs, { sceneMinutes, routeMinutes }) {
    const length = job => (job.scene ? sceneMinutes(job) : routeMinutes(job));
    return [...jobs].sort((a, b) => (Boolean(b.scene) - Boolean(a.scene)) || (length(b) - length(a)));
}

/**
 * Whether a scene passed, from its exit code and the JSON lines it printed, and why not. The scripts end in
 * different ways (a count of steps, of scenarios, of smelts passed, or no summary at all), so the exit code
 * decides, as in java_all.js; a summary that says failed fails it too. The steps are the lines with a name and
 * a status; the summary is the last line with a status or a summary and no name.
 * @param {number|null} code - null when the run was given up
 * @param {object[]} lines
 * @param {string[]} [tail] - the last lines of its log, for a failure with nothing else to show
 */
export function readScene(code, lines, tail = []) {
    const steps = lines.filter(line => line.name && line.status);
    const summary = [...lines].reverse().find(line => !('name' in line) && ('status' in line || 'summary' in line)) ?? null;
    const passed = code === 0 && summary?.status !== 'failed';
    const failedSteps = steps.filter(step => step.status === 'failed').map(step => `${step.name}: ${String(step.error ?? '').slice(0, 120)}`);
    const why = passed ? '' : failedSteps.join('; ') || summary?.error
        || tail.map(line => line.trim()).filter(Boolean).join(' | ') || `exit ${code ?? 'none, given up'}`;
    return { passed, summary, steps, why };
}

/**
 * Which job of the queue a free slot of this edition takes, or -1 to wait. A machine runs at most `maxRuns` at
 * once, of either edition and any round, and at most `sceneCap` scenes among them; at the scene cap a slot can
 * still take a route.
 * @param {object[]} queue
 * @param {string} edition
 * @param {{inUse: Map<number, 'scene'|'route'>, maxRuns?: number, sceneCap?: number}} limits - inUse: the runs
 *   going on the machine now, by slot port
 */
export function pickJob(queue, edition, { inUse, maxRuns = Infinity, sceneCap = Infinity }) {
    if (inUse.size >= maxRuns) return -1;
    const scenes = [...inUse.values()].filter(kind => kind === 'scene').length;
    return queue.findIndex(job => job.edition === edition && (!job.scene || scenes < sceneCap));
}
