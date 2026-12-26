// SPDX-License-Identifier: CC0-1.0
// Live checks of the run log and the scorecard: the MindServer, one agent in its own process and a real server, with
// recorded replies (no model calls, free to run). What is checked is the trace the agent's process wrote.
//   node tests/live/run_log_scenarios.js [--edition=java|bedrock] [--port=55974] [--mind-port=8089]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
//   1. A job: what its time went on is written down, and adds up to the time there was.
//   2. A death: its black box holds the seconds before it, the mob that did it and what the bot lost.
//   3. Three deaths in a row raise an alarm, in the console and in the trace.
//   4. The scorecard tells all of that.
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { asBlackBox, asPage } from '../../src/agent/run_log/page.js';
import { readPlay } from '../../src/agent/run_log/play.js';
import { scorecard } from '../../src/agent/run_log/scorecard.js';
import { listRuns } from '../../src/agent/training/read.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { startAgent } from '../helpers/whole_agent.js';
import { tempDir } from '../helpers/temp_dir.js';
import { createReport } from './bedrock_fixture.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const G = GROUND_Y, NAME = 'CERunLog', DEBRIS = { x: 9, y: G, z: 0 };
const { step, summary } = createReport();
const call = (name, args = {}) => ({ id: `${name}-${Math.random().toString(16).slice(2)}`, name, arguments: args });
const REPLIES = [
    { role: 'brain', delay_ms: 4000, calls: [call('directTask', { objective: 'Mine the ancient debris' })] },
    { role: 'task', calls: [call('collectBlocks', { type: 'ancient_debris', num: 1 })] },
    { role: 'task', calls: [call('taskDone', { summary: 'Mined it.' })] },
    ...Array.from({ length: 12 }, () => ({ role: 'brain', calls: [call('wait')] })),
];

