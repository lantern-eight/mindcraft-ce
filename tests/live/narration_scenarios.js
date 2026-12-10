// Live checks of the agent's automatic behaviours and what it says of its work: the MindServer, an agent's own
// process and a real server, with recorded replies (no model calls, free to run).
//   node tests/live/narration_scenarios.js [--edition=java|bedrock] [--port=55918] [--mind-port=8083]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker and the `bedrock` branch's libraries (stage.js). --port and --mind-port are the Java server's
// port and the MindServer's, to run beside other test servers.
//
// The agent runs as it does by default, one model answering with no Brain over it, and the model's turns come
// slowly, as a real model's do. It stands on a dark path at night with twenty torches and is asked to light it:
//
//   1. It turns automatic torch placing on, then places three torches eight blocks apart by its own calls,
//      asking twice for a torch where one already stands. While its turns are pending it must not look idle,
//      so the automatic placing stays out of the way: three torches are used, the repeats are told "no
//      placement needed" rather than failing, and chat carries what the model said, in plain words, and none
//      of the tools' own output.
//   2. Moved on down the dark path with nothing asked of it, it places a torch by itself, and no model is
//      asked.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { openStage, waitFor, GROUND_Y } from './stage.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { startAgent, joinWitness } from '../helpers/whole_agent.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const NAME = 'CENarration';
const G = GROUND_Y;
// Where the three torches go, along the path, and where the bot is moved to afterwards.
const TORCH_X = [0, 8, 16], FURTHER_X = 25;

const results = [];
/** One scene. The second builds on the first, so the first that fails ends the run. */
const scenario = async (name, fn) => {
    const started = Date.now();
    try {
        const details = await fn();
        const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
        results.push(result);
        console.log(JSON.stringify(result));
    } catch (error) {
        const result = { name, status: 'failed', durationMs: Date.now() - started, error: error.message };
        results.push(result);
        console.log(JSON.stringify(result));
        throw error;
    }
};

// What the model answers, turn by turn, each after a wait of its own.
const call = (name, args = {}) => ({ id: `${name}-${Math.random().toString(16).slice(2)}`, name, arguments: args });
const RECORDED = [
    { role: 'task', delay_ms: 2000, calls: [call('setMode', { mode_name: 'torch_placing', on: true })] },
    { role: 'task', delay_ms: 2500, calls: [call('placeHere', { type: 'torch' })] },
    { role: 'task', delay_ms: 2500, text: "I'm spreading torches along the path.", calls: [call('goToCoordinates', { x: TORCH_X[1] + 0.5, y: G, z: 0.5, closeness: 0.2 })] },
    { role: 'task', delay_ms: 2500, calls: [call('placeHere', { type: 'torch' })] },
    { role: 'task', delay_ms: 2500, calls: [call('placeBlockAt', { type: 'torch', x: TORCH_X[1], y: G, z: 0 })] },
    { role: 'task', delay_ms: 2500, text: "I'm lighting the next dark patch.", calls: [call('goToCoordinates', { x: TORCH_X[2] + 0.5, y: G, z: 0.5, closeness: 0.2 })] },
    { role: 'task', delay_ms: 2500, calls: [call('placeHere', { type: 'torch' })] },
    { role: 'task', delay_ms: 2500, text: 'The path is lit now.' },
];

