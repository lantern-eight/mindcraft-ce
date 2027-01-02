// SPDX-License-Identifier: CC0-1.0
// Runs the routing head-to-head and the live scenes across several machines at once, and gathers the results
// into one table. No model calls, free to run.
//   node tests/live/fleet.js --jobs=java:lake:6,bedrock:mountain:4 [--machines=fleet.json] [--contender=ours]
//        [--kit=dirt] [--view=all] [--planner=tiles] [--night] [--no-reflexes] [--name=round] [--code-java=ref] [--no-sync] [--any-land] [--only=pc-1,pc-2] [--dry-run]
//        [--scene=java:legs_scenarios:3:--only=8 --scene=bedrock:legs_scenarios:2 ...] [--scene-minutes=40]
//        [--suite=java,bedrock] [--views=narrow,all] [--scene-cap=4]
//        [--routes=java,bedrock] [--route-runs=2] [--risky[=bedrock]] [--risky-runs=12] [--copy-land]
//        [--slow[=2]]
//        [--maps[=map,profile,heat,timeline,closeups,html]] [--machine-names] [--keep]
//   node tests/live/fleet.js --unit[=each] [--unit-files=tests/a.test.js,tests/b.test.js] [--machines=fleet.json] [--only=pc-1]
//   node tests/live/fleet.js --prune       (only clears away rounds past their 30 days, as every round does)
//
// --suite= runs whole suites, spread over the fleet: every script of each suite named
// (tests/live/live_suites.js) is a scene job of its own, once with each view in --views= (both if left out).
// Java's also plays a few scripts once on the game version before the current one (OLDER_JAVA there), which the
// table shows apart. MC_TEST_VERSION in fleet.js's own environment picks the Java version of everything else in
// a round.
// The round exits 1 if any scene failed. A release runs both suites both ways:
//   node tests/live/fleet.js --suite=java,bedrock
//
// --routes= runs every route there is (routing_meter.js) on the editions named, --route-runs= trips of each (2
// if left out). The routes are a yardstick, not a check: a trip over natural land can miss, the table says
// how many arrived, and a miss doesn't change how the round exits. A release runs them all once, to read:
//   node tests/live/fleet.js --routes=java,bedrock
//
// --risky runs the scripts and routes a bug that comes and goes shows itself in (live_suites.js, RISKY, which says
// why each is there), --risky-runs= times each (12 if left out), on every edition or the ones it names. Alone or
// beside a suite or the routes: what they came to is told at the end as so many of 12, and their trips are kept in
// the round's file apart from its own (`riskyTrips`), so a route round's record counts what it always does. A
// scene of them that failed even once fails the round. It is for looking into such a bug, no part of a release.
//   node tests/live/fleet.js --risky
//
// Java's routes need the same kept land on every machine: a round copies it to a machine that has none, and
// --copy-land also puts the copy most machines hold in place of one that differs.
//
// To run one step of a scene many times, which finds such a bug soonest, name the step to the script and repeat it:
//   node tests/live/fleet.js --scene=bedrock:neighbor_scenarios:12:--only=pillar
// and with --repeat=10 after it, for a script that takes it (tests/helpers/step_repeat.js), each run makes the step
// ten times on its one server, so that is 120 tries for the price of twelve server starts.
//
// --slow holds each run to one core of its machine, bot and server both, with two busy programs on that core beside
// it (--slow=4 for four; tests/helpers/slow_core.js): a home computer that is full of other things. It is for finding a
// bug that shows only when things run slowly, and is no part of a release: every run takes longer, and a timed scene
// can fail by it with nothing wrong. Give it the scene or the route the bug was seen in:
//   node tests/live/fleet.js --scene=bedrock:mining_scenarios:12:--only=cane --slow
// The rest of the machine stays free, so a machine takes a slow run for each of its cores but one. It needs Linux
// (or WSL): the machines that have no way to hold a program to a core sit the round out. How long scenes take is not
// learned from a slow round, and round_check.js records none for a release.
//
// --unit runs the unit tests (`npm test`) of this checkout as it is, uncommitted changes and all, on the machine that has
// the most to give them at the moment, and exits with their code; --unit=each runs them on every machine. For a
// checkout on a small or busy computer, where they take long and the ones that go by the clock can fail. Only some
// test files: --unit-files=. It is a round of its own, with no scenes or routes in it. While the tests run they count
// as half of what their machine runs at once, so other rounds leave them that room. The whole output is kept in the
// round's folder.
//
// --maps draws the round's pictures when it ends (tests/live/route_map.js, which says what each is), in
// server_data/route-maps/<name>/; with kinds after it, only those. Off by default: a round is measured the
// same with or without it. With --table, it draws the rounds named there instead. The pictures call each
// machine by its number in fleet.json (or the "label" given it there), so they can be passed on as they are;
// --machine-names shows the names instead.
// Each job is an edition, a route and how many runs of it. Every run is a job of its own (one run of
// routing_head_to_head.js or bedrock_routing_head_to_head.js, there and back), handed to the next free slot of
// a machine that runs that edition, so a long route on a slow machine doesn't hold up the rest. Every run
// starts its own server, on either edition (a Bedrock one in Docker, so a machine that runs Bedrock needs it). A
// Bedrock slot can instead name a test server of its own in `slotEnv` (BEDROCK_TEST_HOST and the rest), which
// the script resets before each trip (bedrock_routing_head_to_head.js says what that server must be). NEVER
// point a Bedrock slot at a world worth keeping.
//
// A scene job (--scene=edition:script:runs[:arguments], as many as wanted) runs any other live script of
// tests/live/ whole, that many times, in the same slots: a Java one is given the slot's own server port
// (--port=), a Bedrock one starts its own server, or is pointed at the slot's test server when it names one,
// whose world it builds on and tears down (the slot's reset command, when it has one, puts that world back and
// starts the server first; the routes reset it before each trip too, so a scene leaves nothing they see). The arguments after the third
// colon are passed on, split at spaces; a scene they ask to play with a real model (`--live-model --model=<name>`,
// paid: ask first) is handed that model's key in its environment, as a model's route is. What comes back is the script's own JSON lines: each step's and its
// summary. A scene passed when it exited 0 and its summary doesn't say failed (the scripts end in different
// ways). Each runs with the view --view= names (narrow if left out), and is given a port of the slot's own for a
// MindServer too (--mind-port=), for the scripts that start the whole agent. Scenes are handed out before the routes, since they are short and usually
// what is being waited on, the longest first: the middle of a scene's runs in the rounds kept in server_data/,
// or its typical length (live_suites.js) before it has any.
//
// The machines are in a JSON file kept out of the repository (fleet.json is in .gitignore), since it names
// them; tests/live/fleet.example.json shows the shape. With none, the fleet is the machine fleet.js is started on,
// alone, sized from its cores and memory (soloFleet below). Each machine is reached over ssh, or is this one
// ("local": true), and has a checkout for each edition it runs. Before the runs, this checkout's `src/`,
// `tests/`, `main.js` and `settings.js` are copied (rsync) into a folder of the round's own in each of them,
// server_data/fleet-code/<name>/<edition>/, so every machine runs the code as it is here, uncommitted changes and all.
// The runs start in that folder, so a script that starts the bot with `node main.js` starts the round's code
// too; the folder links to the checkout's server_data/ (the jar cache, the worlds, the logs) and other
// top-level folders (profiles/, bots/).
//
// The libraries go with the round as well. Each edition's set is its package.json, package-lock.json and
// patches/, from --libs-java= and --libs-bedrock= (a folder, or a Git ref such as origin/main). Left out, both
// editions take this checkout's, uncommitted changes and all: both editions run on the same libraries
// (docs/library-forks.md), so the set a change is tried with is the one here. A set is named by its
// contents (fleet_plan.js, libraryName) and installed on a machine (npm ci, in server_data/fleet-libs/<name>/)
// the first time a round asks it for that set, and the round's folder links to it. So every machine runs the
// same libraries, a pin is tried by changing the package files here, and rounds on different pins can overlap.
// A set no round has used for a day is removed: each is a whole install, and a pin being tried leaves one for
// every version of it. --no-sync runs each checkout's own code and libraries.
//
// --code-java= and --code-bedrock= (a Git ref) take an edition's `src/`, `main.js` and `settings.js` from that ref
// instead of this checkout, and its `profiles/` (the prompts the agent is given), with `tests/` still from here: so
// the routing head-to-head can measure a plain Mindcraft-CE checkout (its `stock` and `theirs` contenders) on the
// libraries --libs-java= names.
//
// Rounds can overlap. A round's code is its own copy, so a second round can start while the first is still
// finishing, with the next fix in it: each slot takes a run only while no other round is using it. A slot
// is busy while a head-to-head run on its ports is going on its machine (asked of the machine itself, so a
// round started by an older copy of this script counts too), or while another round on this machine holds
// its lock in the temporary folder (mindcraft-fleet-locks/), which rounds from every checkout here share. And a run's script takes its slot's lock on the machine itself (/tmp/mindcraft-fleet-slot-<port>) before it starts anything, so rounds started from anywhere, in the same moment, never run in one slot together: a run that finds it taken goes back in the queue. A machine can also have a limit on its runs at once (`maxRuns` in
// fleet.json), counted over both editions and every round, so it has more slots than it runs at once and they
// take whatever work is waiting; and --scene-cap= keeps the scenes on any one machine to that many, for timed
// scenes a crowded machine can fail. A script that fails when the CPU is crowded is sized in live_suites.js
// (SIZES): it takes half or all of a machine's runs at once, so that share stays free while it runs. Those go
// out first, and a machine without room for one holds for it, taking nothing new until it fits. A slot that is busy is asked again every 20 s, so a round starts on
// the slots that are free and takes on the others as the round before lets them go. The longest routes are
// handed out first, so that the short ones fill in at the end instead of leaving machines idle while one
// long run finishes.
//
// A machine that doesn't answer when the round starts is left out, by name, and the round goes on with the others. It is
// asked again every two minutes (--look-again=, seconds) and taken on once it is back, with the code as it was when the
// round started. A --slow round and the unit tests go on without it.
//
// A machine that goes away later, because it is shut down, sleeps or drops off the network, fails nothing. The runs it
// had go back in the queue for any machine, as one does that somebody ended there, and it is given no more until it answers
// again. Only a run lost three times counts as failed, since it may be what takes its machine down. The unit tests
// begin anew on the next machine.
//
// Starts on one machine are spaced out (`stagger`, seconds): a Java server starting takes a lot of CPU for a
// while, and two starting together on a slower machine ran past the script's wait for them. A round's results
// are kept here, in a folder of its own (git ignores server_data): server_data/fleet-rounds/<name>/<name>.json
// holds every run's result with which machine and slot ran it, and logs/ each run's whole log, brought back as
// the run ends and then removed from its machine. So a machine keeps nothing of a run; what it keeps are caches
// (the server jar, the Docker image, the seeded land, the library sets). A round's folder is removed 30 days
// after the round, by the next round to start here (or --prune), unless it holds a file named `keep` (--keep
// makes one); route maps (server_data/route-maps/) go after 30 days the same way. On the machines, a log that
// never came back (its connection dropped) goes after a week, and a trip's world left by a killed run after a
// day. The table at the end is summarize()'s (routing_meter.js), by edition, plus deaths, long falls and dives into water.
import { spawn, spawnSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { cpSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import { tempDir } from '../helpers/temp_dir.js';
import { GAME_VERSION } from '../helpers/game_version.js';
import path from 'node:path';
import { slowAsked, takeCore, countCores, LET_GO } from '../helpers/slow_core.js';
import { RECORD_TRIPS } from '../helpers/route_results.js';
import { CONTENDERS, ROUTES, routeIsOn, deadlineFor, seedOf, summarize } from './routing_meter.js';
import { VIEWS, RISKY_RUNS, OLDER_JAVA } from './live_suites.js';
import { suiteJobs, olderJavaJobs, riskyJobs, riskyLines, triesLines, fallsText, iceText, sceneFor, sceneModel, allRouteJobs, sceneHistory, expectedMinutes, orderJobs, readScene, chooseJob, weightOf, sizeOf, libraryName, pinsOf, landsThatDiffer, landPlan, byRoom, readUnit, neverBegan, wasLost, exitOf, RUN_BEGINS, RUN_OVER, PAST_LIMIT } from '../helpers/fleet_plan.js';

const option = (name, fallback) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const flag = name => process.argv.includes(`--${name}`);
const contender = option('contender', 'ours');
if (!CONTENDERS.includes(contender)) throw new Error(`--contender= one of ${CONTENDERS.join(', ')}`);
// A round left unnamed is named for the minute it starts and for this process, so two rounds started in the same
// minute, from one checkout or two, each get their own.
const name = option('name', `fleet-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}-${process.pid}`);
const passOn = ['kit', 'view', 'planner', 'model'].map(key => option(key, null) && `--${key}=${option(key, null)}`).filter(Boolean);
if (flag('night')) passOn.push('--night');
if (flag('no-reflexes')) passOn.push('--no-reflexes');
const only = option('only', null)?.split(',');
const fleetFile = path.resolve(option('machines', 'fleet.json'));
if (option('machines', null) && !existsSync(fleetFile)) throw new Error(`No fleet file at ${fleetFile}`);
const config = existsSync(fleetFile) ? JSON.parse(readFileSync(fleetFile, 'utf8')) : { machines: [soloFleet()] };
/**
 * With no fleet file, the fleet is the machine running fleet.js, alone: someone with a single computer, or
 * away from the rest of their machines, still runs a whole suite, on the computer they have. It runs from the
 * checkout fleet.js was started in, with the Node running it. Its size is a guess from its cores and memory: a
 * run (a server and a bot) keeps about two cores and two gigabytes busy, and a few gigabytes stay for the rest
 * of the machine. Java takes MC_TEST_JAVA and MC_TEST_SERVER_JAR from the environment. Bedrock is run when
 * Docker answers on that machine (each run starts its own server in it), or on the one test server
 * BEDROCK_TEST_HOST names, one run at a time, since runs on one server would meet each other's builds.
 */
function soloFleet() {
    const cores = os.availableParallelism(), gigabytes = os.totalmem() / 2 ** 30;
    const maxRuns = Math.max(1, Math.min(Math.floor(cores / 2), Math.floor((gigabytes - 4) / 2)));
    const machine = { name: 'local', local: true, path: path.dirname(process.execPath), maxRuns, java: { slots: maxRuns, dir: process.cwd() } };
    if (process.env.BEDROCK_TEST_HOST) machine.bedrock = { slots: 1, dir: process.cwd() };
    else if (spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0) machine.bedrock = { slots: maxRuns, dir: process.cwd() };
    return machine;
}
const machines = config.machines.filter(machine => !only || only.includes(machine.name));
if (!machines.length) throw new Error('No machines: check --machines= and --only=');

// The jobs: one a run.
// --driver=model walks each Java trip with a real agent and a model asked to make it (routing_model.js), where the
// head-to-head walks it with the travel skill itself; --model= names the model it asks.
const driver = option('driver', 'skill');
if (!['skill', 'model'].includes(driver)) throw new Error('--driver= skill or model');
// The model's key goes to each run in its environment, over ssh, and is never written on the machines: from this
// machine's environment, or else its keys.json.
const MODEL_KEYS = { claude: 'ANTHROPIC_API_KEY' };
const keyFor = model => {
    const key = Object.entries(MODEL_KEYS).find(([prefix]) => (model ?? '').startsWith(prefix))?.[1];
    if (!key) return null;
    let value = process.env[key];
    if (!value && existsSync('keys.json')) value = JSON.parse(readFileSync('keys.json', 'utf8'))[key];
    return value ? { key, value } : null;
};
const modelKey = driver === 'model' ? keyFor(option('model', '')) : null;
// A scene asked to play with a real model (--live-model --model=<name> among its own arguments) is handed that
// model's key the same way.
const sceneKey = job => keyFor(sceneModel(job.args));
const SCRIPTS = { java: driver === 'model' ? 'tests/live/routing_model.js' : 'tests/live/routing_head_to_head.js', bedrock: 'tests/live/bedrock_routing_head_to_head.js' };
// --maps, or --maps=kinds: the round's pictures, drawn here once the round's results are in.
const mapKinds = flag('maps') ? '' : option('maps', null);
const drawMaps = files => {
    // The pictures number the machines by their place in this fleet file, unless --machine-names asks for names.
    const args = ['tests/live/route_map.js', ...files, ...(mapKinds ? [`--kinds=${mapKinds}`] : []),
        `--machines=${fleetFile}`, ...(flag('machine-names') ? ['--machine-names'] : [])];
    // Land a route leaves is made with a server here: this machine's Java and server jar, as fleet.json gives them.
    const here = config.machines.find(machine => machine.local)?.env ?? {};
    const done = spawnSync(process.execPath, args, { stdio: 'inherit', env: { ...here, ...process.env } });
    if (done.status !== 0) console.log('[fleet] the pictures were not drawn: see above');
};
// Where rounds are kept, and for how long.
const ROUNDS = 'server_data/fleet-rounds';
const KEEP_DAYS = 30;
/** Removes the rounds and route maps here older than KEEP_DAYS, but for those holding a file named `keep`. */
function pruneRounds() {
    const removed = [], cutoff = Date.now() - KEEP_DAYS * 86400000;
    for (const folder of [ROUNDS, 'server_data/route-maps']) {
        if (!existsSync(folder)) continue;
        for (const entry of readdirSync(folder, { withFileTypes: true }).filter(entry => entry.isDirectory())) {
            const dir = path.join(folder, entry.name);
            if (existsSync(path.join(dir, 'keep'))) continue;
            // A round is as old as its results file, last written as its last run ended.
            const results = path.join(dir, `${entry.name}.json`);
            if (statSync(existsSync(results) ? results : dir).mtimeMs >= cutoff) continue;
            rmSync(dir, { recursive: true, force: true });
            removed.push(dir);
        }
    }
    return removed;
}
if (flag('prune')) {
    const removed = pruneRounds();
    console.log(removed.length ? `Removed ${removed.join(', ')}` : `Nothing here older than ${KEEP_DAYS} days`);
    process.exit(0);
}
// --table=a.json,b.json only prints the table for rounds already run (server_data/fleet-rounds/<name>/<name>.json,
// or server_data/<name>.json for rounds from before), together, to read old rounds by the measures added since.
if (option('table', null)) {
    printTable(option('table').split(',').flatMap(file => { const round = JSON.parse(readFileSync(file, 'utf8')); return [...round.trips ?? [], ...round.riskyTrips ?? [], ...round.sceneRuns ?? []]; }));
    if (mapKinds !== null) drawMaps(option('table').split(','));
    process.exit(0);
}
const jobs = [];
const routeJobs = option('jobs', '');
// A --scene= job runs with the view --view= names (narrow if left out), as the routes do.
const sceneView = option('view', 'narrow') === 'all' ? 'all' : 'narrow';
for (const spec of process.argv.filter(a => a.startsWith('--scene=')).map(a => a.slice('--scene='.length))) {
    const [edition, script, runs = '1', ...rest] = spec.split(':');
    if (!SCRIPTS[edition]) throw new Error(`${spec}: the edition is java or bedrock`);
    if (!existsSync(`tests/live/${script}.js`)) throw new Error(`${spec}: no tests/live/${script}.js`);
    try { sceneFor(edition, script); } catch (error) { throw new Error(`${spec}: ${error.message}`); }
    const args = rest.join(':').split(' ').filter(Boolean);
    const label = [script, ...args].join(' ');
    for (let run = 1; run <= Number(runs); run++) jobs.push({ edition, scene: script, args, label, view: sceneView, size: sizeOf(script), run });
}
// --suite=java,bedrock: every script of those suites, once with each of --views= (both if left out).
if (option('suite', null)) {
    const views = option('views', VIEWS.join(',')).split(',').filter(Boolean);
    const suites = option('suite').split(',').filter(Boolean);
    jobs.push(...suiteJobs(suites, views));
    // And Java's short check of the game version before (live_suites.js, OLDER_JAVA), in a round of the current one.
    if (suites.includes('java') && GAME_VERSION !== OLDER_JAVA.version) jobs.push(...olderJavaJobs());
}
// --risky, or --risky=bedrock: the ones a bug that comes and goes shows itself in, many times each.
if (flag('risky') || option('risky', null)) {
    jobs.push(...riskyJobs((option('risky', null) ?? Object.keys(SCRIPTS).join(',')).split(',').filter(Boolean), { view: sceneView, runs: Number(option('risky-runs', RISKY_RUNS)) }));
}
for (const spec of (option('jobs', '') || '').split(',').filter(Boolean)) {
    const [edition, route, runs = '1'] = spec.split(':');
    if (!SCRIPTS[edition]) throw new Error(`${spec}: the edition is java or bedrock`);
    if (!ROUTES.some(r => r.name === route)) throw new Error(`${spec}: no route ${route} (${ROUTES.map(r => r.name).join(', ')})`);
    if (!routeIsOn(ROUTES.find(r => r.name === route), edition)) throw new Error(`${spec}: the route ${route} is not in the land of ${edition}${edition === 'java' ? ` ${GAME_VERSION}` : ''}`);
    for (let run = 1; run <= Number(runs); run++) jobs.push({ edition, route, run });
}
// --routes=java,bedrock: every route on those editions, --route-runs= trips of each (2 if left out).
if (option('routes', null)) jobs.push(...allRouteJobs(option('routes').split(',').filter(Boolean), ROUTES, Number(option('route-runs', RECORD_TRIPS)), routeIsOn));
// --unit, or --unit=each: the unit tests on the roomiest machine, or on every one.
const unit = flag('unit') ? 'one' : option('unit', null);
if (unit && !['one', 'each'].includes(unit)) throw new Error('--unit runs the unit tests on one machine, --unit=each on every one');
if (unit && (jobs.length || flag('no-sync'))) throw new Error('--unit is a round of its own: give it no scenes or routes, nor --no-sync');
const slow = slowAsked();
if (slow && unit) throw new Error('--slow holds scenes and routes to a core, not --unit');
if (!jobs.length && !unit) throw new Error('--jobs= edition:route:runs, comma separated (java:lake:4,bedrock:mountain:2), --routes=, --risky, --scene=, --suite= or --unit');
// Scenes first, then routes, the longest of each first (fleet_plan.js says why). A scene's length is the middle
// of its runs in the rounds kept in server_data/ (its typical length before it has any, as in a new checkout); a
// route's is its time limit, how long its runs can take.
const roundFiles = [
    ...(existsSync('server_data') ? readdirSync('server_data', { withFileTypes: true }) : []).filter(entry => entry.isFile() && entry.name.endsWith('.json')).map(entry => path.join('server_data', entry.name)),
    ...(existsSync(ROUNDS) ? readdirSync(ROUNDS).map(round => path.join(ROUNDS, round, `${round}.json`)).filter(file => existsSync(file)) : []),
];
const history = sceneHistory(roundFiles.map(file => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; } }));
const ordered = orderJobs(jobs, {
    sceneMinutes: job => expectedMinutes(job, history),
    routeMinutes: job => deadlineFor(ROUTES.find(r => r.name === job.route)),
});
ordered.forEach((job, index) => { job.id = index + 1; });
const jobName = job => (job.scene ? `${job.label} (${[job.view, ...(job.size === 1 ? [] : [job.size])].join(', ')})` : job.route);
// --scene-cap=N: at most N scenes at once on any one machine, routes besides. Some scenes are timed (a reflex
// fires within so long), and a machine busy with other runs can make them fail when nothing is wrong.
const sceneCap = option('scene-cap', null) === null ? Infinity : Number(option('scene-cap'));
if (!(sceneCap > 0)) throw new Error('--scene-cap= takes a number of scenes, 1 or more');

