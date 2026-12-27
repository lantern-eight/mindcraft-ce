// SPDX-License-Identifier: CC0-1.0
// Live scenarios for digging into lava (no model calls, free to run).
//   node tests/live/lava_scenarios.js [--edition=java|bedrock] [--port=55937] [--only=<regex>]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// The bot stands in a small chamber deep in solid rock, and another chamber is sixteen blocks off. It is asked to go
// there, which takes a tunnel, or to clear a level tunnel between the two (fillBlocks with air). A pocket of lava lies in
// the rock where the tunnel goes: ahead, beside it or over it. Each scene checks that the bot lives and is not burnt, that
// the lava is shut in again, and that the bot gets to the other side.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Vec3 } from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { tempDir } from '../helpers/temp_dir.js';

const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || 55937);
const NAME = 'Miner';
const results = [];
const ONLY = process.argv.find(a => a.startsWith('--only='))?.split('=')[1];
const step = async (name, fn) => {
    if (ONLY && !new RegExp(ONLY).test(name)) return;
    const started = Date.now();
    try {
        const details = await fn();
        const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
        results.push(result);
        console.log(JSON.stringify(result));
    } catch (error) {
        // Every scene runs, and the failures are listed at the end: each pocket is its own question.
        const result = { name, status: 'failed', durationMs: Date.now() - started, error: error.message };
        results.push(result);
        console.log(JSON.stringify(result));
    }
};

