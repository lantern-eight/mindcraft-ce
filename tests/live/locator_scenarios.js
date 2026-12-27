// SPDX-License-Identifier: CC0-1.0
// Live scenarios for finding a player who is out of view (no model calls, free to run).
//   node tests/live/locator_scenarios.js [--edition=java|bedrock] [--port=55971] [--only=<regex>]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it needs
// Docker (stage.js).
//
//   what the server sends: a second player far off is on the locator bar, and off it while they sneak. The packets that
//     came are in the result, so a run says which of them this edition's server uses.
//   going there: the bot walks to a player 150 blocks off whom it has never seen.
//   below: the player stands in a room under the ground, with a stair down to it some blocks away.
//   gone from the bar: they sneak while the bot is on its way, and it stops and says so.
import assert from 'node:assert/strict';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { createReport } from './bedrock_fixture.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { tempDir } from '../helpers/temp_dir.js';
import { handling } from '../helpers/turn.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const ONLY = arg('only');
const NAME = 'Seeker', FRIEND = 'Friend', G = GROUND_Y;
const report = createReport();
const stage = await openStage({ port: Number(arg('port') || 55971) });
const cmd = stage.cmd;
let bot, friend;
const step = (name, fn) => (ONLY && !new RegExp(ONLY).test(name) ? null : report.attempt(name, fn));

try {
    const config = { ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true, find_players: true, training: false, narrate_behavior: false };
    setSettings(config);
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { MemoryBank } = await import('../../src/agent/memory_bank.js');
    const { ask, runTogether } = await import('../../src/agent/framework/index.js');
    const { MODULES } = await import('../../src/agent/modules.js');
    const { OUT_OF_VIEW } = await import('../../src/agent/locator/points.js');
    const skills = await import('../../src/agent/library/skills.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    const packets = {};
    for (const name of ['tracked_waypoint', 'player_location', 'locator_bar']) bot._client.on(name, () => { packets[name] = (packets[name] ?? 0) + 1; });
    await stage.join(bot);
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [], prompter: { profile: {}, getInitModes: () => ({}) },
        openChat() {}, handleMessage: handling(() => {}), memory_bank: new MemoryBank(),
        clearBotLogs() { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt() { bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    const wanted = new Set(['told_once', 'tick_reflexes', 'world_memory', 'fair_play', 'routing', 'find_players']);
    runTogether(MODULES.filter(module => wanted.has(module.name)), agent, { config, memoryDir: tempDir('locator-memory-'), areasDir: tempDir('locator-areas-') });

    friend = initBot(FRIEND);
    friend.on('error', error => console.error('Second bot error:', error.message));
    await stage.join(friend);
    await stage.noSpawning();
    await cmd('difficulty peaceful');
    await stage.freezeDay();

    const lines = () => ask(agent, OUT_OF_VIEW)();
    const act = fn => agent.actions.runAction('test:find', fn, { timeout: 5 });
    const apart = () => friend.entity.position.distanceTo(bot.entity.position);
    async function put(who, x, y, z) {
        await cmd(`tp ${who.username} ${x + 0.5} ${y} ${z + 0.5}`);
        await waitFor(() => Math.hypot(who.entity.position.x - x - 0.5, who.entity.position.z - z - 0.5) < 1, 10000, () => `${who.username} was not moved`);
        await delay(1500);
    }
    async function places(dx, dy = 0) {
        await agent.actions.stop();
        friend.setControlState('sneak', false);
        await put(bot, 0, G, 0);
        await put(friend, dx, G + dy, 0);
        bot.output = '';
    }

    await step('a player far off is on the bar, and off it while they sneak', async () => {
        await places(150);
        await waitFor(() => lines().length === 1, 15000, () => `nothing is said of the player. Packets: ${JSON.stringify(packets)}`);
        const said = lines()[0];
        assert.match(said, /Friend is out of view\. The locator bar shows them east, within 180 blocks/);
        friend.setControlState('sneak', true);
        await waitFor(() => lines().length === 0, 15000, () => `still said while they sneak: ${lines()}`);
        friend.setControlState('sneak', false);
        await waitFor(() => lines().length === 1, 15000, () => 'they do not come back onto the bar');
        return { said, packets: { ...packets } };
    });
    await step('it walks to a player 150 blocks off whom it has never seen', async () => {
        await places(150);
        const result = await act(() => skills.goToPlayer(bot, FRIEND, 3));
        assert.ok(apart() < 6, `it is ${apart().toFixed(1)} blocks off. It said: ${result.message}`);
        assert.doesNotMatch(result.message, /150/, 'where they are is not told');
        return { said: result.message.trim().split('\n').slice(0, 3) };
    });
    await step('it finds one in a room under the ground', async () => {
        const deep = 20, x = 60;
        await agent.actions.stop();
        await cmd(`tp ${FRIEND} ${x + 0.5} ${G} 0.5`);
        await delay(2000);
        // Ground of stone with a room deep in it, and a stair from the room that comes up some way off. The bot is on top.
        await cmd(`fill ${x - 28} ${G} -12 ${x + 12} ${G + deep} 12 stone`);
        await cmd(`fill ${x - 2} ${G} -2 ${x + 2} ${G + 2} 2 air`);
        for (let i = 0; i <= deep; i++) await cmd(`fill ${x - 3 - i} ${G + i} 0 ${x - 3 - i} ${G + i + 2} 0 air`);
        await places(x);
        await put(bot, x, G + deep + 1, 0);
        const walked = [], note = setInterval(() => walked.push([bot.entity.position.x, bot.entity.position.y, bot.entity.position.z].map(Math.round).join(' ')), 3000);
        await waitFor(() => lines().some(line => /below/.test(line)), 15000, () => `it is not said that they are below: ${lines()}`);
        const said = lines();
        const result = await act(() => skills.goToPlayer(bot, FRIEND, 3)).finally(() => clearInterval(note));
        assert.ok(apart() < 6, `it is ${apart().toFixed(1)} blocks off. It said: ${result.message}. It was at ${walked.join(', ')}`);
        return { said, told: result.message };
    });
    await step('they leave the bar while it is on its way: it stops, and says so', async () => {
        await places(-170);
        const going = act(() => skills.goToPlayer(bot, FRIEND, 3));
        await delay(6000);
        friend.setControlState('sneak', true);
        const result = await Promise.race([going, delay(30000).then(() => { throw new Error('it goes on'); })]);
        assert.match(result.message, /no longer on the locator bar/);
        assert.ok(apart() > 40, `it had ${apart().toFixed(0)} blocks to go`);
        friend.setControlState('sneak', false);
    });

    console.log(JSON.stringify(report.summary()));
    if (report.failed()) process.exitCode = 1;
} catch (error) {
    console.error(error);
    process.exitCode = 1;
} finally {
    friend?.quit?.();
    bot?.quit?.();
    await stage.stop();
    process.exit();
}