// A machine that is on the network and lets no connection in keeps ssh trying for two minutes: this is long enough
// for one that is only slow to let it in.
const CONNECT = ['-o', 'ConnectTimeout=10'];

const say = line => console.log(`[${new Date().toTimeString().slice(0, 8)}] ${line}`);

// The machines that answer. The others are left out of the round, and asked again as it goes (takeOn).
const absent = [];
for (const [machine, { code, out }] of await Promise.all(machines.map(async machine => [machine, machine.local ? { code: 0 } : await onMachine(machine, 'true', 60000)]))) {
    if (code === 0) continue;
    absent.push(machine);
    machines.splice(machines.indexOf(machine), 1);
    say(`${machine.name} doesn't answer and is left out: ${out.trim().split('\n').at(-1) || `exit ${code ?? 'none, given up'}`}`);
}
if (!machines.length) throw new Error('No machine answers');

// --slow: only the machines that can hold a run to a core, each taking as many runs as it has cores to give. A run
// has its core to itself (and the busy programs), whatever share of a machine its script needs otherwise.
if (slow) {
    for (const job of jobs) job.size = 1;
    const cores = await Promise.all(machines.map(async machine => Number(/^cores (\d+)$/m.exec((await onMachine(machine, countCores, 60000)).out)?.[1] ?? 0)));
    const left = machines.filter((machine, i) => cores[i] === 0);
    if (left.length) say(`--slow: ${left.map(machine => machine.name).join(', ')} can't hold a run to a core, and sit${left.length === 1 ? 's' : ''} this round out`);
    const able = machines.map((machine, i) => ({ ...machine, maxRuns: Math.min(machine.maxRuns ?? Infinity, cores[i]) })).filter(machine => machine.maxRuns > 0);
    if (!able.length) throw new Error('--slow: no machine here can hold a run to a core (it takes Linux, or WSL)');
    machines.splice(0, machines.length, ...able);
}

