// SPDX-License-Identifier: CC0-1.0
// Runs the routing head-to-head across several machines at once, and gathers the results into one table.
// No model calls, free to run.
//   node tests/live/fleet.js --jobs=java:lake:6,bedrock:mountain:4 [--machines=fleet.json] [--contender=ours]
//        [--kit=dirt] [--view=all] [--night] [--name=round] [--no-sync] [--only=pc-1,pc-2] [--dry-run]
//
// Each job is an edition, a route and how many runs of it. Every run is a job of its own (one run of
// routing_head_to_head.js or bedrock_routing_head_to_head.js, there and back), handed to the next free slot of
// a machine that runs that edition, so a long route on a slow machine doesn't hold up the rest. A run on Java
// starts its own server; a run on Bedrock uses the test server its slot names, which the script resets
// before each trip (bedrock_routing_head_to_head.js says what that server must be). NEVER point a Bedrock slot
// at a world worth keeping.
//
// The machines are in a JSON file kept out of the repository (fleet.json is in .gitignore), since it names
// them; tests/live/fleet.example.json shows the shape. Each machine is reached over ssh, or is this one
// ("local": true), and has a checkout for each edition it runs: Java's with the libraries `main` installs,
// Bedrock's with the `bedrock` branch's (see docs/bedrock.md). Before the runs, this checkout's `src/`,
// `tests/` and `settings.js` are copied over each of them (rsync), so every machine runs the code as it is
// here, uncommitted changes and all; their libraries are left as they are.
//
// Starts on one machine are spaced out (`stagger`, seconds): a Java server starting takes a lot of CPU for a
// while, and two starting together on a slower machine ran past the script's wait for them. Each run's log
// and JSON stay on its machine, in server_data/fleet-logs/ under its `dir` (git ignores server_data); the JSON
// is fetched back as each run ends and added to server_data/fleet-<name>.json here, with which machine and
// slot ran it. The table at the end is summarize()'s (routing_meter.js), by edition, plus deaths and long falls.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { CONTENDERS, ROUTES, summarize } from './routing_meter.js';

const option = (name, fallback) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const flag = name => process.argv.includes(`--${name}`);
const contender = option('contender', 'ours');
if (!CONTENDERS.includes(contender)) throw new Error(`--contender= one of ${CONTENDERS.join(', ')}`);
const name = option('name', `fleet-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}`);
const passOn = ['kit', 'view'].map(key => option(key, null) && `--${key}=${option(key, null)}`).filter(Boolean);
if (flag('night')) passOn.push('--night');
const only = option('only', null)?.split(',');
const config = JSON.parse(readFileSync(path.resolve(option('machines', 'fleet.json')), 'utf8'));
const machines = config.machines.filter(machine => !only || only.includes(machine.name));
if (!machines.length) throw new Error('No machines: check --machines= and --only=');

// The jobs: one a run.
const SCRIPTS = { java: 'tests/live/routing_head_to_head.js', bedrock: 'tests/live/bedrock_routing_head_to_head.js' };
const jobs = [];
for (const spec of (option('jobs', '') || '').split(',').filter(Boolean)) {
    const [edition, route, runs = '1'] = spec.split(':');
    if (!SCRIPTS[edition]) throw new Error(`${spec}: the edition is java or bedrock`);
    if (!ROUTES.some(r => r.name === route)) throw new Error(`${spec}: no route ${route} (${ROUTES.map(r => r.name).join(', ')})`);
    if (ROUTES.find(r => r.name === route).editions?.includes(edition) === false) throw new Error(`${spec}: the route ${route} is only for ${ROUTES.find(r => r.name === route).editions.join(', ')}`);
    for (let run = 1; run <= Number(runs); run++) jobs.push({ edition, route, run });
}
if (!jobs.length) throw new Error('--jobs= edition:route:runs, comma separated (java:lake:4,bedrock:mountain:2)');

