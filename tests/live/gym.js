// SPDX-License-Identifier: CC0-1.0
// The gym: a model plays a set of small scenarios as the whole agent, each scenario is judged by a check a
// program can make, and every run leaves a training trace with its verdict beside it.
//   node tests/live/gym.js [--edition=java|bedrock] [--scenarios=id,id] [--runs=1] [--port=55970] [--mind-port=]
//        recorded replies, no model, free: shows each scenario can be passed, and that the gym works
//   node tests/live/gym.js --profile=<file.json> [--label=<name>] [--runs=3] [--out=<file.json>] [--rules=<file.json>]
//        the models the profile names, on every role it names one for. A hosted model is PAID FOR: ask before
//        running it. A model served on your own computer costs nothing. --rules= is a list of training rules
//        for this round's traces (docs/training-traces.md), asked before the ones in settings.js
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js). Run it from the repository's folder.
//
// Each run is one scenario (tests/live/gym/scenarios.js) played once: the yard is cleared and built, a fresh
// agent with no memory joins away from it, is stood in the middle of it and given what the scenario starts it
// with, a player says what is wanted (and, in some scenarios, something more once the work is under way), and
// the run ends when every check passes with no work left running, or when the time is up. The agent's own
// process records the run as a training trace (docs/training-traces.md); the gym writes the verdict into that
// run's folder as scenario.json, so a trace says by itself whether what it holds worked. A run the gym
// itself broke (the server, the agent's process), or the model's host left unanswered, gets the verdict `error`
// and counts for nothing. A run of a
// model that a training rule says may never be trained on leaves its numbers and no trace.
//
// What it prints: a line of JSON per run, a table of the round (docs/gym.md), and a last line of JSON that sums
// the round up. The round is also saved to a file under server_data/, or where --out= says.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { openStage, delay, EDITION, GROUND_Y } from './stage.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { startAgent } from '../helpers/whole_agent.js';
import { tempDir } from '../helpers/temp_dir.js';
import { verdictOf, unansweredBy, summarizeTrace, ruledOut, withoutWords, roundTable } from '../helpers/gym_report.js';
import { listRuns, readRun, ruleProblem, writeScenario } from '../../src/agent/training/index.js';
import rootSettings from '../../settings.js';
import { SCENARIOS } from './gym/scenarios.js';

const option = (name, fallback = null) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const profileFile = option('profile');
// Whether a round's traces may be trained on is for whoever read the model's terms to say. A rules file says it
// for a round without the settings every agent of this checkout runs on having to say it for all of them.
const rulesFile = option('rules');
const roundRules = rulesFile ? JSON.parse(readFileSync(rulesFile, 'utf8')) : [];
if (!Array.isArray(roundRules)) throw new Error('--rules= takes a JSON file holding a list of training rules');
// A rule that can't be used would be passed over, and a round's traces marked, or deleted, by another one.
for (const [index, rule] of roundRules.entries()) {
    const problem = ruleProblem(rule);
    if (problem) throw new Error(`Rule ${index + 1} of ${rulesFile} can't be used: ${problem}. It is ${JSON.stringify(rule)}`);
}
const RUNS = Number(option('runs', 1));
if (!Number.isInteger(RUNS) || RUNS < 1) throw new Error('--runs= takes a whole number of runs, 1 or more');
const wanted = option('scenarios')?.split(',');
const scenarios = wanted ? wanted.map(id => {
    const scenario = SCENARIOS.find(each => each.id === id);
    if (!scenario) throw new Error(`No scenario "${id}". There are: ${SCENARIOS.map(each => each.id).join(', ')}`);
    return scenario;
}) : SCENARIOS;
// A scenario that names its editions is played on those alone: one whose checks read the world needs a console
// that answers (stage.js), which a Bedrock server's is not yet.
const playable = scenarios.filter(scenario => !scenario.editions || scenario.editions.includes(EDITION));
for (const scenario of scenarios) {
    if (!playable.includes(scenario)) console.log(JSON.stringify({ name: scenario.id, status: 'skipped', reason: `not played on ${EDITION} yet` }));
}
const port = Number(option('port', 55970));
const mindPort = Number(option('mind-port', port + 5));
const label = option('label', profileFile ? path.basename(profileFile, '.json') : 'recorded');
const G = GROUND_Y;
// The player who asks. The MindServer's own name for a message sent from its page.
const ASKER = 'ADMIN';
// One name a MindServer port, so two gyms side by side on one machine keep their bots apart. At most 16 letters.
const NAME = `Gym${mindPort}`.slice(0, 16);
const BOT = path.join('bots', NAME);
const TRACES = path.join('training', NAME);
// What the MindServer writes down of everything its agents say, one file a port.
const CHAT_LOG = path.join('bots', mindPort === 8080 ? 'firehose.jsonl' : `firehose_${mindPort}.jsonl`);
// Where an agent joins the world: off the yard, some 30 blocks from where it will stand. It is the world's spawn,
// where a server puts a player it has not met (or within ten blocks of it), and where each run leaves its
// agent, which is where a server puts a player it has. A bot that has looked a way from about where it stands
// does not turn to look that way again for a while. One that joined beside its place and was moved onto it
// would count what it saw from the first spot as seen from the second, and miss a tree in front of it.
const JOIN = [-22, G, -22];
// The round's ID: in the name of its results file, and at the start of the ID each run's trace is given.
const roundId = `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}-${randomBytes(2).toString('hex')}`;
const out = path.resolve(option('out', path.join('server_data', `gym-${label}-${roundId}.json`)));
// How long the last check must stay passed, with no work running, before the run is over: time for the agent
// to say what it did.
const SETTLE_MS = 3000;