// The slots: each machine's runs for each edition, and what each needs set.
const slotsOf = machine => Object.keys(SCRIPTS).filter(edition => machine[edition]).flatMap(edition => {
    const side = machine[edition];
    return Array.from({ length: side.slotEnv?.length ?? side.slots ?? 0 }, (_, i) => ({ machine, edition, n: i + 1, side, env: { ...side.env, ...(side.slotEnv?.[i] ?? {}) }, busy: false }));
});
const slots = machines.flatMap(slotsOf);
// Each machine's first slot first, then each one's second, and so on: the first runs go to as many machines as
// there are, rather than filling one before the next gets any.
slots.sort((a, b) => a.n - b.n);
for (const edition of new Set(jobs.map(job => job.edition))) {
    if (!slots.some(slot => slot.edition === edition)) throw new Error(`No machine runs ${edition}`);
}
// How many runs a machine takes at once: its maxRuns, else as many as it has slots. A job that needs half or
// all of a machine (live_suites.js, SIZES) counts as that share of this.
const capacityOf = machine => machine.maxRuns ?? slots.filter(slot => slot.machine === machine).length;

const quote = value => `'${String(value).replace(/'/g, `'\\''`)}'`;

/** Copies files between here and a machine with rsync: its exit code, and what it said went wrong. */
const rsync = (machine, args) => new Promise(resolve => {
    const child = spawn('rsync', ['-a', '-e', `ssh ${CONNECT.join(' ')}`, ...(!machine.local && machine.rsyncPath ? [`--rsync-path=${machine.rsyncPath}`] : []), ...args]);
    let out = '';
    child.stderr.on('data', data => { out += data; });
    child.on('close', code => resolve({ code, out }));
});

/**
 * Runs a shell script on a machine (over ssh, or here) and resolves with its exit code and output. With a time
 * limit, a script still going then is given up: its connection is closed and the code is null. A machine that
 * restarted mid-run (a WSL machine did) leaves its connection open with nothing at the other end, and the round
 * waited on it for good.
 */
function onMachine(machine, script, limitMs = 0) {
    return new Promise(resolve => {
        const child = machine.local ? spawn('bash', ['-s']) : spawn('ssh', [...CONNECT, '-o', 'ServerAliveInterval=30', '-o', 'ServerAliveCountMax=4', machine.ssh, machine.shell ?? 'bash -s']);
        let out = '', timer = null;
        if (limitMs) timer = setTimeout(() => { out += '\n[fleet] gave the run up: past its time limit'; child.kill('SIGKILL'); }, limitMs);
        child.stdout.on('data', data => { out += data; });
        child.stderr.on('data', data => { out += data; });
        child.on('close', code => { clearTimeout(timer); resolve({ code: timer && child.signalCode ? null : code, out }); });
        child.stdin.on('error', () => {}); // ssh can be gone before it has read the script: its exit code says so
        child.stdin.end(`${script}\n`);
    });
}

// Where a round's copy of the code goes, in each checkout: a folder for each edition, since one checkout can
// serve both (the machine running fleet.js, alone, with no fleet file), and each edition's copy links to its own libraries.
const codeOf = edition => `server_data/fleet-code/${name}/${edition}`;
const flagged = flag('no-sync');

/** The package files and patches in a folder, or at a Git ref, by their path in a checkout. */
function readLibraries(source) {
    const files = new Map();
    if (existsSync(source) && statSync(source).isDirectory()) {
        for (const file of ['package.json', 'package-lock.json']) files.set(file, readFileSync(path.join(source, file), 'utf8'));
        const patches = path.join(source, 'patches');
        if (existsSync(patches)) {
            for (const file of readdirSync(patches, { recursive: true })) {
                if (statSync(path.join(patches, file)).isFile()) files.set(`patches/${file}`, readFileSync(path.join(patches, file), 'utf8'));
            }
        }
        return files;
    }
    const git = args => {
        const done = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
        if (done.status !== 0) throw new Error(`Libraries from ${source}: not a folder, and git says ${done.stderr.trim()}`);
        return done.stdout;
    };
    for (const file of ['package.json', 'package-lock.json']) files.set(file, git(['show', `${source}:${file}`]));
    for (const file of git(['ls-tree', '-r', '--name-only', source, '--', 'patches']).split('\n').filter(Boolean)) files.set(file, git(['show', `${source}:${file}`]));
    return files;
}

// Each edition's libraries, for the editions this round runs: where they came from, their name and pins, and a
// folder here holding their files, to copy to the machines.
const libraries = {};
for (const edition of flagged ? [] : unit ? ['java'] : new Set(jobs.map(job => job.edition))) {
    const source = option(`libs-${edition}`, '.');
    const files = readLibraries(source);
    const folder = tempDir('fleet-libs-');
    for (const [file, text] of files) {
        mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
        writeFileSync(path.join(folder, file), text);
    }
    libraries[edition] = { source, name: libraryName(files), pins: pinsOf(files.get('package-lock.json')), folder };
}

// A copy of this checkout's code from when the round started, while a machine may still join it.
let codeAtStart = null;

// Each edition's code, where a Git ref is named for it: written out to a folder here, to copy from.
const codeSources = {};
for (const edition of flagged ? [] : new Set(jobs.map(job => job.edition))) {
    const ref = option(`code-${edition}`, null);
    if (!ref) continue;
    const folder = tempDir('fleet-code-');
    const archive = spawnSync('git', ['archive', '--format=tar', ref, 'src', 'profiles', 'main.js', 'settings.js'], { maxBuffer: 256 * 1024 * 1024 });
    if (archive.status !== 0) throw new Error(`Code from ${ref}: git says ${String(archive.stderr).trim()}`);
    const unpacked = spawnSync('tar', ['-x', '-C', folder], { input: archive.stdout });
    if (unpacked.status !== 0) throw new Error(`Code from ${ref}: tar says ${String(unpacked.stderr).trim()}`);
    codeSources[edition] = { ref, folder };
}

// A machine's ssh server turns away new connections past its limit of ones still logging in (Windows' OpenSSH
// begins at ten), and copying a round's code opens several at once to each checkout. A step turned away before it
// got in is tried again after a moment. Only a login the server refused counts: those are the messages ssh gives
// for one, before anything of the step has run. A connection that drops partway through a step is not tried again.
// A step that can be made again from the start whatever it got done (`repeatable`: emptying a folder, copying
// with rsync) is also tried again when the connection closes or drops: past that limit some ssh servers close the
// connection with only "Connection closed by <address> port 22", and rsync with "unexpected end of file".
const TURNED_AWAY = /kex_exchange_identification|banner exchange/;
const DROPPED = /Connection closed by|Connection reset by|unexpected end of file|Broken pipe/;
async function unlessTurnedAway(machine, step, { repeatable = false } = {}) {
    for (let tries = 1; ; tries++) {
        const result = await step();
        const again = TURNED_AWAY.test(result.out) || (repeatable && DROPPED.test(result.out));
        if (machine.local || result.code === 0 || tries === 4 || !again) return result;
        await new Promise(resolve => setTimeout(resolve, 1000 * tries + Math.random() * 2000));
    }
}

/**
 * The lines that see to it that a set of libraries is installed in a checkout, and leave its folder in $L: installed by
 * the first round to ask for them, which holds a lock while it does; a round that finds the lock waits for that
 * install rather than starting its own.
 */
const installLines = LIBS => [
    'set +e',
    `L=${quote(LIBS)}`,
    'for i in $(seq 1 120); do',
    '  [ -f "$L/.installed" ] && break',
    '  if mkdir "$L.lock" 2>/dev/null; then',
    '    echo "installing $L"',
    '    (cd "$L" && rm -rf node_modules && SKIP_BUILD=1 npm ci > install.log 2>&1) && touch "$L/.installed"',
    '    rmdir "$L.lock"',
    '    [ -f "$L/.installed" ] || { echo "npm ci failed in $L:"; tail -5 "$L/install.log"; exit 1; }',
    '    break',
    '  fi',
    // A lock half an hour old was left by a round that stopped while it installed.
    '  find server_data/fleet-libs -maxdepth 1 -name "$(basename "$L").lock" -mmin +30 -exec rmdir {} \\;',
    '  sleep 10',
    'done',
    '[ -f "$L/.installed" ] || { echo "another round was still installing $L after 20 minutes"; exit 1; }',
    'touch "$L/.used"',
    // Sets no round has used for a day go.
    'find server_data/fleet-libs -mindepth 2 -maxdepth 2 -name .used -mmin +1440 | while read -r used; do rm -rf "$(dirname "$used")"; done',
];

/**
 * Copies this checkout's code into a round's own folder in a machine's checkout of one edition, and the
 * edition's libraries into their own folder there, installing them if this is the first round to ask for them.
 */
async function sync(machine, dir, edition) {
    const set = libraries[edition];
    const CODE = codeOf(edition);
    const LIBS = `server_data/fleet-libs/${set.name}`;
    // The folder, emptied of an earlier round of the same name; copies more than two days old go.
    const prepare = await unlessTurnedAway(machine, () => onMachine(machine, [
        'set -e', `cd ${quote(dir)}`,
        'mkdir -p server_data/fleet-code',
        'find server_data/fleet-code -mindepth 1 -maxdepth 1 -type d -mtime +2 -exec rm -rf {} +',
        // Logs come back with their runs and go from here; one whose connection dropped goes after a week, and a
        // trip's world left by a run that was killed (its server never stopped to remove it) after a day.
        'mkdir -p server_data/fleet-logs',
        'find server_data/fleet-logs -type f -mtime +7 -delete',
        "find server_data -maxdepth 1 -type d -name 'land-run-*' -mmin +1440 -exec rm -rf {} +",
        `rm -rf ${quote(CODE)}`, `mkdir -p ${quote(CODE)}`, `mkdir -p ${quote(LIBS)}`,
    ].join('\n')), { repeatable: true });
    if (prepare.code !== 0) return prepare;
    const target = machine.local ? `${dir}/${CODE}/` : `${machine.ssh}:${dir}/${CODE}/`;
    const copy = (from, to, more = []) => unlessTurnedAway(machine, () => rsync(machine, [...more, from, to]), { repeatable: true });
    // The code of this checkout as it was when the round started, once a machine joins later (codeAtStart).
    const here = codeAtStart ? `${codeAtStart}/` : '';
    const from = codeSources[edition] ? `${codeSources[edition].folder}/` : '';
    const copied = await Promise.all([
        copy(`${from || here}src/`, `${target}src/`),
        copy(`${here}tests/`, `${target}tests/`, ['--exclude', 'live/bedrock-server']),
        copy(`${from || here}settings.js`, target),
        // Copied, not linked: a link would load the checkout's own src/ beside it, not the round's.
        copy(`${from || here}main.js`, target),
        ...(from ? [copy(`${from}profiles/`, `${target}profiles/`)] : []),
        // The package files and patches only; the libraries themselves are installed there.
        copy(`${set.folder}/`, machine.local ? `${dir}/${LIBS}/` : `${machine.ssh}:${dir}/${LIBS}/`),
    ]).then(results => results.find(r => r.code !== 0) ?? { code: 0, out: '' });
    if (copied.code !== 0) return copied;
    // Links to the checkout's other folders, then the libraries.
    return unlessTurnedAway(machine, () => onMachine(machine, [
        'set -e', `cd ${quote(dir)}`,
        ...(machine.path ? [`export PATH=${quote(machine.path)}:$HOME/mindcraft-tests/bin:$PATH`] : []),
        'for entry in *; do',
        `  case "$entry" in src|tests|settings.js|main.js|node_modules${from ? '|profiles' : ''}) continue ;; esac`,
        `  ln -sfn "$PWD/$entry" ${quote(`${CODE}/`)}"$entry"`,
        'done',
        ...installLines(LIBS),
        `ln -sfn "$PWD/$L/node_modules" ${quote(`${CODE}/node_modules`)}`,
    ].join('\n')));
}

/**
 * Which of a machine's slots a run is using now, whoever started it, and whether each is a scene or a route:
 * the map ports in the running scripts' arguments (each slot has its own). Asked again at most every 10 s for
 * each machine.
 * @returns {Promise<Map<number, {kind: 'scene'|'route', weight: number}>>}
 */
const busyCache = new Map();
function busyPorts(machine) {
    // The question itself is kept, not only its answer: all of a machine's slots ask at once when a round
    // starts, and that many ssh connections opening together were refused (Windows' ssh server turns away new
    // ones past ten still being set up), so a run's own connection failed and it went back in the queue.
    const cached = busyCache.get(machine.name);
    if (cached && Date.now() - cached.at < 10000) return cached.ports;
    // A scene job carries the slot's number as --fleet-slot=, since a scene script has no map port.
    const ports = onMachine(machine, "ps -eo args | grep -E 'routing_head_to_head\\.js|routing_model\\.js|--fleet-slot=' | grep -v grep || true").then(({ out }) => {
        // A scene carries its share of the machine as --fleet-weight= too, so another round counts it at its size.
        const found = new Map();
        for (const line of out.split('\n')) {
            const scene = /--fleet-slot=(\d+)/.exec(line), route = /--map-port=(\d+)/.exec(line);
            const weight = Number(/--fleet-weight=(\d+)/.exec(line)?.[1] ?? 1);
            // And its script's name: a script runs once at a time on a machine (fleet_plan.js, chooseJob).
            if (scene) found.set(Number(scene[1]), { kind: 'scene', weight, script: /tests\/live\/(\w+)\.js/.exec(line)?.[1] });
            else if (route) found.set(Number(route[1]), { kind: 'route', weight: 1 });
        }
        return found;
    });
    busyCache.set(machine.name, { at: Date.now(), ports });
    return ports;
}
// The slot a machine's unit tests go by, one no scene or route has.
const UNIT_SLOT = 8460;
const mapPort = slot => (slot.edition === 'java' ? 8260 : 8360) + slot.n;

// A slot's lock on its own machine, taken by the run's script before anything else, and let go when the script
// ends. Rounds from other checkouts, other worktrees or other computers all take the same lock, at the moment
// the run starts, so two of them that both found the slot free never run in it together: the second is told the
// slot is busy and its run goes back in the queue. A lock whose script has ended without letting go is taken over.
// The run gets a temp folder of its own with the lock (TMPDIR), where the script's bots keep what they write, and
// it goes with the lock when the script ends.
const SLOT_BUSY = 75;
// The locks are in /tmp there: the same for every round, but for the runner's own tests, which play theirs apart.
const holdSlot = slot => [
    `lock="\${MC_TEST_FLEET_SLOTS:-/tmp}/mindcraft-fleet-slot-${mapPort(slot)}"`,
    'if ! mkdir "$lock" 2>/dev/null; then',
    '  holder=$(cat "$lock/pid" 2>/dev/null || echo 0)',
    `  if [ "$holder" -gt 0 ] 2>/dev/null && kill -0 "$holder" 2>/dev/null; then echo "slot busy"; exit ${SLOT_BUSY}; fi`,
    `  rm -rf "$lock"; mkdir "$lock" 2>/dev/null || { echo "slot busy"; exit ${SLOT_BUSY}; }`,
    'fi',
    'echo $$ > "$lock/pid"',
    'tmp=$(mktemp -d /tmp/mindcraft-fleet-tmp-XXXXXX)',
    `trap 'rm -rf "$lock" "$tmp"; ${LET_GO}' EXIT`,
    'export TMPDIR="$tmp"',
    ...(slow ? takeCore(slow, { busy: `echo "slot busy"; exit ${SLOT_BUSY}` }) : []),
    `echo ${quote(RUN_BEGINS)}`,
];
/** The line that ends a run's script with an exit code, and says it: the connection can drop before its own code is here. */
const endRun = code => `echo "${RUN_OVER}${code}"; exit ${code}`;
/** Runs the script of a run on its machine, as onMachine does, with the exit code the script gave where it came to its end. */
async function runOn(machine, script, limitMs) {
    const { code, out } = await onMachine(machine, script, limitMs);
    return { code: exitOf(out) ?? code, out };
}
// A run past its time limit is ended on its own machine, by the shell that started it. Closing the connection ends nothing
// there: a script that hung went on, and its slot stayed taken for every round after. The log it has by then comes back.
const WAIT_LONGER_MS = 2 * 60000; // for the log, before the connection is given up too
/** The lines that run a command to its end or to its time limit, and leave its exit code in `code`. They go after holdSlot's. */
const withinLimit = (command, limitMs) => [
    `${command} & run=$!`,
    // let go, the guard takes its own sleep along, which would be there for the rest of the time limit
    `( trap 'kill $nap' EXIT; trap exit TERM; sleep ${Math.ceil(limitMs / 1000)} & nap=$!; wait $nap; : > "$tmp/late"; kill $run; sleep 20 & nap=$!; wait $nap; kill -9 $run ) > /dev/null 2>&1 & guard=$!`,
    'wait $run; code=$?',
    '{ kill $guard; wait $guard; } 2> /dev/null', // waited for here, or the shell says later that it was ended, in the middle of the log
    `[ ! -e "$tmp/late" ] || echo "[tail] ${PAST_LIMIT}"`,
];
// A machine whose Docker doesn't answer can't start a Bedrock server: every Bedrock run there would fail at once
// with Docker's error. The first one to find that out takes the machine out of the round's Bedrock runs, and its
// run goes back in the queue for another machine. Its Java runs go on.
const DOCKER_DOWN = /Internal Server Error for API route|Cannot connect to the Docker daemon|error during connect/;
const dockerDown = new Set();
/** Whether a run in this slot ended at once because its machine's Docker doesn't answer. The machine then takes no more Bedrock runs. */
function lostToDocker({ machine, edition }, { code, ms, text }, label) {
    if (edition !== 'bedrock' || code === 0 || ms >= 2 * 60000 || !DOCKER_DOWN.test(text)) return false;
    if (!dockerDown.has(machine.name)) say(`${machine.name}'s Docker isn't answering; no more Bedrock runs go there this round, and ${label} goes back in the queue`);
    dockerDown.add(machine.name);
    return true;
}
/** Whether a run's script found its slot taken on its machine, and started nothing. */
const foundBusy = (code, out) => code === SLOT_BUSY && out.includes('slot busy');

const MOST_LOST = 3; // times a run may be lost with its machine before it counts as failed
const away = new Set(); // the names of the machines that went away in the middle of the round and don't answer yet
/** Sees whether a machine that lost a run still answers, and until it does has it given nothing (`away`). */
async function lookFor(machine) {
    if (away.has(machine.name)) return;
    away.add(machine.name);
    let told = false;
    while ((await onMachine(machine, 'true', 60000)).code !== 0) {
        if (!told) say(`${machine.name} doesn't answer: it is given no more runs until it does`);
        told = true;
        await sleep(lookAgainMs);
    }
    away.delete(machine.name);
    if (told) say(`${machine.name} answers again`);
}
/**
 * What to do with a run that its machine couldn't be reached for, or that was lost with it: `again` when it goes back in the
 * queue, which it says, or `why` it counts as failed after all. Neither when it ran to its end.
 */