const stage = await openStage({ port: Number(arg('port') || 55918) });
const dir = mkdtempSync(path.join(tmpdir(), 'narration-live-'));
let agent, witness, failed = false;
try {
    const cmd = stage.cmd;

    // The script's own eyes, under the ground beside the path: they read the torches back.
    witness = await joinWitness(stage);
    await witness.waitUnder(8, 4);

    // The path: a stone floor under open air, at midnight, with the night held still.
    await cmd(`fill -8 ${G} -8 28 ${G + 7} 8 air`);
    await cmd(`fill -8 ${G - 1} -8 28 ${G - 1} 8 stone`);
    await cmd(`setworldspawn 0 ${G} 0`);
    stage.fillsFit();
    await stage.freezeDay();
    await cmd('time set midnight');
    await stage.noSpawning();
    await stage.clearEntities();

    // The agent: one model, answered from the recording, with every automatic behaviour off but the one the
    // model turns on.
    const transcript = path.join(dir, 'replies.json');
    writeFileSync(transcript, JSON.stringify(RECORDED));
    const profile = {
        name: NAME, model: { api: 'replay', model: transcript }, embedding: false, cooldown: 0,
        use_function_calling: true, use_brain_agent: false, tool_narration: 'periodic', tool_narration_every: 3,
        tool_narration_max_silence_seconds: 30,
        modes: { torch_placing: false, item_collecting: false, hunting: false, elbow_room: false, idle_staring: false },
    };
    rmSync(`bots/${NAME}`, { recursive: true, force: true }); // this script's own bot: nothing kept from its last run
    agent = await startAgent({ profile, dir, settings: {
        ...stage.settings, ...fairPlaySettings(), mindserver_port: Number(arg('mind-port') || 8083), init_message: '',
        num_examples: 0, max_messages: 200, load_memory: false, allow_insecure_coding: false,
    } });
    await cmd(`tp ${NAME} ${TORCH_X[0] + 0.5} ${G} 0.5 0 0`);
    await cmd(`give ${NAME} torch 20`);
    const state = () => agent.state;

    // Whether the agent looked idle, at each state the MindServer handed out while the model's turns were going.
    const workStates = [];
    let working = false;
    agent.onState(now => {
        if (working && now.agentSystem.usage.calls >= 1 && now.agentSystem.usage.calls < RECORDED.length) workStates.push(now.action.isIdle);
    });

    await scenario('default-mode torch work and plain-language periodic narration', async () => {
        working = true;
        agent.tell('ADMIN', 'Light the path with three spaced torches.');
        await waitFor(() => agent.heard.includes('The path is lit now.') && state()?.action.isIdle, 90000, () => agent.log.slice(-2500));
        working = false;
        assert.ok(workStates.length > 0);
        assert.ok(workStates.every(idle => idle === false), 'A pending native loop must not look idle to background behaviors');
        assert.equal(state().inventory.counts.torch, 17, 'Three actual torches should be consumed; repeated placement must consume none');
        assert.ok(!agent.log.includes('Mode torch_placing finished'), 'Automatic lighting must not compete during model turns');
        const saved = JSON.parse(readFileSync(`bots/${NAME}/memory.json`, 'utf8'));
        assert.ok(saved.turns.some(t => t.content.includes('No placement needed.')), 'Repeated placement must be an explicit successful no-op');
        assert.ok(!saved.turns.some(t => t.role === 'system' && t.content.includes('[failed')), 'The automatic/manual sequence must not produce false placement failures');
        assert.ok(agent.heard.includes("I'm spreading torches along the path."), 'Periodic narration should preserve useful model content');
        assert.ok(agent.heard.every(m => !/pathfind|non-destructive|torch_|placeHere|placeBlockAt|already at|\(-?\d+,/i.test(m)), 'Chat must not contain internal placement or movement output');
        const standing = () => TORCH_X.map(x => witness.blockAt(x, G, 0));
        await waitFor(() => standing().every(name => name === 'torch'), 5000, () => `the path holds ${standing().join(', ')} where the three torches should stand`);
        return { messages: agent.heard, workStates: workStates.length };
    });

    await scenario('automatic torch behavior resumes when the native loop is actually idle', async () => {
        const calls = state().agentSystem.usage.calls;
        await cmd(`tp ${NAME} ${FURTHER_X + 0.5} ${G} 0.5`);
        await waitFor(() => state().inventory.counts.torch === 16 && agent.log.includes('Mode torch_placing finished'), 15000, () => agent.log.slice(-1200));
        assert.equal(state().agentSystem.usage.calls, calls, 'Normal idle torch behavior must resume without inference');
    });
} catch (error) {
    failed = true;
    console.error(error);
} finally {
    console.log(JSON.stringify({ status: failed ? 'failed' : 'passed', results }));
    await agent?.stop();
    witness?.quit();
    await stage.stop();
    rmSync(dir, { recursive: true, force: true });
    process.exit(failed ? 1 : 0);
}