// The slots: each machine's runs for each edition, and what each needs set.
const slots = [];
for (const machine of machines) {
    for (const edition of Object.keys(SCRIPTS)) {
        const side = machine[edition];
        if (!side) continue;
        const count = side.slotEnv?.length ?? side.slots ?? 0;
        for (let n = 1; n <= count; n++) slots.push({ machine, edition, n, side, env: { ...side.env, ...(side.slotEnv?.[n - 1] ?? {}) }, busy: false });
    }
}
// Each machine's first slot first, then each one's second, and so on: the first runs go to as many machines as
// there are, rather than filling one before the next gets any.
slots.sort((a, b) => a.n - b.n);
for (const edition of new Set(jobs.map(job => job.edition))) {
    if (!slots.some(slot => slot.edition === edition)) throw new Error(`No machine runs ${edition}`);
}

const say = line => console.log(`[${new Date().toTimeString().slice(0, 8)}] ${line}`);
const quote = value => `'${String(value).replace(/'/g, `'\\''`)}'`;

/** Runs a shell script on a machine (over ssh, or here) and resolves with its exit code and output. */
function onMachine(machine, script) {
    return new Promise(resolve => {
        const child = machine.local ? spawn('bash', ['-s']) : spawn('ssh', [machine.ssh, machine.shell ?? 'bash -s']);
        let out = '';
        child.stdout.on('data', data => { out += data; });
        child.stderr.on('data', data => { out += data; });
        child.on('close', code => resolve({ code, out }));
        child.stdin.end(`${script}\n`);
    });
}

/** Copies this checkout's code over a machine's checkout of one edition. */
function sync(machine, dir) {
    if (machine.local && path.resolve(dir) === process.cwd()) return Promise.resolve({ code: 0, out: '' });
    const target = machine.local ? `${dir}/` : `${machine.ssh}:${dir}/`;
    const extra = !machine.local && machine.rsyncPath ? [`--rsync-path=${machine.rsyncPath}`] : [];
    const copy = (from, to, more = []) => new Promise(resolve => {
        const child = spawn('rsync', ['-a', ...extra, ...more, from, to]);
        let out = '';
        child.stderr.on('data', data => { out += data; });
        child.on('close', code => resolve({ code, out }));
    });
    return Promise.all([
        copy('src/', `${target}src/`, ['--exclude', 'mindcraft/public/settings_spec.json']),
        copy('tests/', `${target}tests/`, ['--exclude', 'live/bedrock-server']),
        copy('settings.js', target),
    ]).then(results => results.find(r => r.code !== 0) ?? { code: 0, out: '' });
}

/** One run in one slot: the script, there and back, then its JSON fetched. */
async function run(job, slot) {
    const { machine, edition, n, side } = slot;
    const tag = `${name}-${edition}-${job.route}-${job.run}`;
    // Ports below every system's range for outgoing connections (Linux from 32768, Windows and macOS from 49152):
    // a server that started on a port a moment ago lent out to some program's connection couldn't bind it. On
    // a Windows machine running the tests under WSL the two share their ports.
    const portArgs = edition === 'java' ? [`--port=${30000 + 10 * n}`, `--map-port=${8260 + n}`] : [`--map-port=${8360 + n}`];
    const args = [`--contender=${contender}`, `--routes=${job.route}`, '--runs=1', ...portArgs, ...passOn, `--out=server_data/fleet-logs/${tag}.json`];
    const script = [
        'set -u',
        `cd ${quote(side.dir)}`,
        ...(machine.path ? [`export PATH=${quote(machine.path)}:$PATH`] : []),
        ...Object.entries(slot.env).map(([key, value]) => `export ${key}=${quote(value)}`),
        'mkdir -p server_data/fleet-logs',
        `node ${SCRIPTS[edition]} ${args.map(quote).join(' ')} > server_data/fleet-logs/${tag}.log 2>&1`,
        'code=$?',
        `cat server_data/fleet-logs/${tag}.json 2>/dev/null || echo '{}'`,
        'exit $code',
    ].join('\n');
    const started = Date.now();
    const { code, out } = await onMachine(machine, script);
    let trips = [];
    try { trips = JSON.parse(out.slice(out.indexOf('{'))).trips ?? []; } catch { /* nothing came back */ }
    const minutes = ((Date.now() - started) / 60000).toFixed(1);
    if (!trips.length) {
        say(`${machine.name}/${edition}${n} ${job.route} run ${job.run}: no result (exit ${code}, ${minutes} min); see server_data/fleet-logs/${tag}.log there`);
        return [{ contender, edition, route: job.route, run: job.run, machine: machine.name, slot: n, error: `no result, exit ${code}` }];
    }
    const legs = trips.filter(trip => trip.leg).map(trip => `${trip.leg} ${trip.arrived ? 'arrived' : `missed by ${trip.left}`}`);
    const errors = trips.filter(trip => trip.error).map(trip => trip.error.slice(0, 120));
    say(`${machine.name}/${edition}${n} ${job.route} run ${job.run}: ${[...legs, ...errors].join(', ')} (${minutes} min)`);
    return trips.map(trip => ({ ...trip, edition, run: job.run, machine: machine.name, slot: n }));
}

if (flag('dry-run')) {
    say(`${jobs.length} runs over ${slots.length} slots:`);
    for (const slot of slots) say(`  ${slot.machine.name} ${slot.edition} ${slot.n} in ${slot.side.dir}`);
    process.exit(0);
}

// Copy the code to every checkout that will be used.
if (!flag('no-sync')) {
    const used = new Map();
    for (const slot of slots) used.set(`${slot.machine.name}\n${slot.side.dir}`, [slot.machine, slot.side.dir]);
    const results = await Promise.all([...used.values()].map(async ([machine, dir]) => [machine.name, dir, await sync(machine, dir)]));
    for (const [machineName, dir, result] of results) {
        if (result.code !== 0) throw new Error(`Copying the code to ${machineName}:${dir} failed: ${result.out.trim()}`);
    }
    say(`Code copied to ${results.length} checkouts`);
}

// Hand out the runs. A slot takes the next run of its edition; a machine starts no two runs within its stagger.
mkdirSync('server_data', { recursive: true });
const out = path.resolve(`server_data/${name}.json`);
const results = [];
const lastStart = new Map();
const queue = [...jobs];
const save = () => writeFileSync(out, JSON.stringify({ name, contender, jobs: option('jobs', ''), trips: results }, null, 1));
say(`${jobs.length} runs over ${slots.length} slots; results in ${out}`);

async function work(slot) {
    for (;;) {
        const index = queue.findIndex(job => job.edition === slot.edition);
        if (index < 0) return;
        const [job] = queue.splice(index, 1);
        const stagger = (slot.machine.stagger ?? (slot.edition === 'java' ? 30 : 10)) * 1000;
        for (;;) {
            const wait = (lastStart.get(slot.machine.name) ?? 0) + stagger - Date.now();
            if (wait <= 0) break;
            await new Promise(resolve => setTimeout(resolve, wait));
        }
        lastStart.set(slot.machine.name, Date.now());
        results.push(...await run(job, slot));
        save();
    }
}
await Promise.all(slots.map(work));

// The table: each edition's routes, there and back, then what went wrong.
for (const edition of Object.keys(SCRIPTS)) {
    const trips = results.filter(trip => trip.edition === edition);
    if (!trips.length) continue;
    console.log(`\n${edition}`);
    const table = summarize(trips);
    for (const [key, row] of Object.entries(table)) {
        const group = trips.filter(trip => `${trip.route}/${trip.leg}` === key);
        const deaths = group.reduce((sum, trip) => sum + (trip.deaths ?? 0), 0);
        const falls = group.reduce((sum, trip) => sum + (trip.falls?.length ?? 0), 0);
        console.log(`  ${key.padEnd(20)} arrived ${row.arrived.padEnd(6)} median ${String(row.seconds ?? '-').padStart(4)} s  deaths ${deaths}  long falls ${falls}`);
    }
    const failed = trips.filter(trip => trip.error);
    if (failed.length) console.log(`  runs with no trip: ${failed.map(trip => `${trip.route} ${trip.run} on ${trip.machine} (${trip.error.slice(0, 60)})`).join('; ')}`);
}
console.log(`\nAll trips: ${out}`);
process.exit(0);
