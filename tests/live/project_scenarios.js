// SPDX-License-Identifier: CC0-1.0
// Live checks of the shared project list with three bots and a person: the MindServer, an agent each in a process of its
// own, and a real server, with recorded replies (no model calls, free to run). A bot of the script's own plays Sam, a
// person, and the script reads and changes the list as the MindServer's page does.
//   node tests/live/project_scenarios.js [--edition=java|bedrock] [--port=55976] [--mind-port=8087]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
//   1. Sam asks two of the bots for the same thing at once, and it is one project; both reach for the same part, and
//      each ends up with one of its own.
//   2. A free bot that heard nothing of it takes the part it likes, unasked by anyone.
//   3. Logs are counted in the bags of all and in a chest one of them filled, each once, and the part ticks itself
//      off, with no request to a model for it. The one that became planks on the way stays counted.
//   4. A bed one of them sets up and takes along again counts once each time, and so it does when another takes it.
//   5. Sam takes a part in chat; the bots leave it alone, and it is Sam's to close.
//   6. One bot dies and does nothing more, another leaves: a third takes over the parts of both, the page's too.
//   7. When all of it is done, Sam is told, once.
import { rmSync } from 'node:fs';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { joinWitness, recordedProfiles, startAgents } from '../helpers/whole_agent.js';
import { tempDir } from '../helpers/temp_dir.js';
import { createReport } from './bedrock_fixture.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const G = GROUND_Y;
const ADA = 'Ada', BEN = 'Ben', CAL = 'Cal', SAM = 'Sam';
const MIND_PORT = Number(arg('mind-port') || 8087);
const ALL_DONE = 'Sam, the house is ready.';
const { step, summary } = createReport();

const call = (name, args = {}) => ({ id: `${name}-${Math.random().toString(16).slice(2)}`, name, arguments: args });
const brain = (when, calls, more = {}) => ({ role: 'brain', when, calls, ...more });
const part = (id, what, more = {}) => call('projectPart', { part: id, do: what, ...more });
const house = name => call('shareProject', { name, why: 'to live in', parts: [{ what: 'chop wood', item: 'oak_log', count: 12 }, { what: 'dig cobblestone', item: 'cobblestone', count: 8 },
    { what: 'stock the kitchen with food' }, { what: 'dig the cellar' }] });
const WAIT = brain('', [call('wait')], { again: true });
// Both write the project down, and then both reach for the first part: whoever is refused takes the second.
const together = (name, late) => [brain('Sam: .*build', [house(name)], { delay_ms: late }), brain('supervision-tool results', [part(1, 'take')]), brain('Correct the reported', [part(2, 'take')])];
const TELL = brain('is done\\. Tell Sam|all of .*Tell Sam', [call('say', { message: ALL_DONE }), call('wait')]);
const RECORDED = {
    [ADA]: [...together('A house for Sam', 0), TELL, WAIT],
    [BEN]: [...together('Somewhere to live', 300),
        brain('is open: #3', [part(3, 'take'), part(3, 'done')]), brain('is open: #6', [part(6, 'take'), part(6, 'done')]),
        TELL, WAIT],
    [CAL]: [brain('is open: #3', [part(3, 'take')]), TELL, WAIT],
};