function lostRun(job, { machine, edition, n }, out) {
    const unreached = neverBegan(out);
    if (!unreached && !wasLost(out)) return {};
    void lookFor(machine);
    if (!unreached) job.lost = (job.lost ?? 0) + 1;
    if (job.lost === MOST_LOST) return { why: `lost ${MOST_LOST} times with its machine, or ended there` };
    say(`${machine.name}/${edition}${n} ${job.label ?? job.route} run ${job.run}: ${unreached ? `couldn't reach ${machine.name}` : `${machine.name} went away in the middle of it`}; the run goes back in the queue`);
    return { again: true };
}
/** The end of a run's file names where it was lost before: what is left of it may still go on writing under the old ones. */
const afterLoss = job => (job.lost ? `-again${job.lost}` : '');

// The runs this round has handed out on each machine and not yet seen end, by slot port: a run just started may
// not show on its machine yet, and the machine's limits must count it from the moment it is taken.
const active = new Map();
// Which machine is holding for which big job (job id to machine name): it takes nothing else until the job fits.
const reservations = new Map();
const activeOn = machine => { if (!active.has(machine.name)) active.set(machine.name, new Map()); return active.get(machine.name); };
/**
 * Everything running on a machine now: what it reports (`busy`, busyPorts' answer), and what this round has just
 * handed it. A slot reads this and chooses its run in one step, with nothing awaited between, so slots asking at
 * the same moment each see what the ones before them took.
 */
function runsOn(machine, busy) {
    return new Map([...busy, ...activeOn(machine)]);
}

// A lock for each slot, so that two rounds started from this machine never start runs in the same slot at the
// same moment, before either run shows on the machine. A lock whose round has ended is taken over. The locks
// are kept in the user's temporary folder, not the checkout, so that rounds started from other checkouts or
// worktrees on this machine take the same locks.
const LOCKS = path.join(tmpdir(), 'mindcraft-fleet-locks');
const lockOf = slot => path.join(LOCKS, `${slot.machine.name}-${slot.edition}-${slot.n}`);
function alive(pid) { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } }
function lock(slot) {
    mkdirSync(LOCKS, { recursive: true });
    const dir = lockOf(slot);
    try { mkdirSync(dir); } catch {
        let holder = NaN;
        try { holder = Number(readFileSync(path.join(dir, 'pid'), 'utf8')); } catch { /* being written */ }
        if (!Number.isFinite(holder) || holder === process.pid || alive(holder)) return false;
        rmSync(dir, { recursive: true, force: true });
        try { mkdirSync(dir); } catch { return false; }
    }
    writeFileSync(path.join(dir, 'pid'), String(process.pid));
    return true;
}
const unlock = slot => rmSync(lockOf(slot), { recursive: true, force: true });