const stage = await openStage({ port: Number(arg('port') || 55974) });
const { cmd } = stage, dir = tempDir('run-log-live-'), traces = path.join('training', NAME);
let agent = null;
try {
    await stage.keepLoaded(-16, -16, 16, 16);
    await cmd(`fill -12 ${G} -12 12 ${G + 7} 12 air`);
    await cmd(`fill -12 ${G - 1} -12 12 ${G - 1} 12 stone`);
    await cmd(`setblock ${DEBRIS.x} ${DEBRIS.y} ${DEBRIS.z} ancient_debris`);
    await cmd(`setworldspawn 0 ${G} 0`);
    await cmd('gamerule keepInventory false');
    stage.fillsFit();
    await stage.noSpawning();
    await stage.clearEntities();

    const transcript = path.join(dir, 'replies.json');
    writeFileSync(transcript, JSON.stringify(REPLIES));
    rmSync(`bots/${NAME}`, { recursive: true, force: true }); // this script's own bot: nothing kept from its last run
    const before = new Set(listRuns(traces)), startedAt = Date.now();
    agent = await startAgent({ dir, spawnMs: 180000, profile: { name: NAME, model: { api: 'replay', model: transcript }, embedding: false, cooldown: 0, tool_narration: 'none',
        use_function_calling: true, use_brain_agent: true, use_rp_agent: false, agent_mode: 'helper',
        modes: { torch_placing: false, item_collecting: false, hunting: false, elbow_room: false, idle_staring: false, self_defense: false, cowardice: false, self_preservation: false } }, settings: {
        ...stage.settings, ...fairPlaySettings(), mindserver_port: Number(arg('mind-port') || 8089), init_message: '', num_examples: 0, max_messages: 200, load_memory: false,
        brain_check_in_seconds: 0, threat_reflexes: false, death_recovery: false, nights: false, run_log: true, training: { capture: true, includeImages: false, maxRunMb: 500, rules: [] },
    } });
    await stage.letGo();
    const log = () => agent.log.slice(-3000);
    const read = async () => await readPlay(listRuns(traces).filter(each => !before.has(each)));
    const events = async type => (await read()).runs.flatMap(run => run.events).filter(event => event.type === type);
    const until = async (what, check, ms) => {
        for (const end = Date.now() + ms; ;) {
            const found = await check();
            if (found) return found;
            if (Date.now() > end) throw new Error(`${what}\n${log()}`);
            await delay(500);
        }
    };
    await waitFor(() => agent.state, 30000, log);

    await step('what a job\'s time went on is written down, and adds up', async () => {
        await cmd(`clear ${NAME}`);
        await cmd(`give ${NAME} diamond_pickaxe`);
        await cmd(`tp ${NAME} -8.5 ${G} 0.5 -90 0`);
        await delay(1500);
        agent.tell('ADMIN', 'mine the ancient debris');
        await until('the job was not done', async () => (await events('directive_end')).some(({ outcome }) => outcome === 'done'), 60000);
        await delay(11000); // the sample that holds the end of it
        const card = scorecard(await read()), ms = Object.values(card.time).reduce((sum, each) => sum + each, 0);
        const lasted = Date.now() - startedAt;
        assert.ok(ms > 20000 && ms <= lasted, `${ms} ms were counted of ${lasted}`);
        for (const [activity, least] of [['walking', 2000], ['working', 1000], ['thinking', 2000], ['idle', 5000]]) assert.ok(card.time[activity] >= least, `${activity}: ${JSON.stringify(card.time)}`);
        assert.equal(card.time.stuck, 0, JSON.stringify(card.time));
        const latest = (await events('sample')).at(-1);
        assert.equal(latest.bag.ancient_debris, 1);
        assert.match(latest.dim, /overworld/);
        return { time: card.time };
    });

    await step('a death leaves its last seconds, who did it and what it lost', async () => {
        await cmd(`give ${NAME} oak_log 5`);
        await cmd('difficulty normal');
        await cmd('time set midnight'); // a zombie burns by day
        await cmd(`tp ${NAME} 0.5 ${G} 0.5 -90 0`);
        await delay(1500);
        await stage.summon('zombie', 3, G, 0);
        await delay(4000);
        await stage.hurt(NAME, 14);
        const [box] = await until('no black box was written', async () => { const boxes = await events('black_box'); return boxes.length ? boxes : null; }, 60000);
        await cmd('kill @e[type=zombie]');
        const [death] = await events('death');
        assert.ok(box.seconds.length >= 10, `${box.seconds.length} seconds`);
        assert.ok(box.seconds.at(-1).t >= -2.5, `the last second kept is ${box.seconds.at(-1).t}`);
        assert.ok(box.seconds.at(-1).near.some(([name]) => name === 'zombie'), JSON.stringify(box.seconds.at(-1)));
        assert.ok(box.seconds.at(-1).health < box.seconds[0].health);
        assert.equal(box.lost.oak_log, 5, JSON.stringify(box.lost));
        assert.equal(box.lost.ancient_debris, 1);
        return { message: death.message, seconds: box.seconds.length, last: box.seconds.at(-1) };
    });

    await step('three deaths in a row raise an alarm', async () => {
        for (const n of [2, 3]) {
            await delay(3000);
            await cmd(`kill ${NAME}`);
            await until(`death ${n} was not seen`, async () => (await events('death')).length >= n, 20000);
        }
        await waitFor(() => agent.log.includes(`[alarm] ${NAME}: death loop.`), 5000, log);
        const alarms = await until('no alarm in the trace', async () => { const found = await events('alarm'); return found.length ? found : null; }, 5000);
        assert.deepEqual(alarms.map(({ kind, state }) => [kind, state]), [['death_loop', 'raised']]);
        return { text: alarms[0].text };
    });

    await step('the scorecard tells it', async () => {
        await delay(3000);
        const card = scorecard(await read());
        assert.equal(card.deaths.count, 3);
        // The last blow was the console's or the zombie's. Java names the zombie either way. Bedrock says only that the bot
        // died when it was the console's.
        const [first] = await events('death');
        assert.equal(card.deaths.list[0].cause, stage.edition === 'java' || /zombie/.test(first.message) ? 'zombie' : 'other', first.message);
        assert.equal(card.deaths.list.filter(({ seconds }) => seconds).length, 3, 'a black box for each');
        assert.deepEqual([card.jobs.done, card.alarms.length], [1, 1]);
        console.log(asPage([card]));
        console.log(asBlackBox(card, 1));
    });
} catch (error) {
    process.exitCode = 1;
    console.error(error);
} finally {
    console.log(JSON.stringify(summary()));
    await agent?.stop();
    await stage.stop();
    rmSync(dir, { recursive: true, force: true });
    process.exit(process.exitCode ?? 0);
}
