// SPDX-License-Identifier: CC0-1.0
// The fleet runner's planning (tests/live/fleet.js), kept apart from its ssh and process handling so it can be
// tested: which scene jobs a suite makes, the order jobs go out in, whether a scene passed, and whether a
// machine may start another run.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { SUITES, VIEWS, TYPICAL_MINUTES, SIZES, FAIR_OFF, RISKY, RISKY_RUNS, OLDER_JAVA } from '../live/live_suites.js';

/**
 * One scene job for each script of each suite, with each view: the whole suite, spread over the fleet. And one
 * more, with fair play off, for each script of the suite named in FAIR_OFF.
 * @param {string[]} suites - 'java', 'bedrock'
 * @param {string[]} views - 'narrow', 'all'
 * @param {string[]} [fairOff] - the scripts also run with fair play off
 */
export function suiteJobs(suites, views, fairOff = FAIR_OFF) {
    for (const suite of suites) if (!SUITES[suite]) throw new Error(`--suite= takes java or bedrock, not "${suite}"`);
    for (const view of views) if (!VIEWS.includes(view)) throw new Error(`--views= takes narrow or all, not "${view}"`);
    const jobs = [];
    for (const edition of suites) {
        for (const view of views) {
            for (const scene of SUITES[edition]) jobs.push({ edition, scene, args: [], label: scene, view, size: sizeOf(scene), run: 1 });
        }
        for (const scene of fairOff.filter(name => SUITES[edition].includes(name)))
            jobs.push({ edition, scene, args: ['--fair=off'], label: `${scene} (fair off)`, view: 'all', size: sizeOf(scene), run: 1 });
    }
    return jobs;
}

/**
 * The short check of the Java version before the current one (live_suites.js, OLDER_JAVA): one job for each of
 * its scripts, with the version to play in `version`.
 * @param {{version: string, scenes: {scene: string, args?: string[]}[]}} [older]
 */
export function olderJavaJobs({ version, scenes } = OLDER_JAVA) {
    return scenes.map(({ scene, args = [] }) => ({ edition: 'java', scene, args, label: `${[scene, ...args].join(' ')} (${version})`, view: 'narrow', size: sizeOf(scene), run: 1, version }));
}

/**
 * The jobs that run each risky script and route many times (live_suites.js, RISKY). They are marked `risky`, and
 * a round keeps their results apart from its own scenes and trips: a release's route record counts the same
 * number of trips of every route.
 * @param {string[]} editions - 'java', 'bedrock'
 * @param {object} [options]
 * @param {string} [options.view] - the view the scenes run with
 * @param {object[]} [options.risky]
 * @param {number} [options.runs]
 */
export function riskyJobs(editions, { view = 'narrow', risky = RISKY, runs = RISKY_RUNS } = {}) {
    for (const edition of editions) if (!SUITES[edition]) throw new Error(`--risky= takes java or bedrock, not "${edition}"`);
    if (!Number.isInteger(runs) || runs < 1) throw new Error(`--risky-runs= takes a whole number of runs, 1 or more, not "${runs}"`);
    return risky.filter(({ edition }) => editions.includes(edition)).flatMap(({ edition, scene, route }) => Array.from({ length: runs }, (_, i) => (scene
        ? { edition, scene, args: [], label: scene, view, size: sizeOf(scene), run: i + 1, risky: true }
        : { edition, route, run: i + 1, risky: true })));
}

/**
 * What a round of the risky ones came to, one line for each: of so many runs, how many passed or arrived, then
 * each step that failed and how often, and the deaths and long falls of a route's trips. A run that gave no result
 * counts among the runs, so that "11 of 12" always says one of the twelve did not make it.
 * @param {object[]} results - the results marked `risky`, scenes and trips
 * @returns {string[]}
 */