// A run's script ends by sending back its whole log, packed (gzip, then base64, which never starts a line with
// "{" and so is never taken for a result) between two markers, and removing it there once it has gone.
const LOG_START = '[fleet-log-begin]', LOG_END = '[fleet-log-end]';
const shipLog = file => `{ echo '${LOG_START}' && gzip -c ${file} | base64 && echo '${LOG_END}'; } && rm -f ${file}`;
/** Saves the log a run's output carries into the round's folder; its path there, or null if none came back. */
function takeLog(out, tag) {
    const start = out.indexOf(LOG_START), end = out.indexOf(LOG_END);
    if (start < 0 || end < start) return null;
    try {
        const text = gunzipSync(Buffer.from(out.slice(start + LOG_START.length, end).replace(/\s+/g, ''), 'base64'));
        mkdirSync(LOGS, { recursive: true });
        writeFileSync(path.join(LOGS, `${tag}.log`), text);
        return path.join(LOGS, `${tag}.log`);
    } catch { return null; }
}

/** What a job's results carry of it: that it was one of the risky ones, and a game version of its own. */
const marks = job => ({ ...(job.risky ? { risky: true } : {}), ...(job.version ? { version: job.version } : {}) });

/**
 * The line that has a Java run play a game version: its job's own, or the round's (MC_TEST_VERSION, as this script
 * was started with it). A machine keeps a jar for each version it tests, and the version picks between them
 * (tests/helpers/server_jar_cache.js). A Bedrock server is one version, set in tests/helpers/bedrock_server.js.
 */
const gameVersion = job => (job.edition === 'java' ? [`export MC_TEST_VERSION=${quote(job.version ?? GAME_VERSION)}`] : []);

