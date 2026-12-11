// SPDX-License-Identifier: CC0-1.0
// Chest owners and sorting through the whole agent: MindServer, the agent process, a real server.
//   node tests/live/storage_agent_scenarios.js [--edition=java|bedrock] [--port=55938] [--mind-port=8084]
//        recorded replies, no model, free
//   node tests/live/storage_agent_scenarios.js --live-model [--model=<name>] [--runs=5]
//        a real model (paid): the one --model= names, or the one in andy.json
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker and the `bedrock` branch's libraries (stage.js). --port and --mind-port are the Java server's
// port and the MindServer's, to run beside other test servers.
//
// The other chest tests call the commands directly. This one is told things in plain words, the way
// players do: "that chest is mine", "sort my chests", "keep them tidy". With recorded replies it
// checks the wiring a unit test cannot reach: that the chest commands are offered to the model as
// tools, that who is speaking is known when one runs, and that what was said is on disk afterwards.
// With a real model it checks the part only a model can fail: choosing the right command from the
// words. A model's answers vary, so that mode runs the conversation several times and reports how
// often each step came out right, never a single pass or fail.
//
// The server console builds the room. A second player of the script's own, out of the agent's sight under the
// floor, opens every chest to read it back.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { planSort } from '../../src/agent/storage/sort_plan.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { startAgent, joinWitness } from '../helpers/whole_agent.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const live = process.argv.includes('--live-model');
const model = arg('model');
const runs = live ? Number(arg('runs') || 3) : 1;
const MIND_PORT = Number(arg('mind-port') || 8084);
const patience = live ? 180000 : 45000;     // how long one thing a player says gets to take effect
const G = GROUND_Y;

// The room: four chests in a row east of the bot, all in view. Two will be Alice's, one Bob's, and
// one is claimed only in the last step.
const ALICE_1 = [3, G, -3], ALICE_2 = [3, G, -1], LATER = [3, G, 1], BOB = [3, G, 3];
const CHESTS = [ALICE_1, ALICE_2, LATER, BOB];
const FILL = [
    [ALICE_1, { 0: 'cobblestone 40', 5: 'oak_log 10', 9: 'cobblestone 30' }],
    [ALICE_2, { 2: 'oak_log 20', 7: 'dirt 5' }],
    [LATER, { 1: 'stone 3', 4: 'stone 4' }],
    [BOB, { 0: 'sand 7', 3: 'sand 9' }],
];
const SAID = [
    ['Bob', `The chest at ${BOB.join(' ')} is mine.`],
    ['Alice', `The chests at ${ALICE_1.join(' ')} and ${ALICE_2.join(' ')} are mine.`],
    ['Alice', 'Please sort my chests.'],
    ['Alice', `The chest at ${LATER.join(' ')} is mine too. From now on you can always keep my chests tidy without asking.`],
];
// What a model that understood would call, for the run with no model.
const call = (name, args = {}) => ({ id: `call-${Math.random().toString(16).slice(2)}`, name, arguments: args });
const at = ([x, y, z]) => ({ x, y, z });
const RECORDED = [
    { calls: [call('markChest', { ...at(BOB), owner: 'Bob', sorting: 'same' })] },
    { text: 'Noted: that chest is yours, Bob.' },
    { calls: [call('markChest', { ...at(ALICE_1), owner: 'Alice', sorting: 'same' }), call('markChest', { ...at(ALICE_2), owner: 'Alice', sorting: 'same' })] },
    { text: 'Noted: those two are yours, Alice.' },
    { calls: [call('sortChests', { whose: 'Alice', distance: 8 })] },
    { text: 'Your chests are sorted, Alice.' },
    { calls: [call('markChest', { ...at(LATER), owner: 'Alice', sorting: 'same' })] },
    { calls: [call('markChests', { which: 'Alice', distance: 8, owner: 'same', sorting: 'always' })] },
    { text: 'I will keep your chests tidy.' },
];

const stage = await openStage({ port: Number(arg('port') || 55938) });
const dir = mkdtempSync(path.join(tmpdir(), 'storage-agent-live-'));
const cmd = stage.cmd;
const outcomes = [];        // one per run: { step name: true | false }
const names = [];           // the name the agent played under in each run, for the tidying at the end
let agent, witness;

