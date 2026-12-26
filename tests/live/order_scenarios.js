// SPDX-License-Identifier: CC0-1.0
// Live checks of a helper and a companion side by side: the MindServer, an agent each in a process of its own, and a real
// server, with recorded replies (no model calls, free to run). A bot of the script's own plays Sam, a person.
//   node tests/live/order_scenarios.js [--edition=java|bedrock] [--port=55973] [--mind-port=8087]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
//   1. A line that names nobody, said behind the back of the bot that stands nearest, is answered by exactly one of them,
//      and the other answers once it is called.
//   2. Of two bots, the one Sam calls by name in open chat answers, and comes to Sam with one request to its model.
//   3. At work, the helper halts as it hears an order, seconds before its Brain has answered it; it does what was asked,
//      and is asked about the job that was cut short.
//   4. A reflex the helper's model switches off for a job is off while it is at it, and on again when it is done.
//   5. The companion, left alone, is asked what it would like to do, and says so; the helper is not.
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { joinWitness, startAgents } from '../helpers/whole_agent.js';
import { tempDir } from '../helpers/temp_dir.js';
import { createReport } from './bedrock_fixture.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const G = GROUND_Y;
const HELPER = 'Hal', COMPANION = 'Cora', SAM = 'Sam';
const DEBRIS = { x: 6, y: G, z: 0 };
const THINKING_MS = 6000; // how long the helper's Brain takes over the order that comes while it works
const { step, summary } = createReport();

const call = (name, args = {}) => ({ id: `${name}-${Math.random().toString(16).slice(2)}`, name, arguments: args });
const ANSWER = 'It is a fine day.';
const come = call('quickAction', { steps: [{ action: 'goToPlayer', args: { player_name: SAM } }] });
const RECORDED = {
    [HELPER]: [
        { role: 'brain', calls: [call('say', { message: ANSWER }), call('wait')] },
        { role: 'brain', calls: [call('say', { message: 'Coming.' }), come] },
        { role: 'brain', calls: [call('directTask', { objective: 'Mine the ancient debris' })] },
        { role: 'task', calls: [call('collectBlocks', { type: 'ancient_debris', num: 1 })] },
        { role: 'brain', delay_ms: THINKING_MS, calls: [come] },
        { role: 'task', delay_ms: 60000, text: 'Never needed.' },
        { role: 'brain', calls: [call('say', { message: 'I left the debris for now.' })] },
        { role: 'brain', calls: [call('directTask', { objective: 'Stand guard here' })] },
        { role: 'task', calls: [call('setMode', { mode_name: 'mob_safety', on: false })] },
        { role: 'task', delay_ms: 4000, calls: [call('taskDone', { summary: 'Nothing came.' })] },
        { role: 'brain', calls: [call('say', { message: 'All quiet.' })] },
    ],
    [COMPANION]: [{ role: 'brain', calls: [call('say', { message: ANSWER }), call('wait')] }, { role: 'brain', calls: [call('say', { message: 'I might build a little dock.' })] }, { role: 'brain', calls: [call('wait')] }],
};
const KIND = { [HELPER]: { agent_mode: 'helper' }, [COMPANION]: { agent_mode: 'companion', initiative: 'high' } };