/** One scene job in one slot: the script whole, then its JSON lines and its log fetched. */
async function runScene(job, slot) {
    const { machine, edition, n, side } = slot;
    const tag = `${name}-${edition}-${job.scene}-${job.view}-${job.id}${afterLoss(job)}`;
    // Java: the slot's server port, and the next one for the MindServer of a script that starts one (two such
    // scripts on one machine would otherwise both take its default port). Bedrock: a MindServer port of the
    // slot's own too, in a range no Java slot uses; its server picks its own ports.
    const portArgs = edition === 'java' ? [`--port=${30000 + 10 * n}`, `--mind-port=${30000 + 10 * n + 1}`] : [`--mind-port=${31000 + 10 * n + 1}`];
    const key = sceneKey(job);
    const args = [...job.args, ...portArgs, `--fleet-slot=${mapPort(slot)}`, `--fleet-weight=${job.weight}`];
    const file = `tests/live/${job.scene}.js`;
    const limitMs = Number(option('scene-minutes', slow ? 120 : 40)) * 60000;
    const script = [
        'set -u',
        ...holdSlot(slot),
        `cd ${quote(flagged ? side.dir : `${side.dir}/${codeOf(edition)}`)}`,
        ...(machine.path ? [`export PATH=${quote(machine.path)}:$PATH`] : []),
        ...Object.entries(slot.env).map(([key, value]) => `export ${key}=${quote(value)}`),
        `export MC_TEST_VIEW=${quote(job.view)}`,
        // The edition, for a script that runs on either (tests/live/stage.js).
        `export MC_TEST_EDITION=${quote(edition)}`,
        ...gameVersion(job),
        ...(key ? [`export ${key.key}=${quote(key.value)}`] : []),
        'mkdir -p server_data/fleet-logs',
        // A Bedrock slot's server is put back to its fresh world and started, as before each route: between
        // rounds it may be stopped, and a fresh world leaves nothing from the last run for the scene to meet.
        ...(edition === 'bedrock' ? [`if [ -n "\${BEDROCK_TEST_RESET:-}" ]; then sh -c "$BEDROCK_TEST_RESET" || { echo "exit 3 (the reset failed)"; ${endRun(3)}; }; sleep 15; fi`] : []),
        ...withinLimit(`node ${file} ${args.map(quote).join(' ')} > server_data/fleet-logs/${tag}.log 2>&1`, limitMs),
        'echo "exit $code"',
        `grep '^{' server_data/fleet-logs/${tag}.log | tail -100`,
        // The end of the log too when it failed, for a failure that printed no result of its own.
        `[ $code -eq 0 ] || tail -4 server_data/fleet-logs/${tag}.log | sed 's/^/[tail] /'`,
        shipLog(`server_data/fleet-logs/${tag}.log`),
        endRun('$code'),
    ].join('\n');
    const started = Date.now();
    const { code, out } = await runOn(machine, script, limitMs + WAIT_LONGER_MS);
    if (foundBusy(code, out)) return 'busy';
    if (lostToDocker(slot, { code, ms: Date.now() - started, text: out }, job.label)) return null;
    const minutes = ((Date.now() - started) / 60000).toFixed(1);
    const lost = lostRun(job, slot, out);
    if (lost.again) return null;
    const lines = out.split('\n').filter(line => line.startsWith('{')).map(line => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
    const tail = out.split('\n').filter(line => line.startsWith('[tail] ')).map(line => line.slice(7));
    const { passed, summary, steps, why } = readScene(code, lines, lost.why ? [lost.why] : tail);
    const log = takeLog(out, tag) ?? `left on ${machine.name}: server_data/fleet-logs/${tag}.log`;
    say(`${machine.name}/${edition}${n} ${job.label} (${job.view}) run ${job.run}: ${passed ? 'passed' : `FAILED ${why.slice(0, 300)}`} (${minutes} min; log ${log})`);
    return [{ kind: 'scene', edition, scene: job.scene, label: job.label, view: job.view, size: job.size, weight: job.weight, run: job.run, ...marks(job), machine: machine.name, slot: n, passed, why, minutes: Number(minutes), summary, steps, log }];
}

/** One run in one slot: the script, there and back, then its JSON fetched. */
async function run(job, slot) {
    if (job.scene) return runScene(job, slot);
    const { machine, edition, n, side } = slot;
    const tag = `${name}-${edition}-${job.route}-${job.run}-${job.id}${afterLoss(job)}`;
    // Ports below every system's range for outgoing connections (Linux from 32768, Windows and macOS from 49152):
    // a server that started on a port a moment ago lent out to some program's connection couldn't bind it. On
    // a Windows machine running the tests under WSL the two share their ports.
    const portArgs = edition === 'java' ? [`--port=${30000 + 10 * n}`, `--map-port=${8260 + n}`] : [`--map-port=${8360 + n}`];
    const args = [`--contender=${contender}`, `--routes=${job.route}`, '--runs=1', ...portArgs, ...passOn, `--out=server_data/fleet-logs/${tag}.json`];
    // Both legs at their time limits, and the server's start and the tear-down besides.
    const limitMs = 2 * deadlineFor(ROUTES.find(r => r.name === job.route)) + (slow ? 30 : 10) * 60000;
    const script = [
        'set -u',
        ...holdSlot(slot),
        `cd ${quote(flagged ? side.dir : `${side.dir}/${codeOf(edition)}`)}`,
        ...(machine.path ? [`export PATH=${quote(machine.path)}:$PATH`] : []),
        ...Object.entries(slot.env).map(([key, value]) => `export ${key}=${quote(value)}`),
        ...gameVersion(job),
        ...(modelKey && edition === 'java' ? [`export ${modelKey.key}=${quote(modelKey.value)}`] : []),
        'mkdir -p server_data/fleet-logs',
        ...withinLimit(`node ${SCRIPTS[edition]} ${args.map(quote).join(' ')} > server_data/fleet-logs/${tag}.log 2>&1`, limitMs),
        `cat server_data/fleet-logs/${tag}.json 2>/dev/null || echo '{}'`,
        `rm -f server_data/fleet-logs/${tag}.json`,
        shipLog(`server_data/fleet-logs/${tag}.log`),
        endRun('$code'),
    ].join('\n');
    const started = Date.now();
    const { code, out } = await runOn(machine, script, limitMs + WAIT_LONGER_MS);
    if (foundBusy(code, out)) return 'busy';
    let trips = [];
    const result = out.split(LOG_START)[0];
    try { trips = JSON.parse(result.slice(result.indexOf('{'))).trips ?? []; } catch { /* nothing came back */ }
    const log = takeLog(out, tag) ?? `left on ${machine.name}: server_data/fleet-logs/${tag}.log`;
    const minutes = ((Date.now() - started) / 60000).toFixed(1);
    if (!trips.length) {
        // A route's own words are in its log alone.
        if (lostToDocker(slot, { code, ms: Date.now() - started, text: existsSync(log) ? readFileSync(log, 'utf8') : out }, job.route)) return null;
        const lost = lostRun(job, slot, out);
        if (lost.again) return null;
        const why = lost.why ?? `exit ${code ?? 'none, given up'}`;
        say(`${machine.name}/${edition}${n} ${job.route} run ${job.run}: no result (${why}, ${minutes} min); log ${log}`);
        return [{ contender, edition, route: job.route, run: job.run, ...marks(job), machine: machine.name, slot: n, error: `no result, ${why}`, log }];
    }
    const legs = trips.filter(trip => trip.leg).map(trip => `${trip.leg} ${trip.arrived ? 'arrived' : `missed by ${trip.left}`}`);
    const errors = trips.filter(trip => trip.error).map(trip => trip.error.slice(0, 120));
    say(`${machine.name}/${edition}${n} ${job.route} run ${job.run}: ${[...legs, ...errors].join(', ')} (${minutes} min)`);
    return trips.map(trip => ({ ...trip, edition, run: job.run, ...marks(job), machine: machine.name, slot: n, log }));
}

/** Runs this checkout's unit tests on the roomiest machine, or on every one: true when they all passed. */
async function runUnit() {
    // This checkout's files as Git knows them, new ones included, and none of what it ignores (node_modules, server_data).
    const listed = spawnSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { maxBuffer: 256 * 1024 * 1024 });
    if (listed.status !== 0) throw new Error(`Listing this checkout's files: git says ${String(listed.stderr).trim()}`);
    const files = [...new Set(String(listed.stdout).split('\0'))].filter(file => file && existsSync(file));
    const list = path.join(tempDir('fleet-unit-'), 'files');
    writeFileSync(list, files.join('\0'));
    // How busy each machine is: its load for each core, and the share of its runs taken.
    const asked = await Promise.all(machines.filter(machine => machine.java ?? machine.bedrock).map(async machine => {
        const [{ code, out }, busy] = await Promise.all([
            onMachine(machine, 'echo "cores $(nproc 2>/dev/null || sysctl -n hw.ncpu)"; echo "load $(uptime | sed "s/.*averages*: *//; s/,/ /g" | cut -d" " -f1)"', 30000), busyPorts(machine)]);
        const number = key => Number(new RegExp(`^${key} ([\\d.]+)`, 'm').exec(out)?.[1]);
        return { machine, name: machine.name, reached: code === 0, cores: number('cores') || 1, load: number('load') || 0,
            capacity: capacityOf(machine), used: [...busy.values()].reduce((sum, run) => sum + run.weight, 0) };
    }));
    const order = byRoom(asked.filter(one => one.reached));
    if (!order.length) throw new Error('No machine answers');
    if (unit === 'each') {
        const results = (await Promise.all(order.map(({ machine }) => unitOn(machine, list)))).filter(passed => passed !== null);
        return results.length > 0 && results.every(Boolean);
    }
    for (const { machine } of order) {
        const passed = await unitOn(machine, list);
        if (passed !== null) return passed;
    }
    say('The unit tests were not run to their end: no machine is left for them');
    return false;
}

/** This checkout's unit tests on one machine: true when they passed, null when the machine went away before they had ended. */
async function unitOn(machine, list) {
    const wentAway = () => { say(`${machine.name} went away in the middle of the unit tests`); return null; };
    const dir = (machine.java ?? machine.bedrock).dir, set = libraries.java;
    const CODE = `server_data/fleet-code/${name}/unit`, LIBS = `server_data/fleet-libs/${set.name}`;
    const target = folder => (machine.local ? `${dir}/${folder}/` : `${machine.ssh}:${dir}/${folder}/`);
    const PATH = machine.path ? [`export PATH=${quote(machine.path)}:$HOME/mindcraft-tests/bin:$PATH`] : [];
    const steps = [
        ['Making a folder on', () => onMachine(machine, ['set -e', `cd ${quote(dir)}`, `rm -rf ${quote(CODE)}`, `mkdir -p ${quote(CODE)} ${quote(LIBS)}`].join('\n'))],
        ['Copying to', () => rsync(machine, ['--from0', `--files-from=${list}`, './', target(CODE)])],
        ['Copying to', () => rsync(machine, [`${set.folder}/`, target(LIBS)])],
        ['Installing the libraries on', () => onMachine(machine, [`cd ${quote(dir)}`, ...PATH, ...installLines(LIBS), `ln -sfn "$PWD/$L/node_modules" ${quote(`${CODE}/node_modules`)}`].join('\n'))],
    ];
    for (const [what, step] of steps) {
        const { code, out } = await unlessTurnedAway(machine, step, { repeatable: true });
        if (code === 0) continue;
        if ((await onMachine(machine, 'true', 60000)).code !== 0) return wentAway();
        throw new Error(`${what} ${machine.name} failed: ${out.trim().slice(-600)}`);
    }
    say(`The unit tests run on ${machine.name}`);
    const started = Date.now();
    const tests = (option('unit-files', '') || '').split(',').filter(Boolean);
    // The tests run under a shell that names a slot and a weight, as a scene's run does, so that other rounds count
    // them. The folder is a repository of its own, so that a test that asks Git isn't told of the checkout round it.
    const { code, out } = await runOn(machine, [
        `cd ${quote(dir)}`, `trap 'rm -rf "$PWD"/${quote(CODE)}' EXIT`, ...PATH,
        `bash -c 'cd "$1" && shift 3 && git init -q . && node tests/run.js "$@" < /dev/null; exit $?' unit ${quote(CODE)} --fleet-slot=${UNIT_SLOT} --fleet-weight=${weightOf('half', capacityOf(machine))} ${tests.map(quote).join(' ')}`,
        'code=$?', endRun('$code'),
    ].join('\n'), 40 * 60000);
    if (code !== null && wasLost(out)) return wentAway(); // null: they hung, and that is their own doing
    const folder = path.join(ROUNDS, name);
    mkdirSync(folder, { recursive: true });
    const log = path.join(folder, `unit-${machine.name}.log`);
    writeFileSync(log, out);
    const { passed, counts, failed } = readUnit(code, out);
    say(`${machine.name}: the unit tests ${passed ? 'passed' : 'FAILED'} (${counts || `exit ${code ?? 'none, given up'}`}; ${((Date.now() - started) / 60000).toFixed(1)} min; log ${log})`);
    for (const test of failed) console.log(`    ${test}`);
    return passed;
}