export function riskyLines(results) {
    const lines = [];
    for (const group of Map.groupBy(results.filter(r => r.kind === 'scene'), r => `${r.edition} ${r.label} (${r.view})`)) {
        const [name, runs] = group;
        lines.push(`${name}: passed ${runs.filter(r => r.passed).length} of ${runs.length}`, ...triesLines(runs).map(line => `  ${line}`));
        const failures = new Map();
        for (const run of runs.filter(r => !r.passed)) {
            const steps = run.steps.filter(step => step.status === 'failed').map(step => step.name);
            for (const what of steps.length ? steps : [String(run.why ?? '').slice(0, 160)]) failures.set(what, [...(failures.get(what) ?? []), run]);
        }
        for (const [what, failed] of failures) lines.push(`  failed ${failed.length} of ${runs.length}: ${what}`, ...failed.map(run => `    ${run.log}`));
    }
    for (const [name, trips] of Map.groupBy(results.filter(r => r.kind !== 'scene'), r => `${r.edition} ${r.route}`)) {
        const runs = new Set(trips.map(trip => trip.run)).size;
        const total = count => trips.reduce((sum, trip) => sum + count(trip), 0);
        const legs = ['there', 'back'].map(leg => [leg, trips.filter(trip => trip.leg === leg)]);
        // The way back is only walked by a trip that got there, so it is counted of those.
        const [there, back] = legs.map(([leg, walked]) => `${leg} ${walked.filter(trip => trip.arrived).length} of ${leg === 'there' ? runs : walked.length}`);
        lines.push(`${name}: arrived ${there}, ${back}; deaths ${total(trip => trip.deaths ?? 0)}, ${fallsText(trips)}${iceText(trips)}`);
        for (const trip of trips.filter(trip => !trip.arrived || fellHard(trip).length)) {
            const what = [trip.error ?? (trip.arrived ? '' : trip.deaths ? 'died' : `missed by ${trip.left}`), fellHard(trip).length ? fallsText([trip]) : ''].filter(Boolean).join(', ');
            lines.push(`  run ${trip.run} ${trip.leg ?? ''}: ${what}`, `    ${trip.log}`);
        }
    }
    return lines;
}

/** How often each step made many times in a run (--repeat=, step_repeat.js) passed, over all the runs of a scene. */
export function triesLines(runs) {
    const steps = new Map();
    for (const { name, tries } of runs.flatMap(run => run.steps ?? [])) {
        if (!tries) continue;
        const sum = steps.get(name) ?? { made: 0, passed: 0 };
        steps.set(name, { made: sum.made + tries.made, passed: sum.passed + tries.passed });
    }
    return [...steps].map(([name, { made, passed }]) => `passed ${passed} of ${made} tries: ${name}`);
}

const fellHard = trip => (trip.falls ?? []).filter(fall => !fall.inWater);

/**
 * The drops of five blocks and more of a group of trips. A route plans one into deep water, as a player jumps off a cliff
 * into a lake, and it hurts nobody: those are told apart, as dives.
 */
export function fallsText(trips) {
    const hard = trips.flatMap(fellHard).length, dives = trips.flatMap(trip => trip.falls ?? []).length - hard;
    return `long falls ${hard}${dives ? `, dives ${dives}` : ''}`;
}

/** What the ice did on a group of trips, for the end of its line: nothing where no trip met any (ice_watch.js). */
export function iceText(trips) {
    const sum = key => trips.reduce((total, trip) => total + (trip.ice?.[key] ?? 0), 0);
    const [cracked, broke, icicles] = [sum('cracked'), sum('broke'), sum('icicles')];
    return cracked || broke || icicles ? `  ice cracked ${cracked}, gave way ${broke}, icicles down ${icicles}` : '';
}

const EDITION_NAMES = { java: 'Java Edition', bedrock: 'Bedrock Edition' };