const stage = await openStage({ port: Number(arg('port') || 55973) });
const cmd = stage.cmd, dir = tempDir('order-live-');
let agents = [], sam = null;
try {
    await stage.keepLoaded(-16, -16, 16, 16);
    sam = await joinWitness(stage, SAM);
    await cmd(`tp ${SAM} 0.5 ${G} 0.5`);
    await cmd(`fill -12 ${G} -12 12 ${G + 7} 12 air`);
    await cmd(`fill -12 ${G - 1} -12 12 ${G - 1} 12 stone`);
    await cmd(`setblock ${DEBRIS.x} ${DEBRIS.y} ${DEBRIS.z} ancient_debris`);
    await cmd(`setworldspawn 0 ${G} 0`);
    stage.fillsFit();
    await stage.noSpawning();
    await stage.clearEntities();

    const profiles = Object.entries(RECORDED).map(([name, replies]) => {
        const transcript = path.join(dir, `replies-${name}.json`);
        writeFileSync(transcript, JSON.stringify(replies));
        rmSync(`bots/${name}`, { recursive: true, force: true }); // this script's own bots: nothing kept from its last run
        return { name, model: { api: 'replay', model: transcript }, embedding: false, cooldown: 0, tool_narration: 'none', use_function_calling: true, use_brain_agent: true,
            use_rp_agent: false, modes: { torch_placing: false, item_collecting: false, hunting: false, elbow_room: false, idle_staring: false }, ...KIND[name] };
    });
    agents = await startAgents({ profiles, dir, spawnMs: 180000, settings: {
        ...stage.settings, ...fairPlaySettings(), mindserver_port: Number(arg('mind-port') || 8087), init_message: '', chat_ingame: true,
        num_examples: 0, max_messages: 200, load_memory: false, allow_insecure_coding: false, addressing: true, quick_actions: true, wishes: true, people: true, diary: true,
    } });
    await stage.letGo();
    const [helper, companion] = agents;
    const calls = (agent, role = 'brain') => agent.state?.agentSystem.usage.roles[role]?.calls ?? 0;
    const log = () => helper.log.slice(-3000);
    const feet = name => sam.bot.players[name]?.entity?.position;
    const toSam = name => { const at = feet(name); return at ? at.distanceTo(sam.bot.entity.position) : Infinity; };
    await waitFor(() => agents.every(agent => agent.state), 30000, log);
    await cmd(`tp ${SAM} 0.5 ${G} 0.5`);
    await cmd(`tp ${HELPER} -9.5 ${G} 0.5 -90 0`);
    await cmd(`tp ${COMPANION} 0.5 ${G} 3.5 180 0`);
    await waitFor(() => toSam(HELPER) > 8 && toSam(COMPANION) < 5, 15000, () => `the bots are ${toSam(HELPER)} and ${toSam(COMPANION)} blocks from Sam`);
    await delay(2000);

    await step('a line that names nobody is answered by one of them, though the nearest has its back to Sam', async () => {
        await cmd(`tp ${COMPANION} 0.5 ${G} 3.5 0 0`);
        await delay(1000);
        const answered = () => agents.filter(agent => agent.heard.includes(ANSWER));
        sam.bot.chat('what a nice place this is');
        await waitFor(() => answered().length, 15000, () => `nobody answered\n${log()}`);
        await delay(4000);
        assert.equal(answered().length, 1, 'both answered');
        const [first] = answered(), other = agents.find(agent => agent !== first);
        sam.bot.chat(`${other.name}, do you like it?`);
        await waitFor(() => other.heard.includes(ANSWER), 15000, log);
        // The state that counts them comes once a second.
        await waitFor(() => calls(other) === 1, 5000, log);
        assert.equal(calls(first), 1);
        return { first: first.name };
    });

    await step('the bot called by name comes, with one request, and the one standing nearer keeps out of it', async () => {
        const before = calls(companion), asked = calls(helper), said = companion.heard.length;
        sam.bot.chat(`${HELPER}, come here`);
        await waitFor(() => toSam(HELPER) < 4.5, 30000, () => `${HELPER} is ${toSam(HELPER)} blocks off\n${log()}`);
        await waitFor(() => helper.heard.includes('Coming.'), 5000, log);
        await waitFor(() => !helper.state.agentSystem.directive, 10000, log);
        await delay(3000);
        assert.equal(calls(helper), asked + 1);
        assert.equal(calls(helper, 'task'), 0);
        assert.equal(calls(companion), before, 'nobody spoke to it');
        assert.equal(companion.heard.length, said);
    });

    await step('at work it halts as it hears an order, long before its Brain has answered', async () => {
        await cmd(`give ${HELPER} iron_axe`); // first, so that it is the one in hand until there is something to dig
        await cmd(`give ${HELPER} diamond_pickaxe`);
        await cmd(`tp ${HELPER} ${DEBRIS.x - 1.5} ${G} ${DEBRIS.z + 0.5} -90 30`);
        await cmd(`tp ${SAM} -6.5 ${G} 0.5`);
        await delay(1500);
        sam.bot.chat(`${HELPER} mine the ancient debris`);
        await waitFor(() => helper.state?.inventory?.equipment?.mainHand === 'diamond_pickaxe', 30000, log);
        await delay(800);
        const said = Date.now();
        sam.bot.chat(`${HELPER}, come here`);
        await waitFor(() => helper.log.includes('Cancelled action output'), THINKING_MS - 1500, () => `it dug on\n${log()}`);
        const haltedAfterMs = Date.now() - said;
        await waitFor(() => toSam(HELPER) < 4.5, 40000, () => `${HELPER} is ${toSam(HELPER)} blocks off\n${log()}`);
        assert.equal(sam.blockAt(DEBRIS.x, DEBRIS.y, DEBRIS.z), 'ancient_debris', 'the dig was cut short');
        await waitFor(() => helper.heard.includes('I left the debris for now.'), 15000, log);
        return { haltedAfterMs };
    });

    await step('a reflex switched off for a job is on again when the job is done', async () => {
        const isOn = () => helper.state?.modes?.list?.find(({ name }) => name === 'mob_safety')?.on;
        assert.equal(isOn(), true);
        sam.bot.chat(`${HELPER} stand guard here`);
        await waitFor(() => isOn() === false, 20000, () => `it was never off\n${log()}`);
        assert.ok(helper.state.agentSystem.directive, 'the job was over already');
        await waitFor(() => helper.heard.includes('All quiet.'), 20000, log);
        await waitFor(() => isOn() === true, 5000, () => `it stayed off\n${log()}`);
        assert.ok(helper.log.includes('[safety] On again: mob_safety.'), log());
    });

    await step('left alone, the companion is asked what it would like, and the helper is not', async () => {
        await waitFor(() => companion.heard.includes('I might build a little dock.'), 90000, () => companion.log.slice(-3000));
        const before = calls(helper);
        await delay(20000);
        assert.equal(calls(helper), before);
    });
} catch (error) {
    process.exitCode = 1;
    console.error(error);
} finally {
    console.log(JSON.stringify({ ...summary(), messages: Object.fromEntries(agents.map(agent => [agent.name, agent.heard])) }));
    await agents[0]?.stop();
    sam?.quit();
    await stage.stop();
    rmSync(dir, { recursive: true, force: true });
    process.exit(process.exitCode ?? 0);
}