if (unit) {
    const passed = await runUnit().finally(() => rmSync(libraries.java.folder, { recursive: true, force: true }));
    process.exit(passed ? 0 : 1);
}

if (flag('dry-run')) {
    for (const [edition, set] of Object.entries(libraries)) {
        say(`${edition} libraries ${set.name}, from ${set.source}${set.pins.length ? `: ${set.pins.join(', ')}` : ''}`);
        rmSync(set.folder, { recursive: true, force: true });
    }
    say(`${jobs.length} runs over ${slots.length} slots, in this order: ${ordered.map(job => `${job.edition}:${jobName(job)}`).join(' ')}`);
    for (const machine of machines.filter(machine => machine.maxRuns)) say(`  ${machine.name} runs at most ${machine.maxRuns} at once`);
    for (const slot of slots) {
        const busy = (await busyPorts(slot.machine)).has(mapPort(slot));
        say(`  ${slot.machine.name} ${slot.edition} ${slot.n} in ${slot.side.dir}${busy ? ' (busy with another round)' : ''}`);
    }
    process.exit(0);
}

// A round still running under the same name keeps its folder and its copy of the code on the machines: this
// one stops instead, before copying anything.
if (!lock({ machine: { name: 'round' }, edition: name, n: 0 })) {
    for (const set of Object.values(libraries)) rmSync(set.folder, { recursive: true, force: true });
    throw new Error(`A round named ${name} is still running here: give this one another --name=`);
}

/** Copies the code and the libraries to every checkout these slots use: how many there were. Throws when one fails. */
async function syncAll(those) {
    const used = new Map();
    for (const slot of those.filter(slot => libraries[slot.edition])) used.set(`${slot.machine.name}\n${slot.side.dir}\n${slot.edition}`, [slot.machine, slot.side.dir, slot.edition]);
    const results = await Promise.all([...used.values()].map(async ([machine, dir, edition]) => [machine.name, dir, await sync(machine, dir, edition)]));
    for (const [machineName, dir, result] of results) {
        if (result.code !== 0) throw new Error(`Copying the code and libraries to ${machineName}:${dir} failed: ${result.out.trim()}`);
        if (result.out.includes('installing')) say(`Installed new libraries in ${machineName}:${dir}`);
    }
    return results.length;
}
// While a machine is out, this checkout's code is kept as it is now: it may be edited before that machine is back.
const lookAgainMs = Number(option('look-again', 120)) * 1000;
if (!(lookAgainMs > 0)) throw new Error('--look-again= takes a number of seconds, more than 0');
if (absent.length && !flagged && !slow) {
    const folder = tempDir('fleet-code-at-start-');
    for (const entry of ['src', 'tests', 'settings.js', 'main.js']) cpSync(entry, path.join(folder, entry), { recursive: true });
    codeAtStart = folder;
}
if (!flagged) {
    for (const [edition, set] of Object.entries(libraries)) say(`${edition} libraries ${set.name}, from ${set.source}${set.pins.length ? `: ${set.pins.join(', ')}` : ''}`);
    say(`Code copied to server_data/fleet-code/${name}/ in ${await syncAll(slots)} checkouts`);
}

// Java's trips cross land each machine keeps a copy of (tests/helpers/seeded_land.js). A machine that made its
// own can hold land that differs from the others', and its trips then cross other ground under the same route's
// name. So the copies are compared first, by a few of their region files, and evened out: a machine with no copy is
// given the others', and a land nobody holds yet, as after a move to another game version, is made on one machine and
// copied to the rest. A machine holding another copy than most is given theirs in place of its own only with
// --copy-land, since its own may be wanted; without it a round over differing land is not begun, unless
// --any-land begins it on the land as it is.
const landNames = [...new Set(jobs.filter(job => job.edition === 'java' && !job.scene)
    .map(job => `seeded-land-${GAME_VERSION}-${seedOf(ROUTES.find(route => route.name === job.route))}`))];
if (landNames.length && !flag('any-land')) {
    try { await evenLand(landNames); } catch (error) { unlock({ machine: { name: 'round' }, edition: name, n: 0 }); throw error; }
}

async function evenLand(names) {
    // One Java checkout a machine, by its name.
    const holders = new Map(slots.filter(slot => slot.edition === 'java').map(slot => [slot.machine.name, slot]));
    const on = async (name, lines, limitMs) => {
        const { machine, side } = holders.get(name);
        const { code, out } = await unlessTurnedAway(machine, () => onMachine(machine, [`cd ${quote(`${side.dir}/server_data`)} 2>/dev/null || exit 0`, ...lines].join('\n'), limitMs), { repeatable: true });
        if (code !== 0) throw new Error(`The kept land on ${name}: ${out.trim().slice(-600) || `exit ${code ?? 'none, given up'}`}`);
        return out;
    };
    const prints = (await Promise.all([...holders.keys()].map(async name => {
        const out = await on(name, [
            `for land in ${names.map(quote).join(' ')}; do`,
            '  regions=$(find "$land" -type d -path "*overworld/region" 2>/dev/null | head -1)',
            '  if [ -z "$regions" ]; then echo "land $land none"; continue; fi',
            '  echo "land $land $(cd "$regions" && cat r.0.0.mca r.-1.-1.mca r.0.-1.mca r.-1.0.mca 2>/dev/null | (sha256sum 2>/dev/null || shasum -a 256) | cut -c1-16)"',
            'done',
        ], 120000);
        return [...out.matchAll(/^land (\S+) (\S+)$/gm)].map(([, land, print]) => ({ machine: name, land, print: print === 'none' ? null : print }));
    }))).flat();
    const differing = landsThatDiffer(prints);
    if (differing.length && !flag('copy-land')) {
        throw new Error(differing.map(({ land, copies }) => `The kept land ${land} is not the same on every machine: ${copies.map(held => held.join(', ')).join(' hold one copy; ')} another. `
            + 'Pass --copy-land to give every machine the copy most of them hold, or --any-land to run on them as they are.').join('\n'));
    }
    const here = [...holders.values()].find(({ machine }) => machine.local)?.machine.name;
    for (const { land, from, make, missing, differing } of landPlan(prints, { here })) {
        const to = [...missing, ...differing];
        if (make) {
            say(`No machine holds ${land}: making it on ${from}`);
            const { machine, side, env } = holders.get(from);
            const made = await onMachine(machine, [
                `cd ${quote(flagged ? side.dir : `${side.dir}/${codeOf('java')}`)}`,
                ...(machine.path ? [`export PATH=${quote(machine.path)}:$PATH`] : []),
                ...Object.entries(env).map(([key, value]) => `export ${key}=${quote(value)}`),
                `export MC_TEST_VERSION=${quote(GAME_VERSION)}`,
                `node --input-type=module -e 'const { seededLand } = await import("./tests/helpers/seeded_land.js"); await seededLand({ seed: process.argv[1], report: line => console.log(JSON.stringify(line)) }); process.exit(0);' ${quote(land.split('-').at(-1))}`,
            ].join('\n'), 60 * 60000);
            if (made.code !== 0) throw new Error(`Making ${land} on ${from} failed: ${made.out.trim().slice(-600)}`);
        }
        if (!to.length) continue;
        say(`Copying ${land} from ${from} to ${to.join(', ')}`);
        // By way of this machine: the others needn't be able to reach each other.
        const source = holders.get(from), local = source.machine.local ? `${source.side.dir}/server_data/${land}/` : `${tempDir('fleet-land-')}/`;
        const move = async (machine, a, b) => {
            const { code, out } = await unlessTurnedAway(machine, () => rsync(machine, [a, b]), { repeatable: true });
            if (code !== 0) throw new Error(`Copying ${land} to or from ${machine.name} failed: ${out.trim()}`);
        };
        if (!source.machine.local) await move(source.machine, `${source.machine.ssh}:${source.side.dir}/server_data/${land}/`, local);
        await Promise.all(to.map(async name => {
            // Beside the land first, then put in its place in one move, so a run starting meanwhile finds a whole one.
            const { machine, side } = holders.get(name), coming = `${land}.coming`;
            await on(name, [`rm -rf ${quote(coming)} && mkdir ${quote(coming)}`], 120000);
            await move(machine, local, `${machine.local ? '' : `${machine.ssh}:`}${side.dir}/server_data/${coming}/`);
            await on(name, [`rm -rf ${quote(`${land}.gone`)}`, `if [ -e ${quote(land)} ]; then mv ${quote(land)} ${quote(`${land}.gone`)}; fi`, `mv ${quote(coming)} ${quote(land)} && rm -rf ${quote(`${land}.gone`)}`], 300000);
        }));
        if (!source.machine.local) rmSync(local, { recursive: true, force: true });
    }
}

