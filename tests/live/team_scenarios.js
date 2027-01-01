// SPDX-License-Identifier: CC0-1.0
// Live checks of a helper and the bot it helps: two whole agents on one MindServer, each a process of its own, and a real
// server, with recorded replies (no model calls, free to run).
//   node tests/live/team_scenarios.js [--edition=java|bedrock] [--port=55988] [--mind-port=8099] [--only=<regex>]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it needs
// Docker (stage.js).
//
//   1. The lead tells its helper to follow it. The helper does, with one request, and the lead reads that it does.
//   2. Both with a bed, the helper leaves the follow for it once its lead has gone to bed: the night is over, and it follows on.
//   3. The helper has no bed: it digs in once its lead lies in one, and is out and after its lead in the morning.
//   4. The lead is suddenly far away: the helper loses it, the lead reads so, and the helper comes once the lead is nearer.
//   5. An order is carried out, and the lead is told that it is done.
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { joinWitness, recordedProfiles, startAgents } from '../helpers/whole_agent.js';
import { tempDir } from '../helpers/temp_dir.js';
import { createReport } from './bedrock_fixture.js';
import { nightsOf } from './crew_nights.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const G = GROUND_Y;
const EDDA = 'Edda', FINN = 'Finn';
const { attempt, summary } = createReport();
const only = arg('only') && new RegExp(arg('only'));
// Each step goes on from the follow the first one begins.
const step = async (name, play) => { if (!only || only.test(name) || name.startsWith('told by')) await attempt(name, play); };

const call = (name, args = {}) => ({ id: `${name}-${Math.random().toString(16).slice(2)}`, name, arguments: args });
const told = (...all) => all.map(text => `(?=.*${text})`).join('');
const brain = (when, ...calls) => ({ role: 'brain', when, calls });
const WAITS = { ...brain('', call('wait')), again: true };
const tell = message => call('tell', { to: FINN, message, order: true });
// What the lead's Brain reads shows in what it answers.
const reads = (asked, words, says) => ({ ...brain(told(asked, words), call('say', { message: says })), again: true });
const RECORDED = {
    [EDDA]: [
        brain('have Finn follow you', tell('follow me')),
        brain('have Finn get dirt', tell('get 3 dirt')),
        reads('how is Finn', 'Finn, your helper: following you', 'He is with me.'),
        reads('how is Finn', 'Finn, your helper: lost sight of you', 'He lost me.'),
        reads('what did Finn say', 'Done: get 3 dirt', 'He has the dirt.'),
        WAITS,
    ],
    [FINN]: [
        brain('follow me', call('quickAction', { steps: [{ action: 'followPlayer', args: { player_name: EDDA, follow_dist: 3 } }] })),
        brain('get 3 dirt', call('directTask', { objective: 'Collect 3 dirt' })),
        brain('Task done', call('completeGoal', { name: 'get 3 dirt' })),
        { role: 'task', calls: [call('collectBlocks', { type: 'dirt', num: 3 })] },
        { role: 'task', calls: [call('taskDone', { summary: '3 dirt in the bag' })] },
        WAITS,
    ],
};
const KIND = { [EDDA]: { agent_mode: 'companion' }, [FINN]: { agent_mode: 'helper', lead: EDDA } };