// The agent's profile: the file given, or every role answered from the scenario's recording.
function profileFor(scenario, transcript) {
    if (profileFile) {
        const given = JSON.parse(readFileSync(profileFile, 'utf8'));
        // The gym plays in Brain mode unless the profile says otherwise.
        return { use_brain_agent: true, ...given, name: NAME };
    }
    writeFileSync(transcript, JSON.stringify(scenario.recorded));
    return { name: NAME, model: { api: 'replay', model: transcript }, use_function_calling: true, embedding: false,
        use_brain_agent: true, use_rp_agent: false, tool_narration: 'none' };
}

const stage = await openStage({ port });

// How long an answer about the world is good for. The checks are asked twice a second, and each question to the
// server is a line on its console.
const WORLD_MS = 1500;
// The world as a check may ask about it, as the server says it is and not as the agent believes: whether a block
// is of a kind, and what a chest holds, as item counts. A chest that is no longer there holds nothing.
function worldView() {
    const asked = new Map();
    const once = (key, ask) => {
        const last = asked.get(key);
        if (last && Date.now() - last.at < WORLD_MS) return last.answer;
        const answer = ask();
        asked.set(key, { at: Date.now(), answer });
        return answer;
    };
    return {
        blockIs: (x, y, z, name) => once(`block ${x} ${y} ${z} ${name}`, () => stage.blockIs(x, y, z, name)),
        holds: (x, y, z) => once(`chest ${x} ${y} ${z}`, async () => {
            const counts = {};
            const held = await stage.contents(null, x, y, z).catch(caught => { if (caught.code === 'NO_CONTAINER') return []; throw caught; });
            for (const stack of held) if (stack) counts[stack.name] = (counts[stack.name] || 0) + stack.count;
            return counts;
        }),
    };
}
const dir = tempDir('gym-');
const runs = [];
let stopped = false;
process.once('SIGINT', () => { stopped = true; });