/**
 * Checks that a --scene= script can run on the edition asked for. A script in only the other edition's suite is
 * made for that edition's server, and is refused, naming the ones of this edition's suite it may have been
 * meant as. A script in neither suite (a bench, a probe) is taken as it is.
 * @param {string} edition - 'java', 'bedrock'
 * @param {string} script - the script's name, without .js
 * @param {{java: string[], bedrock: string[]}} [suites] - each edition's scripts; the real suites if left out
 */
export function sceneFor(edition, script, suites = SUITES) {
    if (!suites[edition]) throw new Error(`the edition is java or bedrock, not "${edition}"`);
    const other = edition === 'java' ? 'bedrock' : 'java';
    if (suites[edition].includes(script) || !suites[other].includes(script)) return;
    const stem = script.replace(/^bedrock_/, '').replace(/_scenarios$/, '');
    const like = suites[edition].filter(name => name.includes(stem) || stem.includes(name.replace(/^bedrock_/, '').replace(/_scenarios$/, '').replace(/s$/, '')));
    throw new Error(`${script} is one of ${EDITION_NAMES[other]}'s scripts, not ${EDITION_NAMES[edition]}'s`
        + (like.length ? `: for ${edition}, ${like.join(' or ')}` : ''));
}

/**
 * The model a scene's run plays with, when its own arguments ask for a real one: the name after --model=, beside
 * --live-model. Null for a run that asks no model, which is every run unless its arguments say so.
 * @param {string[]} args - the scene job's own arguments
 */
export function sceneModel(args) {
    if (!args.includes('--live-model')) return null;
    return args.find(arg => arg.startsWith('--model='))?.slice('--model='.length) || null;
}

/**
 * One route job for each run of each route on each edition: every route there is, spread over the fleet.
 * @param {string[]} editions - 'java', 'bedrock'
 * @param {{name: string, editions?: string[]}[]} routes - the routes there are
 * @param {number} runs - how many trips of each route on each edition
 * @param {(route: object, edition: string) => boolean} [isOn] - whether an edition's land has a route
 */
export function allRouteJobs(editions, routes, runs, isOn = (route, edition) => !route.editions || route.editions.includes(edition)) {
    for (const edition of editions) if (!SUITES[edition]) throw new Error(`--routes= takes java or bedrock, not "${edition}"`);
    if (!Number.isInteger(runs) || runs < 1) throw new Error(`--route-runs= takes a whole number of trips, 1 or more, not "${runs}"`);
    const jobs = [];
    for (const edition of editions) {
        for (const route of routes) {
            if (!isOn(route, edition)) continue;
            for (let run = 1; run <= runs; run++) jobs.push({ edition, route: route.name, run });
        }
    }
    return jobs;
}

/** How much of a machine a script needs to itself: 1 (one run's share), 'half' or 'all' (live_suites.js). */
export const sizeOf = script => SIZES[script] ?? 1;

/**
 * A job's share of a machine that runs `capacity` at once: one run, or half (rounded up) or all of them. A
 * machine smaller than a job's share is the whole machine, so a quiet slow machine still runs it.
 */