const stage = await openStage({ port: Number(arg('port') || 55976) });
const cmd = stage.cmd, dir = tempDir('projects-live-');
let agents = [], sam = null, page = null;
try {
    await stage.keepLoaded(-16, -16, 16, 16);
    sam = await joinWitness(stage, SAM);
    await cmd(`tp ${SAM} 0.5 ${G} 0.5`);
    await cmd(`fill -12 ${G} -12 12 ${G + 7} 12 air`);
    await cmd(`fill -12 ${G - 1} -12 12 ${G - 1} 12 stone`);
    await cmd(`setworldspawn 0 ${G} 0`);
    stage.fillsFit();
    await stage.freezeDay();
    await stage.noSpawning();
    await stage.clearEntities();

    const profiles = recordedProfiles(RECORDED, dir, name => ({ likes: name === CAL ? ['cooking'] : [] }));
    agents = await startAgents({ profiles, dir, spawnMs: 180000, settings: {
        ...stage.settings, ...fairPlaySettings(), mindserver_port: MIND_PORT, init_message: '', chat_ingame: true, num_examples: 0, max_messages: 200, load_memory: false,
        allow_insecure_coding: false, addressing: true, world_memory: true, chest_sorting: true, shared_projects: true, wishes: false,
    } });
    await stage.letGo();
    page = io(`http://127.0.0.1:${MIND_PORT}`, { reconnection: false, auth: { controlToken: process.env.MINDCRAFT_CONTROL_TOKEN } });
    const ask = (event, ...args) => page.timeout(20000).emitWithAck(event, ...args);
    const board = async () => (await ask('get-projects')).lists[0];
    const parts = async () => (await board()).projects.flatMap(project => project.parts);
    const partIs = async (id, want) => { const now = (await parts()).find(each => each.id === id); return now && Object.entries(want).every(([key, value]) => now[key] === value); };
    const until = async (done, ms, why) => {
        for (const end = Date.now() + ms; ;) {
            if (await done()) return;
            if (Date.now() > end) throw new Error(`${why}: ${JSON.stringify(await board())}`);
            await delay(500);
        }
    };
    const [ada, ben, cal] = agents;
    const log = () => ada.log.slice(-3000);
    const calls = agent => agent.state?.agentSystem.usage.roles.brain?.calls ?? 0;
    const openGoals = agent => (agent.state?.agentSystem.goals ?? []).filter(goal => goal.status !== 'completed').map(goal => goal.name);
    await waitFor(() => agents.every(agent => agent.state), 30000, log);
    await cmd(`tp ${SAM} 0.5 ${G} 0.5`);
    for (const [name, x] of [[ADA, 3], [BEN, -3], [CAL, 9]]) await cmd(`tp ${name} ${x}.5 ${G} 3.5 180 0`);
    await until(async () => (await board())?.members.length === 3, 20000, 'not all of them are on the list');

    let holder, second;
    await step('one request to two bots is one project, and each has a part of its own', async () => {
        sam.bot.chat(`${ADA} and ${BEN}, please build us a house`);
        await until(async () => await partIs(1, { state: 'taken' }) && await partIs(2, { state: 'taken' }), 30000, 'the parts were not taken');
        const { projects } = await board();
        assert.equal(projects.length, 1);
        assert.equal(projects[0].asker, SAM);
        const who = projects[0].parts.slice(0, 2).map(each => each.who);
        assert.deepEqual([...who].sort(), [ADA, BEN]);
        [holder, second] = who.map(name => agents.find(agent => agent.name === name));
        await waitFor(() => openGoals(holder).includes('#1 chop wood') && openGoals(second).includes('#2 dig cobblestone'), 10000, () => `goals: ${openGoals(ada)} / ${openGoals(ben)}`);
        return { who };
    });

    await step('a free bot takes the part it likes, with nobody asking it', async () => {
        await until(() => partIs(3, { state: 'taken', who: CAL }), 60000, `${CAL} did not take it`);
    });

    await step('Sam takes a part in chat, and no bot is offered it', async () => {
        sam.bot.chat('I\'ll dig the cellar');
        await until(() => partIs(4, { state: 'taken', who: SAM, person: true }), 10000, 'it is not Sam\'s');
        const changes = (await board()).changes.filter(({ text }) => text.includes(SAM) && text.includes('#4'));
        assert.equal(changes.length, 1, 'three bots heard it, and it counts once');
    });

    await step('logs are counted over bags and a chest, each once, and the part ticks itself off', async () => {
        await cmd(`give ${holder.name} chest 1`);
        await cmd(`give ${holder.name} oak_log 7`);
        await cmd(`give ${second.name} oak_log 3`);
        await cmd(`give ${CAL} oak_log 1`);
        await until(() => partIs(1, { had: 11 }), 20000, 'the bags were not counted');
        // As its own idea, so the chest is its own.
        for (const [name, params] of [['placeHere', { type: 'chest' }], ['putInChest', { item_name: 'oak_log', num: 5 }]]) await holder.ask('run-command', { name, params, from: holder.name });
        await waitFor(() => (holder.state.inventory.counts.oak_log ?? 0) === 2, 20000, log);
        await second.ask('run-command', { name: 'craftRecipe', params: { recipe_name: 'oak_planks', num: 1 }, from: second.name });
        await waitFor(() => second.state.inventory.counts.oak_log === 2, 20000, () => second.log.slice(-3000));
        await delay(11000);
        assert.ok(await partIs(1, { had: 11, state: 'taken' }), JSON.stringify(await parts()));
        const asked = agents.map(calls);
        await cmd(`give ${second.name} oak_log 1`);
        await until(() => partIs(1, { state: 'done', who: holder.name, had: 12 }), 20000, 'it was not ticked off');
        await waitFor(() => !openGoals(holder).includes('#1 chop wood'), 10000, () => `goals: ${openGoals(holder)}`);
        return { requestsMeanwhile: agents.map((agent, i) => calls(agent) - asked[i]) };
    });

    await step('a bed that is set up and taken along again counts once, whoever takes it', async () => {
        const BED = stage.edition === 'java' ? 'red_bed' : 'bed', { world, projects: [{ id }] } = await board();
        await ask('change-projects', world, { op: 'extend', project: id, parts: [{ what: 'a bed for each of you', item: BED, count: 3, who: holder.name }] });
        const beds = agent => agent.state.inventory.counts[BED] ?? 0, did = [], run = async (name, params) => { const answer = await holder.ask('run-command', { name, params, from: holder.name }); did.push([name, answer]); return answer; };
        const counts = async (agent, carried, why) => {
            await waitFor(() => beds(agent) === carried, 30000, () => `${why}: ${JSON.stringify({ did, have: agents.map(one => [one.name, beds(one), one.state.gameplay.position]), lie: Object.values(sam.bot.entities).filter(one => one.name === 'item').map(one => String(one.position)) })}`);
            await delay(11000);
            assert.ok(await partIs(5, { had: 1, state: 'taken' }), `${why}: ${JSON.stringify((await parts()).find(each => each.id === 5))}`);
        };
        await cmd(`give ${holder.name} ${BED} 1`);
        await counts(holder, 1, 'in the bag');
        for (let night = 0; night < 2; night++) {
            const { result } = await run('placeHere', { type: BED }), [x, y, z] = /at \((-?\d+), (-?\d+), (-?\d+)\)/.exec(String(result)).slice(1).map(Number);
            await counts(holder, 0, 'set up');
            await run('breakBlockAt', { x, y, z });
            // Onto what fell, which slides a block or so.
            for (let walk = 0; walk < 3 && !beds(holder); walk++) {
                const fell = Object.values(sam.bot.entities).find(({ name, position }) => name === 'item' && Math.hypot(position.x - x, position.z - z) < 4)?.position.floored();
                if (fell) await run('goToCoordinates', { ...fell, closeness: 0 });
                await delay(1000);
            }
            await counts(holder, 1, 'in the bag again');
        }
        await run('placeHere', { type: BED });
        await counts(holder, 0, 'set up again');
        await cmd(`fill -12 ${G} -12 12 ${G} 12 air replace ${BED}`);
        await cmd(`give ${second.name} ${BED} 1`);
        await counts(second, 1, 'with the other');
        await ask('change-projects', world, { op: 'drop', part: 5 });
    });

    await step('what a dead bot and one that left had to do is taken over', async () => {
        await ask('change-projects', (await board()).world, { op: 'extend', project: (await board()).projects[0].id, parts: [{ what: 'light the yard', who: ADA }] });
        await waitFor(() => openGoals(ada).includes('#6 light the yard'), 10000, () => `goals: ${openGoals(ada)}`);
        await cmd(`give ${BEN} cobblestone 8`); // and Ben has nothing left to do
        if (second !== ben) await cmd(`give ${second.name} cobblestone 8`);
        await until(() => partIs(2, { state: 'done' }), 20000, 'the cobblestone was not counted');
        const diedAt = Date.now();
        cal.leave();
        await cmd(`kill ${ADA}`);
        await delay(120000);
        assert.ok(await partIs(6, { who: ADA }) && await partIs(3, { who: CAL }), 'they were given time to come back to it');
        await until(async () => await partIs(3, { state: 'done', who: BEN }) && await partIs(6, { state: 'done', who: BEN }), 240000, 'nobody took over');
        return { afterS: Math.round((Date.now() - diedAt) / 1000) };
    });

    await step('Sam closes their part, and is told once that all of it is done', async () => {
        assert.ok(await partIs(4, { who: SAM, state: 'taken' }), 'it was still Sam\'s');
        sam.bot.chat('I\'m done');
        await until(() => partIs(4, { state: 'done' }), 10000, 'Sam\'s part is not done');
        await waitFor(() => agents.some(agent => agent.heard.includes(ALL_DONE)), 20000, log);
        await delay(5000);
        assert.equal(agents.flatMap(agent => agent.heard).filter(line => line === ALL_DONE).length, 1);
        assert.deepEqual(await (async () => (await board()).projects.map(project => Boolean(project.closedAt)))(), [true]);
    });
} catch (error) {
    process.exitCode = 1;
    console.error(error);
} finally {
    console.log(JSON.stringify({ ...summary(), messages: Object.fromEntries(agents.map(agent => [agent.name, agent.heard])) }));
    page?.disconnect();
    await agents[0]?.stop();
    sam?.quit();
    await stage.stop();
    rmSync(dir, { recursive: true, force: true });
    process.exit(process.exitCode ?? 0);
}