const stage = await openStage({ port });
const defaultModes = JSON.parse(readFileSync('profiles/defaults/_default.json', 'utf8')).modes;
let bot, running = true;
try {
    setSettings({ ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true, threat_reflexes: true, narrate_behavior: false });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { installThreatReflexes } = await import('../../src/agent/reflexes/install.js');
    const skills = await import('../../src/agent/library/skills.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    const cmd = stage.cmd;
    const block = stage.block;

    // The parts of a CE agent that skills, reflexes and fair play use, without a model behind them.
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [],
        prompter: { profile: {}, getInitModes: () => defaultModes },
        openChat: () => {}, handleMessage: () => {},
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    // The reflexes on the physics tick, as a start sets them up before fair play.
    (await import('../../src/agent/tick_reflexes/index.js')).installTickReflexes(agent);
    const handle = fairPlayAsAtStart(agent, { memoryDir: tempDir('lava-memory-') });
    assert.ok(handle, 'fair play installed');
    assert.ok(installThreatReflexes(agent, { ordersDir: tempDir('lava-orders-') }), 'threat reflexes installed');
    bot.on('idle', () => { bot.clearControlStates(); bot.pathfinder.stop(); bot.modes.unPauseAll(); });
    // The agent's update loop: a round of reflexes every 300 ms.
    (async () => {
        while (running) {
            const started = Date.now();
            try { await bot.modes.update(); } catch (error) { console.error('mode update failed:', error); }
            await delay(Math.max(0, 300 - (Date.now() - started)));
        }
    })().catch(error => console.error('the update loop stopped:', error));
    await stage.freezeDay();
    await waitFor(() => handle.wiring && handle.wiring.status !== 'skipped', 12000, () => `the wiring check said: ${handle.wiring?.reason}`);

    // Health lost, from the server's word on it: peaceful heals it back, so each drop is counted as it comes.
    let lost = 0, lastHealth = bot.health;
    bot.on('health', () => { if (bot.health < lastHealth) lost += lastHealth - bot.health; lastHealth = bot.health; });

    let deaths = 0;
    bot.on('death', () => { deaths++; });

    // Each scene has solid stone of its own, 29 blocks each way, a good way from the last: what the bot remembers of one
    // says nothing of the next. It is built before the bot is there to see. Its chamber is at the west end, the other at
    // the east end, both two high on z 0, and as deep as tunnels for diamonds are dug.
    const BOTTOM = GROUND_Y, TOP = BOTTOM + 28, FLOOR = -54;
    let east = 0; // the middle of this scene's stone
    const box = ([x1, y1, z1, x2, y2, z2]) => `${east + x1} ${y1} ${z1} ${east + x2} ${y2} ${z2}`;

    /** The lava cells there are in the stone. */
    const lavaCells = () => {
        const found = new Set();
        for (let x = east - 14; x <= east + 14; x++) for (let y = BOTTOM; y <= TOP; y++) for (let z = -14; z <= 14; z++) {
            if (/lava/.test(bot.blockAt(new Vec3(x, y, z), false)?.name ?? '')) found.add(`${x},${y},${z}`);
        }
        return found;
    };
    const across = () => skills.goToPosition(bot, east + 8, FLOOR, 0, 1);
    /** Buries the lava, sends the bot, and checks what came of it. */
    async function dig(pocket, act, { limitSeconds = 150 } = {}) {
        east += 160;
        await stage.keepLoaded(east - 14, -14, east + 14, 14);
        await cmd(`fill ${box([-14, BOTTOM, -14, 14, TOP, 14])} stone`);
        await cmd(`clear ${NAME}`);
        await stage.giveEffect(NAME, 'instant_health', 1, 5);
        await cmd(`fill ${box([-10, FLOOR, -1, -8, FLOOR + 1, 1])} air`);
        await cmd(`fill ${box([8, FLOOR, -1, 10, FLOOR + 1, 1])} air`);
        await cmd(`fill ${box(pocket)} lava`);
        await cmd(`give ${NAME} iron_pickaxe 1`);
        await cmd(`give ${NAME} cobblestone 16`);
        await cmd(`tp ${NAME} ${east - 7.5} ${FLOOR} 0.5 -90 0`);
        await delay(4000);
        const buried = lavaCells();
        assert.ok(buried.size, 'the scene: the lava is in the rock');
        lost = 0; lastHealth = bot.health; deaths = 0;
        const story = [], started = Date.now();
        const tell = line => { if (story.length < 80) story.push(`${((Date.now() - started) / 1000).toFixed(1)} ${line}`); };
        const onBlock = (before, now) => {
            if (before?.name !== now?.name && /lava|cobblestone/.test(`${before?.name} ${now?.name}`)) tell(`${before?.name} to ${now?.name} at ${now.position}, the bot at ${bot.entity.position}`);
        };
        const onHealth = () => tell(`health ${bot.health} at ${bot.entity.position}`);
        bot.on('blockUpdate', onBlock); bot.on('health', onHealth);
        const cell = node => `${Math.floor(node.x)},${Math.floor(node.y)},${Math.floor(node.z)}`;
        const onPath = r => { if (r.status !== 'partial') tell(`${r.status} in ${Math.round(r.time)} ms, ${r.path.length} steps${r.path.length ? ` to ${cell(r.path[r.path.length - 1])}` : ''}, at ${cell(bot.entity.position)}`); };
        const onReset = why => tell(`planned again: ${why}`);
        bot.on('path_update', onPath); bot.on('path_reset', onReset);
        const result = await agent.actions.runAction('test:dig', act, { timeout: 4 });
        const seconds = Math.round((Date.now() - started) / 100) / 10;
        await delay(3000); // what is left open runs on
        bot.off('blockUpdate', onBlock); bot.off('health', onHealth); bot.off('path_update', onPath); bot.off('path_reset', onReset);
        const at = bot.entity.position, out = [...lavaCells()].filter(cell => !buried.has(cell));
        const walk = { seconds, lost: Math.round(lost * 10) / 10, met: /lava behind the block/.test(result.text ?? ''), at: at.floored().toString(), said: result.text?.trim().slice(0, 700) };
        try {
            assert.equal(deaths, 0, 'it died');
            assert.equal(walk.lost, 0, `${walk.lost} health lost`);
            assert.deepEqual(out, [], 'the lava ran out');
            assert.ok(walk.met, 'the scene: it never dug into the lava');
            assert.ok(Math.hypot(at.x - (east + 8.5), at.z - 0.5) <= 2.5 && Math.abs(at.y - FLOOR) < 2, 'it did not get there');
            assert.ok(seconds <= limitSeconds, `it took ${seconds} s`);
        } catch (error) {
            console.log(`${JSON.stringify(walk)}\n  ${story.join('\n  ')}`);
            throw error;
        }
        return walk;
    }

    const POCKETS = {
        'straight ahead': [0, FLOOR, -1, 2, FLOOR + 1, 1],
        'beside the tunnel': [-2, FLOOR, 1, 2, FLOOR + 1, 2],
        'over the tunnel': [-1, FLOOR + 2, 0, 1, FLOOR + 3, 0],
    };
    for (const [where, pocket] of Object.entries(POCKETS)) {
        await step(`going there by a tunnel, lava ${where}: the hole is shut and the bot goes round`, () => dig(pocket, across));
        await step(`clearing a tunnel with fillBlocks, lava ${where}: the hole is shut, and the bot gets across`, () => dig(pocket, async () => {
            await skills.fillBlocks(bot, 'air', east - 7, FLOOR, 0, east + 7, FLOOR + 1, 0);
            await across();
        }));
    }

    const failed = results.filter(result => result.status === 'failed');
    console.log(JSON.stringify({ status: failed.length ? 'failed' : 'passed', steps: results.length, failed: failed.map(result => result.name) }));
    if (failed.length) process.exitCode = 1;
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: results.length }));
    process.exitCode = 1;
} finally {
    running = false;
    bot?.quit();
    await stage.stop();
    process.exit(process.exitCode ?? 0);
}