export function weightOf(size, capacity) {
    if (size === 'all') return capacity;
    if (size === 'half') return Math.max(1, Math.ceil(capacity / 2));
    return 1;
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
        if (round.slow) continue; // slowed on purpose (fleet.js, --slow): no measure of how long a scene takes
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
 * typical length when it runs whole or on another game version (where a part of one is taken as the whole). Infinity when nothing is known, so an unknown scene goes out early rather
 * than last.
 */
export function expectedMinutes(job, history) {
    const runs = history.get(`${job.edition}:${job.label}:${job.view ?? 'narrow'}`)
        ?? VIEWS.map(view => history.get(`${job.edition}:${job.label}:${view}`)).find(Boolean);
    if (runs?.length) return middle(runs);
    if ((job.label === job.scene || job.version) && TYPICAL_MINUTES[job.scene]) return TYPICAL_MINUTES[job.scene];
    return Infinity;
}

/**
 * The order the jobs go out in: scenes before routes (they are usually what is being waited on); the ones that
 * need a whole machine first, then those that need half, while the machines are still empty; and then the
 * longest first, so the short ones fill the slots the long ones free at the end instead of a long one started
 * last keeping the round going alone. A new list; the one given is left as it is.
 * @param {object[]} jobs
 * @param {{sceneMinutes: (job: object) => number, routeMinutes: (job: object) => number}} lengths
 */
export function orderJobs(jobs, { sceneMinutes, routeMinutes }) {
    const length = job => (job.scene ? sceneMinutes(job) : routeMinutes(job));
    const rank = job => ({ all: 2, half: 1 })[job.size] ?? 0;
    return [...jobs].sort((a, b) => (Boolean(b.scene) - Boolean(a.scene)) || (rank(b) - rank(a)) || (length(b) - length(a)));
}

/**
 * Whether a scene passed, from its exit code and the JSON lines it printed, and why not. The scripts end in
 * different ways (a count of steps, of scenarios, of smelts passed, or no summary at all), so the exit code
 * decides; a summary that says failed fails it too. The steps are the lines with a name and
 * a status; the summary is the last line with a status or a summary and no name.
 * @param {number|null} code - null when the run was given up
 * @param {object[]} lines
 * @param {string[]} [tail] - the last lines of its log, for a failure with nothing else to show
 */
export function readScene(code, lines, tail = []) {
    const steps = lines.filter(line => line.name && line.status);
    const summary = [...lines].reverse().find(line => !('name' in line) && ('status' in line || 'summary' in line)) ?? null;
    const passed = code === 0 && summary?.status !== 'failed';
    const failedSteps = steps.filter(step => step.status === 'failed').map(step => `${step.name}: ${String(step.error ?? '').slice(0, 300)}`);
    const why = passed ? '' : failedSteps.join('; ') || summary?.error
        || tail.map(line => line.trim()).filter(Boolean).join(' | ') || `exit ${code ?? 'none, given up'}`;
    return { passed, summary, steps, why };
}

/** Whether a live script starts the whole bot (tests/helpers/whole_agent.js), by what it imports. */
export function startsWholeBot(script) {
    if (!wholeBot.has(script)) wholeBot.set(script, /whole_agent\.js/.test(readFileSync(new URL(`../live/${script}.js`, import.meta.url), 'utf8')));
    return wholeBot.get(script);
}
const wholeBot = new Map();

/**
 * Which job of the queue a free slot of this edition takes. A machine runs at most `capacity` runs' worth at
 * once (its maxRuns), of either edition and any round, a job that needs half or all of it counting as that
 * many, and at most `sceneCap` scenes; at the scene cap a slot can still take a route.
 *
 * A job that needs more than is free could wait for good while single runs keep taking the room as it frees.
 * So the first slot to find one that doesn't fit holds its machine for it (`reserve`): the machine takes nothing
 * else until that job fits there, while the other machines go on. A machine holds for one job at a time, and a
 * job is held for by one machine.
 *
 * A script that starts the whole bot (startsWholeBot) never runs twice at once on one machine, its other view, say:
 * it keeps the bot in a folder named for it, the same for every run, and one run clearing it away at its end broke
 * the other. The other scripts keep nothing the next run of them uses, so one asked for many times runs side by
 * side, as routes do, each in its own world.
 * @param {object[]} queue - jobs with `id`, `edition`, `size` and, for a scene, `scene`
 * @param {object} state
 * @param {string} state.edition - the slot's
 * @param {string} state.machine - the slot's machine's name
 * @param {number} state.capacity - how many runs the machine takes at once
 * @param {Map<number, {kind: 'scene'|'route', weight: number, script?: string}>} state.inUse - the runs going on
 *   the machine now, by slot port, a scene with its script's name
 * @param {number} [state.sceneCap]
 * @param {Map<number, string>} [state.reservations] - job id to the machine holding for it
 * @returns {{index: number, reserve?: number}} the job's place in the queue (-1 to wait), and a job for this
 *   machine to start holding for
 */
export function chooseJob(queue, { edition, machine, capacity, inUse, sceneCap = Infinity, reservations = new Map() }) {
    const runs = [...inUse.values()];
    const used = runs.reduce((sum, run) => sum + run.weight, 0);
    const scenes = runs.filter(run => run.kind === 'scene').length;
    const running = new Set(runs.map(run => run.script).filter(Boolean));
    const clash = job => Boolean(job.scene) && running.has(job.scene) && startsWholeBot(job.scene);
    const fits = job => used + weightOf(job.size, capacity) <= capacity && (!job.scene || scenes < sceneCap);
    const held = [...reservations].find(([, name]) => name === machine)?.[0];
    if (held !== undefined) {
        const index = queue.findIndex(job => job.id === held);
        if (index >= 0) return { index: queue[index].edition === edition && !clash(queue[index]) && fits(queue[index]) ? index : -1 };
    }
    for (let index = 0; index < queue.length; index++) {
        const job = queue[index];
        if (job.edition !== edition || clash(job)) continue;
        if (fits(job)) return { index };
        if ((job.size ?? 1) !== 1 && held === undefined && !reservations.has(job.id)) return { index: -1, reserve: job.id };
    }
    return { index: -1 };
}

/**
 * A name for a set of libraries, from what makes it: package.json, package-lock.json and the patches. Each
 * machine keeps the sets it has installed under these names, and installs one only the first time a round asks
 * for it. A release changes the version in the package files and nothing else, so the version is left out of
 * the name: a release alone needs no new install.
 * @param {Map<string, string>} files - path in the checkout to its text
 */
export function libraryName(files) {
    const hash = createHash('sha256');
    for (const name of [...files.keys()].sort()) {
        let text = files.get(name);
        if (name === 'package.json' || name === 'package-lock.json') {
            const json = JSON.parse(text);
            delete json.version;
            if (json.packages?.['']) delete json.packages[''].version;
            text = JSON.stringify(json);
        }
        hash.update(name).update('\0').update(text).update('\0');
    }
    return hash.digest('hex').slice(0, 12);
}

/**
 * The libraries a lock file takes from a Git commit rather than a release (the pins), as name#commit, to say
 * which a round ran on.
 * @param {string} lockText - package-lock.json
 */
export function pinsOf(lockText) {
    const pins = new Set();
    for (const [where, entry] of Object.entries(JSON.parse(lockText).packages ?? {})) {
        if (!where.includes('node_modules/') || !/^git/.test(entry.resolved ?? '')) continue;
        pins.add(`${where.slice(where.lastIndexOf('node_modules/') + 'node_modules/'.length)}#${(entry.resolved.split('#')[1] ?? '').slice(0, 7)}`);
    }
    return [...pins].sort();
}

/**
 * The kept lands that are not the same copy on every machine that holds one. The trips of a round compare only
 * when they cross the same land, and a land each machine made for itself can differ from the others'.
 * @param {{machine: string, land: string, print: string|null}[]} prints - each machine's fingerprint of each
 *   land's files, null where it holds no copy yet
 * @returns {{land: string, copies: string[][]}[]} for each land held in more than one version: the machines
 *   holding each version, the version most machines hold first
 */
export function landsThatDiffer(prints) {
    const lands = new Map();
    for (const { machine, land, print } of prints) {
        if (!print) continue;
        if (!lands.has(land)) lands.set(land, new Map());
        const copies = lands.get(land);
        copies.set(print, [...(copies.get(print) ?? []), machine]);
    }
    return [...lands].filter(([, copies]) => copies.size > 1)
        .map(([land, copies]) => ({ land, copies: [...copies.values()].sort((a, b) => b.length - a.length) }));
}

/**
 * Which copies make every machine hold the same kept land: for each land, the machine to copy it from and the ones
 * to copy it to. The copy most machines hold is the one kept, taken from this machine when it holds that one, which
 * saves bringing it here first. A land nobody holds is made on the first machine given, and copied from there.
 * @param {{machine: string, land: string, print: string|null}[]} prints - each machine's fingerprint of each
 *   land's files, null where it holds no copy yet
 * @param {{here?: string}} [options] - the name of the machine fleet.js runs on
 * @returns {{land: string, from: string, make: boolean, missing: string[], differing: string[]}[]} the lands that
 *   need anything done: `missing` are the machines without a copy, `differing` those whose copy is another one
 */
export function landPlan(prints, { here = null } = {}) {
    const plans = [];
    for (const [land, held] of Map.groupBy(prints, ({ land }) => land)) {
        const without = held.filter(({ print }) => !print).map(({ machine }) => machine);
        const copies = [...Map.groupBy(held.filter(({ print }) => print), ({ print }) => print).values()].map(copy => copy.map(({ machine }) => machine))
            .sort((a, b) => b.length - a.length);
        if (!copies.length) {
            plans.push({ land, from: without[0], make: true, missing: without.slice(1), differing: [] });
        } else if (without.length || copies.length > 1) {
            plans.push({ land, from: copies[0].includes(here) ? here : copies[0][0], make: false, missing: without, differing: copies.slice(1).flat() });
        }
    }
    return plans;
}

/**
 * Machines in the order a job that takes all the CPU it can get does best on them, the best first: by how much each runs at
 * once, shared with what it is doing now. An idle small machine so comes after a big one that is full, which still
 * gives the job half of a great deal.
 * @param {{name: string, capacity: number, used: number, load: number, cores: number}[]} machines - `used` is how
 *   many runs' worth it has going, of `capacity`; `load` its load average, over `cores`
 */
export function byRoom(machines) {
    const room = ({ capacity, used, load, cores }) => capacity / (1 + Math.max(used / capacity, load / cores));
    return [...machines].sort((a, b) => room(b) - room(a));
}

/**
 * What a run of the unit tests came to, from its exit code and its output (node --test's, in either of its forms).
 * @returns {{passed: boolean, counts: string, failed: string[]}} the counts as one line, and each test that failed
 */
export function readUnit(code, out) {
    const count = name => new RegExp(`^(?:#|ℹ) ${name} (\\d+)$`, 'm').exec(out)?.[1];
    const [pass, fail] = [count('pass'), count('fail')];
    const failed = [...out.matchAll(/^\s*(?:not ok \d+ - |✖ )(.+)$/gm)].map(([, test]) => test.replace(/ \([\d.]+ms\)$/, '')).filter(test => test !== 'failing tests:');
    return { passed: code === 0 && fail === '0', counts: pass === undefined ? '' : `${pass} passed, ${fail} failed`, failed: [...new Set(failed)] };
}

/** What a run's script says first on its machine, once it has its slot. */
export const RUN_BEGINS = '[fleet] the run begins';
/** What it says last, with its exit code after it. */
export const RUN_OVER = '[fleet] the run is over: ';
/** What it says of a run that it ended itself. */
export const PAST_LIMIT = '[fleet] ended: past its time limit';
const ENDED_THERE = [129, 137, 143]; // the exit codes of a hang-up, a kill -9 and a kill

/** The exit code a run's script gave, by what came back from its machine. Null when it never came to its end. */
export function exitOf(out) {
    const said = out.split('\n').find(line => line.startsWith(RUN_OVER));
    return said ? Number(said.slice(RUN_OVER.length)) : null;
}

/** Whether a run never began: its machine couldn't be reached. */
export const neverBegan = out => !out.includes(RUN_BEGINS);

/**
 * Whether a run was lost with its machine, and so says nothing of what it was to test: the connection dropped or its
 * shell went before it was over, as when the computer is shut down, or somebody ended it there.
 */
export const wasLost = out => exitOf(out) === null || (ENDED_THERE.includes(exitOf(out)) && !out.includes(PAST_LIMIT));