const show = slots => slots.map(s => (s ? `${s.name} x${s.count}` : '-')).join(' ');
/** The bot's last few turns, from its saved history: what its tools answered, which the log leaves out. */
function lastTurns(name, count = 4) {
    try {
        const turns = JSON.parse(readFileSync(`bots/${name}/memory.json`, 'utf8')).turns ?? [];
        return JSON.stringify(turns.slice(-count).map(t => `${t.role}: ${String(t.content).slice(0, 300)}`));
    } catch (error) { return `(none: ${error.message})`; }
}
/** What the bot has written down about chests, read from its own file. */
function book(name) {
    const folder = `bots/${name}/storage`;
    for (const scope of existsSync(folder) ? readdirSync(folder) : []) {
        const file = path.join(folder, scope, 'chests.json');
        if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')).chests;
    }
    return [];
}

/** One conversation, from an empty book: a fresh agent, the room rebuilt, the four things said. */
async function converse(run) {
    const passed = {};
    // A player of its own each run: a server may keep the last run's on its list for a while after it has gone.
    const name = `${live ? 'ChestLive' : 'ChestReplay'}${run}`;
    names.push(name);
    const entry = ([x, y, z]) => book(name).find(chest => chest.x === x && chest.y === y && chest.z === z) ?? {};
    rmSync(`bots/${name}`, { recursive: true, force: true });       // this test's own bot: no book, no memory from the last run
    for (const [pos, stacks] of FILL) {
        await cmd(`setblock ${pos.join(' ')} air`);
        await cmd(`setblock ${pos.join(' ')} chest`);
        for (const [slot, stack] of Object.entries(stacks)) await stage.putInSlot(...pos, slot, ...stack.split(' '));
    }
    await delay(500);
    const before = { later: show(await witness.readChest(LATER)), bob: show(await witness.readChest(BOB)) };

    const transcript = path.join(dir, `replies-${run}.json`);
    writeFileSync(transcript, JSON.stringify(RECORDED));
    const profile = live ? { ...(model ? { model } : JSON.parse(readFileSync('andy.json', 'utf8'))), name, embedding: false }
        : { name, model: { api: 'replay', model: transcript }, embedding: false, use_function_calling: true, use_brain_agent: false, use_rp_agent: false };
    agent = await startAgent({ profile, dir, settings: {
        ...stage.settings, mindserver_port: MIND_PORT, init_message: '',
        num_examples: 0, max_messages: 100, load_memory: false, agent_max_steps: 20, agent_max_tool_calls: 40,
        ...fairPlaySettings(), world_memory: true, chest_sorting: true,
    } });
    await cmd(`tp ${name} 0.5 ${G} 0.5 -90 0`);
    // Time to look around: under fair play the bot knows only chests it has seen. Its idle look turns toward the
    // way it has looked at least lately, which after being put here facing the chests is away from them, and
    // through a player's screen the circle takes some seconds, more on a busy machine: after a fixed four
    // seconds it had often not yet turned back to the chest a player then named, and rightly didn't know of it.
    // So this waits, as the witness sees the bot's head (mineflayer's yaw: 0 north, a quarter turn west), until it
    // has had each chest on its screen for half a second (three looks in a row, a quarter second apart), and a
    // moment more for what it saw to be noted. (The witness's client misreads another player's pitch on 26.3, so
    // this goes by the yaw alone: the chests are on the floor a few blocks off, low on a level look.)
    const gaze = [];
    const towards = ([x, , z]) => Math.atan2(-(x + 0.5 - 0.5), -(z + 0.5 - 0.5));     // from where it stands
    const off = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    // On the screen across: within 51 degrees of where the head points (the narrow view's 70 degrees are the
    // screen's height, at 16:9). A chest counts within 48, a little inside the edge.
    const ON_SCREEN = 48 * Math.PI / 180;
    const facing = new Map(), faced = new Set();    // looks in a row each chest has been on the screen in; done
    const sampleGaze = setInterval(() => {
        const yaw = witness.bot.players[name]?.entity?.headYaw;
        if (yaw === undefined) return;
        gaze.push(yaw.toFixed(2));
        for (const pos of CHESTS) {
            facing.set(pos, off(yaw, towards(pos)) < ON_SCREEN ? (facing.get(pos) ?? 0) + 1 : 0);
            if (facing.get(pos) >= 3) faced.add(pos);
        }
    }, 250);
    sampleGaze.unref?.();
    // A client that is never told where another player's head points (none has come in four seconds) leaves only
    // the fixed wait there was before.
    await delay(4000);
    if (gaze.length) await waitFor(() => faced.size === CHESTS.length, 30000, () => `the bot never faced every chest: ${gaze.join(' ')}`);
    await delay(1000);
    const say = async n => { clearInterval(sampleGaze); agent.tell(...SAID[n]); await delay(300); };
    /** Waits for a thing said to take effect. A step that never does is a miss, not the end of the run. */
    const step = async (title, check) => {
        try { await waitFor(check, patience, () => `${agent.log.slice(-1500)}\nlast turns: ${lastTurns(name)}\nlooked (yaw): ${gaze.join(' ')}`); passed[title] = true; }
        catch (error) { passed[title] = false; if (!live) throw error; }
    };

    await say(0);
    await step('"that chest is mine": written down as Bob\'s', () => entry(BOB).owner === 'Bob');
    await say(1);
    await step('"those two are mine": written down as Alice\'s', () => entry(ALICE_1).owner === 'Alice' && entry(ALICE_2).owner === 'Alice');
    await say(2);
    await step('"sort my chests": Alice\'s two are in order, and it is noted that she asked', () => entry(ALICE_1).lastSorted?.by === 'Alice' && entry(ALICE_2).lastSorted?.by === 'Alice');
    await delay(live ? 5000 : 1500);    // long enough for a sort that should not have started to show
    const sorted = [{ id: 'a1', slots: await witness.readChest(ALICE_1) }, { id: 'a2', slots: await witness.readChest(ALICE_2) }];
    const count = (item, chests) => chests.reduce((n, chest) => n + chest.slots.reduce((m, s) => m + (s?.name === item ? s.count : 0), 0), 0);
    passed['"sort my chests": nothing gained or lost, and a second sort would move nothing'] = planSort(sorted).moves.length === 0
        && count('cobblestone', sorted) === 70 && count('oak_log', sorted) === 30 && count('dirt', sorted) === 5;
    passed['"sort my chests": Bob\'s chest and the unclaimed one are slot for slot as they were'] = show(await witness.readChest(BOB)) === before.bob && show(await witness.readChest(LATER)) === before.later;
    await say(3);
    await step('"that one is mine too, keep them tidy": all three are Alice\'s and may always be sorted', () => [ALICE_1, ALICE_2, LATER].every(pos => entry(pos).owner === 'Alice' && entry(pos).sorting === 'always'));
    passed['and Bob\'s is still his, sorted only when asked'] = entry(BOB).owner === 'Bob' && entry(BOB).sorting === undefined;
    if (!live) for (const [title, ok] of Object.entries(passed)) assert.ok(ok, `${title}: ${JSON.stringify({ book: book(name), heard: agent.heard, sorted: sorted.map(c => show(c.slots)) })}`);

    await agent.stop();
    agent = null;
    await delay(1500);
    return passed;
}