const stage = await openStage({ port: Number(arg('port') || 55988) });
const cmd = stage.cmd, dir = tempDir('team-live-');
const BED = stage.edition === 'java' ? 'red_bed' : 'bed';
let agents = [];
try {
    // Somebody has to be there for the land to be built. Gone again before the first night, which they would stay up in.
    const builder = await joinWitness(stage, 'Sam');
    await stage.keepLoaded(-16, -16, 16, 16);
    await cmd(`setworldspawn 0 ${G} 0`);
    stage.fillsFit();
    await stage.freezeDay();
    await stage.noSpawning();
    await cmd('weather clear 1000000');
    await cmd('difficulty easy');
    await stage.clearEntities();
    agents = await startAgents({ profiles: recordedProfiles(RECORDED, dir, name => KIND[name]), dir, spawnMs: 180000, settings: {
        ...stage.settings, ...fairPlaySettings(), mindserver_port: Number(arg('mind-port') || 8099), init_message: '', num_examples: 0, max_messages: 200, load_memory: false,
        // By the locator bar the helper would find its lead however far off it is, and never lose it.
        allow_insecure_coding: false, quick_actions: true, wishes: false, find_players: false,
    } });
    const [edda, finn] = agents;
    await waitFor(() => agents.every(agent => agent.state), 30000, () => edda.log.slice(-3000));
    builder.quit();

    const { beds, doing, evening, skipped, story, timeOf } = nightsOf(stage, agents);
    const at = agent => agent.state.gameplay.position;
    const apart = () => Math.hypot(at(edda).x - at(finn).x, at(edda).z - at(finn).z);
    const requests = agent => agent.state.agentSystem.usage.roles.brain?.calls ?? 0;
    const follows = agent => agent.state.action.current.includes('followPlayer');
    const log = () => `${doing()}\n${edda.log.slice(-4000)}`;
    /** What the lead answers when Sam asks it something, as its Brain read how things stand. */
    async function answers(question, answer) {
        edda.heard.length = 0;
        edda.tell('Sam', question);
        await waitFor(() => edda.heard.includes(answer), 15000, () => `${JSON.stringify(edda.heard)}\n${log()}`);
    }
    const walks = (agent, x, z) => agent.ask('run-command', { name: 'goToCoordinates', params: { x, y: G, z, closeness: 1 }, from: 'Sam' });

    await step('told by its lead to follow it, the helper does, with one request, and the lead reads so', async () => {
        await cmd(`tp ${EDDA} 0.5 ${G} 0.5 -90 0`);
        await cmd(`tp ${FINN} -5.5 ${G} 0.5 -90 0`);
        await delay(3000);
        edda.tell('Sam', 'have Finn follow you');
        await waitFor(() => follows(finn), 20000, log);
        await walks(edda, 40, 10);
        await waitFor(() => apart() < 6, 20000, log);
        await answers('how is Finn', 'He is with me.');
        assert.equal(requests(finn), 1);
    });

    await step('both with a bed: the helper goes to bed when its lead has, and follows on in the morning', async () => {
        await evening(300, [[`${BED} 1`], [`${BED} 1`]]);
        const last = await skipped(60000, agent => agent === edda || follows(agent));
        assert.ok(last < 13300, `the night was skipped at ${last}`);
        await waitFor(() => agents.every(agent => beds(agent) === 1), 15000, () => `they left a bed behind: ${agents.map(beds)}`);
        await walks(edda, 330, 10);
        await waitFor(() => apart() < 6, 20000, log);
        return { last, story: story() };
    });

    await step('a helper without a bed digs in once its lead lies in one, and is after its lead in the morning', async () => {
        await evening(600, [[`${BED} 1`, 'dirt 16'], ['dirt 16']]);
        const shutIn = () => /^(dirt|grass)/.test(finn.state.surroundings.firstBlockAboveHead);
        await waitFor(shutIn, 120000, () => `it is not shut in: ${finn.state.surroundings.firstBlockAboveHead}. ${story().join('\n')}\n${log()}`);
        const night = timeOf(finn);
        await delay(5000);
        assert.ok(shutIn(), 'it came out again in the night');
        await cmd('time set 23300');
        await waitFor(() => agents.every(agent => timeOf(agent) < 12000) && follows(finn) && apart() < 6, 90000, () => `it does not follow: ${apart()} blocks apart. ${story().join('\n')}\n${log()}`);
        assert.equal(finn.state.gameplay.health, 20);
        return { night, story: story() };
    });

    await step('its lead out of sight, the helper waits for it, and comes when it is not far off', async () => {
        await cmd('time set noon');
        await stage.daysPass(false);
        await waitFor(() => apart() < 6 && follows(finn), 30000, log);
        const x = Math.floor(at(finn).x), before = requests(finn);
        await cmd(`tp ${EDDA} ${x} ${G} 400.5 0 0`);
        await waitFor(() => !follows(finn), 60000, log);
        await delay(6000);
        await answers('how is Finn', 'He lost me.');
        const waited = { ...at(finn) };
        await delay(40000);
        assert.ok(Math.hypot(at(finn).x - waited.x, at(finn).z - waited.z) < 8, 'it went after a lead 400 blocks away');
        await cmd(`tp ${EDDA} ${x} ${G} ${Math.floor(at(finn).z) + 100}.5 0 0`);
        const back = Date.now();
        await waitFor(() => apart() < 6 && follows(finn), 120000, log);
        assert.equal(requests(finn), before + 1, 'its Brain is told once that it lost its lead, and of nothing else');
        return { tookS: (Date.now() - back) / 1000 };
    });

    await step('an order is carried out, and the lead is told that it is done', async () => {
        await cmd(`clear ${FINN}`);
        await delay(1500);
        edda.tell('Sam', 'have Finn get dirt');
        await waitFor(() => (finn.state.inventory.counts.dirt ?? 0) >= 3 && !finn.state.agentSystem.directive, 60000, log);
        await delay(3000);
        await answers('what did Finn say', 'He has the dirt.');
    });
} catch (error) {
    process.exitCode = 1;
    console.error(error);
} finally {
    const report = summary();
    console.log(JSON.stringify({ ...report, messages: Object.fromEntries(agents.map(agent => [agent.name, agent.heard])) }));
    if (report.status === 'failed') process.exitCode = 1;
    await agents[0]?.stop();
    await stage.stop();
    rmSync(dir, { recursive: true, force: true });
    process.exit(process.exitCode ?? 0);
}
