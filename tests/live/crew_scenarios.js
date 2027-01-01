// SPDX-License-Identifier: CC0-1.0
// Live checks of what bots that play together do for each other without a model: two whole agents on one MindServer, each a
// process of its own, and a real server, with recorded replies (no model calls, free to run).
//   node tests/live/crew_scenarios.js [--edition=java|bedrock] [--port=55978] [--mind-port=8093] [--only=<regex>]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it needs
// Docker (stage.js).
//
//   1. Both have a bed in the bag: both lie down as the night falls, and the night is over.
//   2. One has no bed: the other lies there for nothing, and both are shut in and whole in the morning.
//   3. The next evening both have one: the one that never lay for nothing goes first, the other joins, and the night is over.
//   4. One hands the other bread while that walks off on a job of its own, four ways: it stops for it, has it, and gets where
//      it was going.
//   5. The same while it digs.
//   6. The same with the bread coming down out of its reach, to one side or the other: it steps up to it.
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
const IVY = 'Ivy', OTTO = 'Otto';
const { attempt, summary } = createReport();
const only = arg('only') && new RegExp(arg('only'));
const step = async (name, play) => { if (!only || only.test(name)) await attempt(name, play); };

// Nothing here is for a model to decide. What a bot tells its Brain is answered by waiting.
const WAITS = [{ role: 'brain', when: '', calls: [{ id: 'wait', name: 'wait', arguments: {} }], again: true }];