let failed = false;
try {
    // The script's own hands, under the floor between the chests: within reach of all four.
    witness = await joinWitness(stage);
    await witness.waitUnder(3, 0);

    // The room: a stone floor under open air.
    await cmd(`fill -12 ${G} -12 12 ${G + 7} 12 air`);
    await cmd(`fill -12 ${G - 1} -12 12 ${G - 1} 12 stone`);
    await cmd(`setworldspawn 0 ${G} 0`);
    stage.fillsFit();
    await stage.noSpawning();
    await stage.clearEntities();

    for (let run = 1; run <= runs; run++) {
        const passed = await converse(run);
        outcomes.push(passed);
        console.log(JSON.stringify({ run, passed }));
    }
    // How often each step came out right. With recorded replies that is every time, or the run has failed.
    const rates = Object.fromEntries(Object.keys(outcomes[0]).map(title => [title, `${outcomes.filter(o => o[title]).length} of ${outcomes.length}`]));
    console.log(JSON.stringify({ status: 'passed', liveModel: live, ...(live && model ? { model } : {}), runs: outcomes.length, rates }));
} catch (error) {
    failed = true;
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, runsDone: outcomes.length }));
} finally {
    await agent?.stop();
    witness?.quit();
    await stage.stop();
    for (const name of names) rmSync(`bots/${name}`, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
    process.exit(failed ? 1 : 0);
}
