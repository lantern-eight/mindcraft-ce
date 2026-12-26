// Live checks of the whole agent: the MindServer, an agent's own process and a real server.
//   node tests/live/agent_scenarios.js [--edition=java|bedrock] [--port=55918] [--mind-port=8083]
//        recorded replies, no model, free
//   node tests/live/agent_scenarios.js --live-model [--model=<name>]
//        a real model (paid): the one --model= names, or the one in andy.json
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js). --port and --mind-port are the Java server's
// port and the MindServer's, to run beside other test servers.
//
// The agent runs with its Brain, Task and RP roles, each answered from a recording, and is told what a player
// would say:
//
//   1. "Collect three oak logs and craft one crafting table": the Brain sets a goal and directs a task; the
//      task tries the table first and is told what it lacks, gathers the logs from an oak it has to look
//      round for, crafts planks and the table, and the agent says so in chat. Two of the Task's recorded replies
//      can't be used, one empty and one with a tool call cut short, and it is asked again. With a real model
//      this is the whole run: the model has to get there by itself.
//   2. A minute of nothing to do: the finished work asks the model nothing more.
//   3. "Mine the ancient debris", then "stop" a second into the dig: the dig is cancelled and the agent says
//      so, still in the world as the same player. The job has the short tool list, and its dig is run by useTool.
//   4. It is sent across the yard from the page, which is told the route it plans, less of it as it goes and none once
//      it is there, and gets a map of the ground it saw.
//   5. A usage limit: the first job's last reply is said to have cost most of it, and the bot warned once then. A
//      reply that uses up the rest has it say once that it is pausing, and nothing more is asked of a model.
//   6. The MindServer stops the agent: a second player sees it leave the world at once. A Bedrock server that isn't
//      told keeps the player for some 15 s, and turns away an agent started again meanwhile.
//
// The agent plays as it is set up to, good-neighbor rules included, so what it is asked to break is what those
// rules let a bot break without asking anyone: a tree with its leaves, and a block of the natural ground.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { startAgent, joinWitness } from '../helpers/whole_agent.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const live = process.argv.includes('--live-model');
const model = arg('model');
const NAME = live ? 'CELiveModel' : 'CEReplay';
const G = GROUND_Y;
// The block the agent is told to stop digging, away from the oak.
const DEBRIS = { x: -4, y: G, z: 0 };
// How long the crafting goal may take: a real model thinks between every step.
const GOAL_MS = live ? 300000 : 90000;

const results = [];
/** One scene. They build on each other, so the first that fails ends the run. */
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

// What each role answers, in turn, when no model is asked.
const call = (name, args = {}) => ({ id: `call-${Math.random().toString(16).slice(2)}`, name, arguments: args });
const RECORDED = [
    { role: 'brain', calls: [call('addGoal', { name: 'crafting table', item: 'crafting_table', count: 1 }), call('directTask', { objective: 'Collect three oak logs and craft one crafting table; keep it in inventory.', model: 'worker', tools: ['collectBlocks', 'craftRecipe'] })] },
    { role: 'task' },
    { role: 'task', calls: [call('craftRecipe', '{"recipe_name": "crafting_')] },
    { role: 'task', calls: [call('craftRecipe', { recipe_name: 'crafting_table', num: 1 })] },
    { role: 'task', text: 'I am gathering the wood first.', calls: [call('collectBlocks', { type: 'oak_log', num: 3 })] },
    { role: 'task', calls: [call('craftRecipe', { recipe_name: 'oak_planks', num: 1 })] },
    { role: 'task', calls: [call('craftRecipe', { recipe_name: 'crafting_table', num: 1 })] },
    { role: 'task', calls: [call('taskDone', { summary: 'Gathered logs and crafted a table.' })] },
    { role: 'brain', calls: [call('completeGoal', { name: 'crafting table' }), call('say', { message: 'Got the logs and crafted your table.' }), call('wait')], usage: { input_tokens: 1000, output_tokens: 100, cost: 0.85 } },
    { role: 'rp', text: 'Got the logs and crafted your table.' },
    { role: 'brain', calls: [call('directTask', { objective: 'Mine the ancient debris.' })] },
    { role: 'task', calls: [call('findTools', { query: 'dig a block' })] },
    { role: 'task', calls: [call('useTool', { name: 'collectBlocks', args: { type: 'ancient_debris', num: 1 } })] },
    { role: 'brain', calls: [call('wait')], usage: { input_tokens: 1000, output_tokens: 100, cost: 0.2 } },
];