// Hand out the runs. A slot takes the next run of its edition; a machine starts no two runs within its stagger.
// The round's folder (a round run again under the same name replaces it), after clearing away old rounds.
for (const dir of pruneRounds()) say(`Removed ${dir}: more than ${KEEP_DAYS} days old`);
const ROUND_DIR = path.join(ROUNDS, name), LOGS = path.join(ROUND_DIR, 'logs');
rmSync(LOGS, { recursive: true, force: true });
mkdirSync(ROUND_DIR, { recursive: true });
if (flag('keep')) writeFileSync(path.join(ROUND_DIR, 'keep'), 'Kept past the usual 30 days: remove this file to let it go.\n');
const out = path.resolve(ROUND_DIR, `${name}.json`);
const results = [];
const lastStart = new Map();
const queue = [...ordered];
const save = () => writeFileSync(out, JSON.stringify({
    name, contender, ...(slow ? { slow } : {}), ...(driver === 'model' ? { driver, model: option('model', null) } : {}), jobs: routeJobs, ...(option('routes', null) ? { routes: option('routes'), routeRuns: Number(option('route-runs', RECORD_TRIPS)) } : {}),
    libraries: Object.fromEntries(Object.entries(libraries).map(([edition, set]) => [edition, { name: set.name, source: set.source, pins: set.pins }])),
    ...(Object.keys(codeSources).length ? { code: Object.fromEntries(Object.entries(codeSources).map(([edition, { ref }]) => [edition, ref])) } : {}),
    scenes: [...new Set(jobs.filter(job => job.scene).map(job => `${job.edition}:${job.label}:${job.view}`))],
    // The risky trips by themselves: what reads a round's trips counts the same number of every route.
    trips: results.filter(trip => trip.kind !== 'scene' && !trip.risky), riskyTrips: results.filter(trip => trip.kind !== 'scene' && trip.risky), sceneRuns: results.filter(trip => trip.kind === 'scene'),
}, null, 1));
say(`${jobs.length} runs over ${slots.length} slots${slow ? `, each on one core with ${slow} busy program${slow === 1 ? '' : 's'}` : ''}; results in ${out}`);

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const waiting = new Set();
const inHand = new Map(); // edition -> how many of its runs are handed out and not back
async function work(slot) {
    for (;;) {
        // A run still going may come back to the queue, when its machine turns out not to answer.
        if (!queue.some(job => job.edition === slot.edition)) {
            if (!inHand.get(slot.edition)) return;
            await sleep(2000);
            continue;
        }
        if (slot.edition === 'bedrock' && dockerDown.has(slot.machine.name)) return;
        if (away.has(slot.machine.name)) { await sleep(2000); continue; }
        // Free: no other round from here holds it, nothing runs on its ports on its machine, and the machine is
        // under its limits (fleet.json's maxRuns, all runs of either edition and any round; --scene-cap).
        if (!lock(slot)) { waiting.add(slot); await sleep(20000); continue; }
        const inUse = runsOn(slot.machine, await busyPorts(slot.machine));
        const capacity = capacityOf(slot.machine);
        const { index, reserve } = inUse.has(mapPort(slot)) ? { index: -1 }
            : chooseJob(queue, { edition: slot.edition, machine: slot.machine.name, capacity, inUse, sceneCap, reservations });
        if (reserve !== undefined) {
            reservations.set(reserve, slot.machine.name);
            say(`${slot.machine.name} takes nothing new until ${jobName(queue.find(job => job.id === reserve))} fits there`);
        }
        if (index < 0) { unlock(slot); waiting.add(slot); await sleep(20000); continue; }
        if (waiting.delete(slot)) say(`${slot.machine.name}/${slot.edition}${slot.n} is free now`);
        // Taken and counted on its machine at once, before anything else can ask whether the machine has room.
        const [job] = queue.splice(index, 1);
        reservations.delete(job.id);
        inHand.set(slot.edition, (inHand.get(slot.edition) ?? 0) + 1);
        job.weight = weightOf(job.size ?? 1, capacity);
        activeOn(slot.machine).set(mapPort(slot), { kind: job.scene ? 'scene' : 'route', weight: job.weight, script: job.scene });
        let returned = false; // whether the run went back to the queue before this slot was let go
        try {
            const stagger = (slot.machine.stagger ?? (slot.edition === 'java' ? 30 : 10)) * 1000;
            for (;;) {
                const wait = (lastStart.get(slot.machine.name) ?? 0) + stagger - Date.now();
                if (wait <= 0) break;
                await sleep(wait);
            }
            lastStart.set(slot.machine.name, Date.now());
            busyCache.delete(slot.machine.name); // the run is about to show there
            const trips = await run(job, slot);
            if (trips === 'busy') {
                // Another round's run holds the slot on its machine: the run goes back, and the slot asks again later.
                queue.unshift(job);
                say(`${slot.machine.name}/${slot.edition}${slot.n} is busy with another round's run; ${jobName(job)} goes back in the queue`);
                waiting.add(slot);
                await sleep(20000);
                continue;
            }
            if (!trips) {
                // Not reached, or lost: the run goes back for any slot, and this one waits a minute before trying its machine again.
                queue.unshift(job);
                inHand.set(slot.edition, inHand.get(slot.edition) - 1);
                returned = true;
                await sleep(Math.min(60000, lookAgainMs));
                continue;
            }
            results.push(...trips);
            save();
        } finally {
            if (!returned) inHand.set(slot.edition, inHand.get(slot.edition) - 1);
            activeOn(slot.machine).delete(mapPort(slot));
            busyCache.delete(slot.machine.name); // the run has ended there: don't count it from an older answer
            unlock(slot);
        }
    }
}
const releaseAll = () => { for (const slot of slots) { try { if (readFileSync(path.join(lockOf(slot), 'pid'), 'utf8') === String(process.pid)) unlock(slot); } catch { /* not ours */ } } };
process.on('SIGINT', () => { releaseAll(); process.exit(130); });
process.on('SIGTERM', () => { releaseAll(); process.exit(143); });
const working = new Set();
const start = those => { for (const slot of those) { const one = work(slot).finally(() => working.delete(one)); working.add(one); } };
/**
 * Asks the machines that were left out again, for as long as there are runs to hand out, and takes on each one that
 * answers: it is given the code and the libraries, and the kept land when the round has trips over it, as at the start.
 */
async function takeOn() {
    while (absent.length && queue.length && working.size) {
        await Promise.race([sleep(lookAgainMs), ...working]);
        for (const machine of [...absent]) {
            if (!queue.length || (await onMachine(machine, 'true', 60000)).code !== 0) continue;
            absent.splice(absent.indexOf(machine), 1);
            const its = slotsOf(machine).filter(slot => queue.some(job => job.edition === slot.edition));
            slots.push(...its);
            try {
                if (!flagged) await syncAll(its);
                if (landNames.length && !flag('any-land') && its.some(slot => slot.edition === 'java')) await evenLand(landNames);
            } catch (error) {
                for (const slot of its) slots.splice(slots.indexOf(slot), 1);
                say(`${machine.name} is back, but can't take part: ${error.message}`);
                continue;
            }
            say(`${machine.name} is back, and takes part from here on`);
            start(its);
        }
    }
}
start(slots);
const allDone = async () => { while (working.size) await Promise.race(working); };
await Promise.all([slow ? null : takeOn(), allDone()]);
await allDone(); // what a machine taken on last is still running

printTable(results);
// Runs no slot could take, when every machine for their edition was taken out of the round: a round that
// didn't run them hasn't passed them.
if (queue.length) say(`${queue.length} runs were never run, with no machine left for them: ${queue.map(job => `${job.edition}:${jobName(job)}`).join(', ')}`);
console.log(`\nAll trips: ${out}`);
if (mapKinds !== null && results.some(trip => trip.kind !== 'scene')) drawMaps([out]);
// A round with a failed scene exits 1; routes are measured, not passed.
process.exit(queue.length || results.some(trip => trip.kind === 'scene' && !trip.passed) ? 1 : 0);

// The table: each edition's routes, there and back, then what went wrong.
function printTable(all) {
    // The risky ones are told apart, at the end: twelve runs of one scene say something else than one of each.
    const results = all.filter(r => !r.risky), risky = riskyLines(all.filter(r => r.risky));
    for (const edition of Object.keys(SCRIPTS)) {
        const scenes = results.filter(r => r.kind === 'scene' && r.edition === edition);
        if (scenes.length) {
            console.log(`\n${edition} scenes: ${scenes.filter(r => r.passed).length} of ${scenes.length} runs passed`);
            const key = r => `${r.label}\n${r.view ?? 'narrow'}`;
            // A few scripts on another game version come last, under a line of their own.
            const groups = [...Map.groupBy(scenes, key).values()].sort((a, b) => Boolean(a[0].version) - Boolean(b[0].version));
            let version = null;
            for (const group of groups) {
                if (group[0].version && group[0].version !== version) {
                    version = group[0].version;
                    const those = scenes.filter(r => r.version === version);
                    console.log(`\n${edition} ${version}: ${those.filter(r => r.passed).length} of ${those.length} runs passed`);
                }
                const minutes = group.map(r => r.minutes).sort((a, b) => a - b)[Math.floor(group.length / 2)];
                console.log(`  ${group[0].label.padEnd(40)} ${(group[0].view ?? 'narrow').padEnd(6)} passed ${group.filter(r => r.passed).length}/${group.length}  ${String(minutes).padStart(5)} min`);
                const failures = {};
                for (const r of group) for (const step of r.steps.filter(s => s.status === 'failed')) failures[step.name] = (failures[step.name] ?? 0) + 1;
                for (const [step, count] of Object.entries(failures)) console.log(`    failed ${count}x: ${step}`);
                for (const line of triesLines(group)) console.log(`    ${line}`);
                // A run that failed with no step failing (it stopped, or ended without a result): its reason.
                for (const r of group.filter(r => !r.passed && !r.steps.some(s => s.status === 'failed'))) console.log(`    failed on ${r.machine}: ${String(r.why ?? '').slice(0, 160)}`);
            }
        }
        const trips = results.filter(trip => trip.edition === edition && trip.kind !== 'scene');
        if (!trips.length) continue;
        console.log(`\n${edition}`);
        const table = summarize(trips);
        for (const [key, row] of Object.entries(table)) {
            const group = trips.filter(trip => `${trip.route}/${trip.leg}` === key);
            const deaths = group.reduce((sum, trip) => sum + (trip.deaths ?? 0), 0);
            const secs = value => String(value ?? '-').padStart(4);
            console.log(`  ${key.padEnd(20)} arrived ${row.arrived.padEnd(6)} median ${secs(row.seconds)} s  all ${secs(row.allSeconds)} s  slowest tenth ${secs(row.slowSeconds)} s  walked ${secs(row.walked)}  deaths ${deaths}  ${fallsText(group)}${iceText(group)}`);
        }
        const failed = trips.filter(trip => trip.error);
        if (failed.length) console.log(`  runs with no trip: ${failed.map(trip => `${trip.route} ${trip.run} on ${trip.machine} (${trip.error.slice(0, 60)})`).join('; ')}`);
    }
    if (risky.length) console.log(`\nRisky, many times each:\n${risky.map(line => `  ${line}`).join('\n')}`);
}