const stage = await openStage({ port: Number(arg('port') || 55978) });
const cmd = stage.cmd, dir = tempDir('crew-live-');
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
    agents = await startAgents({ profiles: recordedProfiles({ [IVY]: WAITS, [OTTO]: WAITS }, dir), dir, spawnMs: 180000, settings: {
        ...stage.settings, ...fairPlaySettings(), mindserver_port: Number(arg('mind-port') || 8093), init_message: '', num_examples: 0, max_messages: 200, load_memory: false,
        allow_insecure_coding: false,
    } });
    const [ivy, otto] = agents;
    await waitFor(() => agents.every(agent => agent.state), 30000, () => ivy.log.slice(-3000));
    builder.quit();

    // ---- Nights ----

    const { timeOf, beds, doing, learned, story, evening, skipped } = nightsOf(stage, agents);
    const nothingSaid = () => assert.deepEqual(agents.flatMap(agent => agent.heard.filter(line => /bed|sleep|night/i.test(line))), []);

    await step('both with a bed in the bag: the night is over as it falls', async () => {
        await evening(300, [[`${BED} 1`], [`${BED} 1`]]);
        const at = await skipped(60000);
        assert.ok(at < 13300, `the night was skipped at ${at}`);
        await waitFor(() => agents.every(agent => beds(agent) === 1), 15000, () => `they left a bed behind: ${agents.map(beds)}`);
        await delay(2000);
        assert.deepEqual(agents.map(learned), Array(2).fill({ withoutAll: false, nightsOff: 0 }));
        nothingSaid();
        return { at, story: story() };
    });

    await step('one without a bed: the other goes to bed for nothing, and both are shut in until the morning', async () => {
        await evening(600, [[`${BED} 1`, 'dirt 16'], ['dirt 16']]);
        await waitFor(() => learned(ivy).nightsOff > 0, 90000, () => `${IVY} did not find out that it lay there for nothing. ${doing()}\n${story().join('\n')}`);
        const shutIn = agent => /^(dirt|grass)/.test(agent.state.surroundings.firstBlockAboveHead);
        await waitFor(() => agents.every(shutIn), 120000, () => `not both are shut in: ${agents.map(agent => agent.state.surroundings.firstBlockAboveHead)}. ${doing()}\n${story().join('\n')}`);
        const night = agents.map(timeOf);
        await delay(5000);
        await cmd('time set 23300');
        await waitFor(() => agents.every(agent => timeOf(agent) < 12000 && agent.state.action.isIdle), 90000, () => `not both are out. ${doing()}\n${story().join('\n')}`);
        assert.deepEqual(agents.map(agent => agent.state.gameplay.health), [20, 20]);
        assert.deepEqual(agents.map(learned), [{ withoutAll: false, nightsOff: 3 }, { withoutAll: false, nightsOff: 0 }]);
        assert.equal(beds(ivy), 1);
        nothingSaid();
        return { night, story: story() };
    });

    await step('both with a bed again: the other goes first, and the one that lay for nothing joins', async () => {
        await evening(900, [[`${BED} 1`], [`${BED} 1`]]);
        const before = learned(ivy);
        const at = await skipped(90000);
        assert.ok(at < 13600, `the night was skipped at ${at}`);
        await delay(2000);
        const after = agents.map(learned);
        assert.ok(after.every(({ withoutAll, nightsOff }) => !withoutAll && nightsOff === 0), JSON.stringify({ before, at, after, story: story() }));
        return { before, at, story: story() };
    });

    // ---- Handing over ----

    await cmd('time set noon');
    await stage.daysPass(false);
    const carries = (agent, item) => agent.state.inventory.counts[item] ?? 0;
    const does = async (agent, name, params) => { const { result, error } = await agent.ask('run-command', { name, params, from: agent.name }); return String(result ?? error); };
    /** Both on fresh ground, with Ivy six blocks west of Otto and holding five loaves of bread. */
    async function sideBySide(x) {
        await cmd(`clear ${IVY}`);
        await cmd(`clear ${OTTO}`);
        await cmd(`tp ${OTTO} ${x + 0.5} ${G} 0.5 -90 0`);
        await cmd(`tp ${IVY} ${x - 5.5} ${G} 0.5 -90 0`);
        await cmd(`give ${IVY} bread 5`);
        await waitFor(() => carries(ivy, 'bread') === 5 && carries(otto, 'bread') === 0, 15000, doing);
        await delay(2000);
    }
    /** Otto is at a job, and Ivy brings him three loaves in the middle of it. Gives what came of both. */
    async function broughtWhile(job, soon) {
        const at = job();
        await delay(soon);
        const began = Date.now(), given = await does(ivy, 'givePlayer', { player_name: OTTO, item_name: 'bread', num: 3 });
        const tookS = (Date.now() - began) / 1000;
        await waitFor(() => carries(otto, 'bread') === 3, 5000, () => `they have ${carries(otto, 'bread')} bread and the giver ${carries(ivy, 'bread')}: ${given}`);
        assert.match(given, /Otto received 3 bread\./);
        return { tookS, job: await at };
    }

    await step('handed bread while it walks off on a job of its own: it stops for it, and gets where it was going', async () => {
        const took = [];
        for (const [i, [dx, dz]] of [[60, 0], [30, 45], [-45, 30], [20, -50]].entries()) {
            const x = 1400 + 200 * i;
            await sideBySide(x);
            const { tookS, job } = await broughtWhile(() => does(otto, 'goToCoordinates', { x: x + dx, y: G, z: dz, closeness: 2 }), 1000);
            assert.match(job, /You have reached/);
            took.push(tookS);
        }
        return { took };
    });

    await step('handed bread while it digs: it has it, and digs on', async () => {
        const x = 2400;
        await sideBySide(x);
        const { tookS, job } = await broughtWhile(() => does(otto, 'collectBlocks', { type: 'dirt', num: 12 }), 3000);
        await waitFor(() => carries(otto, 'dirt') >= 12, 5000, () => `he has ${carries(otto, 'dirt')} dirt: ${job}`);
        return { tookS, job };
    });

    await step('handed bread that comes down out of its reach, to one side or the other: it steps up to it, and gets where it was going', async () => {
        const took = [];
        // Out of his reach and not before his eyes, and within the four blocks of her where she looks for what she threw.
        const beside = (him, her, side) => {
            const far = Math.hypot(her.x - him.x, her.z - him.z), ux = (her.x - him.x) / far, uz = (her.z - him.z) / far;
            return `${(him.x + 0.8 * ux - side * uz).toFixed(2)} ${G} ${(him.z + 0.8 * uz + side * ux).toFixed(2)}`;
        };
        for (const [i, side] of [-2.5, 2.5].entries()) {
            const x = 2600 + 200 * i, z = 60;
            await sideBySide(x);
            let thrown = false;
            const puts = (async () => {
                while (!thrown) {
                    await cmd(`tp @e[type=item] ${beside(otto.state.gameplay.position, ivy.state.gameplay.position, side)}`);
                    await delay(200);
                }
            })();
            const brought = broughtWhile(() => does(otto, 'goToCoordinates', { x, y: G, z, closeness: 2 }), 1000);
            brought.catch(() => {}); // told below
            try { await waitFor(() => carries(ivy, 'bread') === 2, 30000, doing); } finally { thrown = true; await puts; }
            const { tookS, job } = await brought;
            assert.match(job, /You have reached/);
            took.push(tookS);
        }
        return { took };
    });
} catch (error) {
    process.exitCode = 1;
    console.error(error);
} finally {
    const report = summary();
    console.log(JSON.stringify(report));
    if (report.status === 'failed') process.exitCode = 1;
    await agents[0]?.stop();
    await stage.stop();
    rmSync(dir, { recursive: true, force: true });
    process.exit(process.exitCode ?? 0);
}