const stage = await openStage({ port: Number(arg('port') || 55918) });
const dir = mkdtempSync(path.join(tmpdir(), 'agent-live-'));
let agent, failed = false;
try {
    const cmd = stage.cmd;

    // The yard: a stone floor under open air, with an oak on it and a block of ancient debris. It is built
    // before any player is there, so the server is asked to keep it loaded meanwhile.
    await stage.keepLoaded(-16, -16, 16, 16);
    await cmd(`fill -12 ${G} -12 12 ${G + 7} 12 air`);
    await cmd(`fill -12 ${G - 1} -12 12 ${G - 1} 12 stone`);
    // The oak: a trunk four logs high under a cap of grown leaves, three of its logs in reach from the ground.
    // The leaves go in first, so that the trunk set among them tells each how near a log it is.
    await cmd(`fill 1 ${G + 3} -1 3 ${G + 4} 1 ${stage.block('oak_leaves', { persistent: false })}`);
    await cmd(`fill 2 ${G} 0 2 ${G + 3} 0 oak_log`);
    // Ancient debris is slow to dig, over five seconds with a diamond pickaxe: time to be told to stop in.
    await cmd(`setblock ${DEBRIS.x} ${DEBRIS.y} ${DEBRIS.z} ancient_debris`);
    await cmd(`setworldspawn 0 ${G} 0`);
    stage.fillsFit();
    await stage.noSpawning();
    await stage.clearEntities();

    // The agent: every role answered from the recording, or by a real model.
    const transcript = path.join(dir, 'replies.json');
    writeFileSync(transcript, JSON.stringify(RECORDED));
    const replay = { api: 'replay', model: transcript };
    const roles = { embedding: false, short_tool_list: !live, use_brain_agent: true, use_rp_agent: true, tool_narration: 'all' };
    const profile = live
        ? { ...(model ? { model } : JSON.parse(readFileSync('andy.json', 'utf8'))), name: NAME, ...roles }
        : { name: NAME, model: replay, use_function_calling: true, ...roles, usage_budget: { usd_per_session: 1 },
            model_selection: { enabled: true, default_task_model: 'worker', models: [{ id: 'worker', model: replay, notes: 'Recorded Task endpoint' }] } };
    rmSync(`bots/${NAME}`, { recursive: true, force: true }); // this script's own bot: nothing kept from its last run
    agent = await startAgent({ profile, dir, settings: {
        ...stage.settings, ...fairPlaySettings(), mindserver_port: Number(arg('mind-port') || 8083), init_message: '',
        num_examples: 0, max_messages: 100, load_memory: false, brain_check_in_seconds: 60, agent_max_steps: 20, agent_max_tool_calls: 40,
    } });
    // Facing south, the oak to its left: through a player's screen it is out of view until the bot looks round.
    await cmd(`tp ${NAME} 0.5 ${G} 0.5 0 0`);
    // The axe first, so that it is the one in hand.
    await cmd(`give ${NAME} iron_axe`);
    await cmd(`give ${NAME} diamond_pickaxe`);
    await stage.letGo();
    const state = () => agent.state;

    await scenario('full Brain/Task/RP crafting goal', async () => {
        agent.tell('ADMIN', 'Collect three oak logs and craft one crafting table. Keep the table in your inventory; do not place it.');
        await waitFor(() => state()?.inventory?.counts?.crafting_table >= 1 && !state().agentSystem.directive, GOAL_MS, () => agent.log.slice(-3000));
        await waitFor(() => agent.heard.some(m => /table/i.test(m) && /done|complete|crafted|finished/i.test(m)), 30000, () => JSON.stringify(agent.heard));
        assert.ok(agent.heard.length >= 3, 'Native content and per-tool narration must be visible');
        assert.equal(agent.log.includes('full response to ADMIN: ""!'), false, 'Legacy inline command path must not execute');
        if (!live) {
            // The last reply is said first and saved after, with the goal as it stands then.
            const read = () => JSON.parse(readFileSync(`bots/${NAME}/memory.json`, 'utf8'));
            await waitFor(() => read().agent_system.goals[0]?.status === 'completed', 10000, () => JSON.stringify(read().agent_system.goals));
            const saved = read();
            assert.ok(saved.turns.some(t => t.content.includes('craftRecipe: [failed]')), 'Missing crafting ingredients must return a typed failure');
            assert.equal(saved.agent_system.lastDirective.model, 'worker');
            assert.equal(agent.log.split('Asking again,').length - 1, 2, 'Each reply that could not be used must be asked for again');
            assert.ok(agent.heard.some(m => m.includes('gathering the wood')), 'Content accompanying a native call must reach chat');
        }
        return { inventory: state().inventory.counts };
    });

    // The rest follows the recording, which a real model doesn't.
    if (!live) {
        await scenario('65 seconds idle with no inference', async () => {
            // State broadcasts can precede the RP reply's usage update. Observe the completed reply before
            // taking the idle baseline.
            await waitFor(() => state().agentSystem.usage.roles.rp?.calls >= 1, 10000);
            const calls = state().agentSystem.usage.calls;
            await delay(65000);
            assert.equal(state().agentSystem.usage.calls, calls, 'Completed work must not keep invoking the Brain');
        });

        await scenario('natural-language stop cancels live work without reconnect', async () => {
            // Stood before the block and looking down at it, as a player asked about a block in front of them is.
            await cmd(`tp ${NAME} ${DEBRIS.x + 2.5} ${G} ${DEBRIS.z + 0.5} 90 45`);
            await delay(1000);
            const inHand = () => state().inventory.equipment.mainHand;
            assert.notEqual(inHand(), 'diamond_pickaxe', 'the pickaxe is in the bag until there is something to dig with it');
            agent.tell('ADMIN', 'Mine the ancient debris.');
            // The pickaxe comes to hand as the dig begins.
            await waitFor(() => inHand() === 'diamond_pickaxe', 30000, () => agent.log.slice(-1800));
            await delay(1000);
            agent.tell('ADMIN', 'stop');
            await waitFor(() => agent.heard.some(m => m === 'Stopped.'), 10000, () => agent.log.slice(-1800));
            const { turns } = JSON.parse(readFileSync(`bots/${NAME}/memory.json`, 'utf8'));
            assert.ok(turns.some(turn => /findTools: [\s\S]*collectBlocks/.test(turn.content)), 'the search for a tool is answered');
            assert.ok(agent.log.includes('Cancelled action output'), 'the dig was under way when the agent was told to stop');
            assert.ok(!(state().inventory.counts.ancient_debris > 0), 'the block was not mined');
            // One player the whole run: an agent that lost its connection is started again, and says so.
            assert.equal(agent.log.split(`${NAME} spawned.`).length - 1, 1, 'the agent joined the world once');
            assert.equal(agent.log.includes('Agent process exited'), false, 'the agent\'s process never ended');
        });

        await scenario('the page is told the route of a walk as it is walked, and what the bot remembers of the ground', async () => {
            await cmd(`tp ${NAME} -9.5 ${G} -9.5 -45 20`);
            await delay(1500);
            const routes = [];
            agent.onState(({ answers }) => routes.push(answers.planned_route));
            const walked = agent.ask('run-command', { name: 'goToCoordinates', params: { x: 9, y: G, z: 9, closeness: 1 } });
            await waitFor(() => routes.some(Boolean), 15000, () => agent.log.slice(-1800));
            const answer = await walked;
            await waitFor(() => routes.at(-1) === null, 10000, () => JSON.stringify(routes.at(-1)));
            // It may walk there in more than one stretch, by a way it knows first, and each is a route of its own. The page is
            // told once a second, so a last stretch the bot walks in less can go untold.
            const STRETCH = 5;
            const told = routes.filter(Boolean), goalOf = ({ goal }) => `${goal?.x},${goal?.z}`;
            const away = ({ points, goal }) => Math.hypot(points.at(-1)[0] - goal.x, points.at(-1)[2] - goal.z);
            const { goal: last } = told.at(-1);
            assert.ok(Math.hypot(last.x - 9, last.z - 9) <= STRETCH, JSON.stringify({ told: told.at(-1), answer }));
            assert.ok(answer.result.includes(`You have reached at 9, ${G}, 9.`), JSON.stringify(answer));
            assert.ok(told.every(route => route.status !== 'success' || away(route) <= 2), JSON.stringify(told));
            assert.ok(told.some((route, i) => i && goalOf(route) === goalOf(told[i - 1]) && route.steps < told[i - 1].steps), `less of it as it goes: ${told.map(route => `${route.steps} to ${goalOf(route)}`)}`);
            const { result: map, error } = await agent.ask('ask-bot', 'memory_map', { radius: 16 });
            assert.ok(map?.seen > 100, error ?? `${map?.seen} columns`);
            return { routes: told.map(route => `${route.steps} to ${goalOf(route)}`), columnsOnMap: map.seen };
        });

        await scenario('a usage limit is spoken of once when it is near and once when it is reached', async () => {
            const said = words => agent.heard.filter(m => m.includes(words)).length;
            assert.equal(said("I've used 85% of my usage limit for this session."), 1);
            agent.tell('ADMIN', 'Thanks, wait here for me.');
            await waitFor(() => said("I've reached my usage limit for this session"), 15000, () => agent.log.slice(-1800));
            // The state the MindServer hands out comes a moment after.
            await waitFor(() => state().agentSystem.usage.state === 'paused', 5000);
            const calls = state().agentSystem.usage.calls;
            agent.tell('ADMIN', 'Are you there?');
            await delay(5000);
            assert.equal(said('usage limit for this session'), 2, 'it is not said to each who asks');
            const { usage } = state().agentSystem;
            assert.deepEqual([usage.calls, usage.state, usage.resumes_at], [calls, 'paused', null]);
        });

        await scenario('a stopped agent is out of the world as its process ends', async () => {
            const witness = await joinWitness(stage);
            assert.ok(witness.bot.players[NAME], 'the witness knows the agent is in the world');
            agent.leave();
            await waitFor(() => agent.log.includes('Agent process exited'), 10000, () => agent.log.slice(-1800));
            const ended = Date.now();
            await waitFor(() => !witness.bot.players[NAME], 30000, 'the agent never left the world');
            const goneAfterMs = Date.now() - ended;
            witness.quit();
            assert.ok(goneAfterMs < 2000, `the server kept the player for ${goneAfterMs} ms`);
            return { goneAfterMs };
        });
    }
} catch (error) {
    failed = true;
    console.error(error);
} finally {
    console.log(JSON.stringify({ status: failed ? 'failed' : 'passed', liveModel: live, ...(live && model ? { model } : {}), results, messages: agent?.heard ?? [] }));
    await agent?.stop();
    await stage.stop();
    rmSync(dir, { recursive: true, force: true });
    process.exit(failed ? 1 : 0);
}