async function play(scenario, run) {
    const yard = { stage, cmd: stage.cmd, G, name: NAME };
    const startedAt = new Date().toISOString(), started = Date.now();
    // This playing's own ID, in its trace's manifest and scenario.json. Each run has one of its own, so that
    // whatever divides traces into sets (to train on, to check against) can put two runs on either side.
    const playId = `${roundId}-${scenario.id}-${run}`;
    const before = new Set(listRuns(TRACES));
    // The trace folders this run has made so far, oldest first.
    const made = () => listRuns(TRACES).filter(each => !before.has(each));
    let agent = null, checks = [], timedOut = false, error = null;
    try {
        // The yard: a stone floor under open air, built before any player is there.
        await stage.keepLoaded(-16, -16, 16, 16);
        await stage.cmd(`fill -12 ${G} -12 12 ${G + 7} 12 air`);
        await stage.cmd(`fill -12 ${G - 1} -12 12 ${G - 1} 12 stone`);
        await scenario.build(yard);
        await stage.cmd(`setworldspawn ${JOIN.join(' ')}`);
        stage.fillsFit();
        await stage.noSpawning();
        await stage.clearEntities();

        // A fresh agent: nothing the last run left is this run's, not what was said and not what it remembers
        // of the world, which held the last run's yard. The traces are kept elsewhere, and stay.
        rmSync(BOT, { recursive: true, force: true });
        agent = await startAgent({ profile: profileFor(scenario, path.join(dir, `replies-${scenario.id}.json`)), dir, settings: {
            ...stage.settings, ...fairPlaySettings(), mindserver_port: mindPort, init_message: '', load_memory: false, max_messages: 100,
            ...(profileFile ? {} : { num_examples: 0, brain_check_in_seconds: 0 }),
            training: { ...rootSettings.training, rules: [...roundRules, ...(rootSettings.training?.rules ?? [])], capture: true,
                scenario: { id: scenario.id, playId, seed: null } },
        } });
        await stage.cmd(`clear ${NAME}`);
        // Onto the middle of the yard, facing east, where a scenario builds: a bot knows only what it has seen,
        // and a scenario here is about doing the thing, not about finding it. The facing is where it starts.
        // An idle bot looks about, and one about to search turns to the ways it has not looked from there.
        await stage.cmd(`tp ${NAME} 0.5 ${G} 0.5 -90 0`);
        await scenario.equip(yard);
        await stage.letGo();
        await delay(1000);

        agent.tell(ASKER, scenario.ask);
        const asked = Date.now();
        let passedSince = null;
        // What a check is given: the bag, what was said, where the agent stands, the world, and `memo`, this
        // run's own notes, for a check of something that was true at some time (it went there).
        const world = worldView(), memo = {};
        // What the player says later, each once, when its time comes.
        const later = [...(scenario.later ?? [])];
        for (;;) {
            const view = { counts: agent.state?.inventory?.counts ?? {}, heard: agent.heard,
                position: agent.state?.gameplay?.position ?? null, world, memo };
            for (const next of [...later]) {
                if (!next.when(view)) continue;
                later.splice(later.indexOf(next), 1);
                agent.tell(ASKER, next.say);
            }
            checks = await Promise.all(scenario.checks.map(check => check(view)));
            const working = Boolean(agent.state?.agentSystem?.directive);
            // Not over while the player still has something to say.
            if (checks.every(check => check.passed) && !working && !later.length) {
                passedSince ??= Date.now();
                if (Date.now() - passedSince >= SETTLE_MS) break;
            } else passedSince = null;
            if (Date.now() - asked > scenario.timeMs) { timedOut = true; break; }
            if (stopped) throw new Error('The gym was stopped.');
            // An agent whose process dies is started again, with nothing of the run in its head. That makes
            // a second trace, and is the end of a run that can be judged.
            if (made().length > 1) throw new Error('The agent restarted during the run.');
            await delay(500);
        }
    } catch (caught) {
        error = caught;
        console.error(caught);
    } finally {
        // Left where the next run's agent is to join.
        if (agent) await stage.cmd(`tp ${NAME} ${JOIN[0] + 0.5} ${G} ${JOIN[2] + 0.5}`).catch(() => {});
        await agent?.stop();
        // An agent's program ends without telling the server. A Java server sees the connection close. A
        // Bedrock server goes on listing the player for some seconds, and turns the same name away meanwhile
        // (docs/bedrock.md): told to put the player out, it lets the next run's agent in at once.
        if (agent && EDITION === 'bedrock') await stage.cmd(`kick ${NAME}`).catch(() => {});
    }

    const timeMs = Date.now() - started;
    // The run's trace is the folder that was not there before. The verdict goes in beside it. A run that left
    // more than one is an error, and each of them is told so.
    const traces = made();
    const read = traces.map(each => readRun(each));
    const summary = read[0] ? summarizeTrace(read[0]) : null;
    // A run the model's host left unanswered is not the model's to have failed.
    const { verdict, reason } = verdictOf(checks, { timedOut, error, unanswered: read[0] ? unansweredBy(read[0]) : null });
    // A trace a rule says may never be trained on is not kept. It is no example, and what the maker's terms
    // hold back is what the model wrote, which is what a trace is. The run's numbers are in the summary. The
    // other places its words are in go too: the agent's folder, the chat log, and what the checks and tools quote.
    const ruled = [...new Set(read.flatMap(each => ruledOut(each.manifest)))];
    for (const each of traces) {
        if (ruled.length) rmSync(each, { recursive: true, force: true });
        else writeScenario(each, { scenarioId: scenario.id, suite: 'gym', playId, seed: null, startedAt, endedAt: new Date().toISOString(),
            verdict, reason, checks, timeMs });
    }
    if (ruled.length) for (const left of [BOT, CHAT_LOG]) rmSync(left, { recursive: true, force: true });
    const kept = ruled.length ? withoutWords(checks, summary) : { checks, summary };
    // `name` and `status` are how every live script's lines say what ran and how it went.
    const result = { name: scenario.id, status: verdict === 'pass' ? 'passed' : 'failed', scenarioId: scenario.id, run, verdict, reason,
        timeMs, checks: kept.checks, trace: ruled.length ? null : traces[0] ?? null, ...(ruled.length ? { traceDropped: ruled } : {}), summary: kept.summary };
    runs.push(result);
    console.log(JSON.stringify(result));
}

try {
    for (const scenario of playable) {
        for (let run = 1; run <= RUNS && !stopped; run++) await play(scenario, run);
    }
} finally {
    await stage.stop();
}

const table = roundTable(label, runs);
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ label, roundId, edition: EDITION, profile: profileFile ? path.basename(profileFile) : null, runs }, null, 2));
console.log(`\n${table}\n\nSaved to ${out}`);
// A recorded round is a check of the gym itself: every scenario must pass. A model's round is a measurement.
const broken = !profileFile && runs.some(run => run.verdict !== 'pass');
const count = verdict => runs.filter(run => run.verdict === verdict).length;
console.log(JSON.stringify({ summary: true, status: broken ? 'failed' : profileFile ? 'measured' : 'passed', label,
    passed: count('pass'), failed: count('fail'), errors: count('error') }));
process.exit(broken ? 1 : 0);
