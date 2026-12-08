// SPDX-License-Identifier: CC0-1.0
// Live world-memory scenarios against a real server (no model calls, free to run).
//   node tests/live/memory_scenarios.js [--port=55924]
// Needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR.
//
// The unit tests check each layer on hand-built worlds with a stand-in bot. These check what only a real
// server can: real chunk data, a real double chest, a real container window, the bot's real movement.
// The server console is the "director" that builds each scene and moves the bot about, so the bot never
// needs a command or operator rights itself. One scenario waits a minute on purpose: a change counts as
// news only when the bot had not seen the spot for that long, and standing still in front of a spot all
// that time counts as seeing it.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { vanillaFixture, delay, waitFor } from './vanilla_fixture.js';
import { GAME_VERSION } from '../helpers/game_version.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { watchCommands } from '../helpers/command_watch.js';

const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || 55924);
const NAME = 'Rememberer';
const results = [];
const step = async (name, fn) => {
    const started = Date.now();
    const details = await fn();
    const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
    results.push(result);
    console.log(JSON.stringify(result));
};

const server = await vanillaFixture(port);
let bot;
try {
    setSettings({ ...rootSettings, host: '127.0.0.1', port, minecraft_version: GAME_VERSION, minecraft_edition: 'java', auth: 'offline', ...fairPlaySettings(), world_memory: true });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { installFairPlay } = await import('../../src/agent/fairplay/install.js');
    const { installWorldMemory } = await import('../../src/agent/memory/install.js');
    const { getCommand } = await import('../../src/agent/commands/index.js');
    const { MemoryBank } = await import('../../src/agent/memory_bank.js');
    const skills = await import('../../src/agent/library/skills.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await once(bot, 'spawn');
    const commandsSent = watchCommands(bot);
    const cmd = server.command;

    // The parts of a CE agent that skills and fair play use, without a model behind them.
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [], memory_bank: new MemoryBank(),
        prompter: { profile: {}, getInitModes: () => ({}) },
        self_prompter: { isActive: () => false, stopLoop: () => {} },
        openChat: () => {}, handleMessage: () => {},
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    const memoryDir = mkdtempSync(path.join(tmpdir(), 'memory-live-'));
    const MEMORY_DIR = memoryDir;
    // Memory opens with fair play when it is on, and by itself when it is off (MC_TEST_FAIR=off).
    installFairPlay(agent, { memoryDir });
    const handle = installWorldMemory(agent, { memoryDir });
    assert.ok(handle?.memory, 'world memory is on');
    const memory = () => handle.memory;
    const act = (label, fn) => agent.actions.runAction(label, fn, { timeout: 1 });
    const recall = what => getCommand('!recall').perform(agent, what);
    /** Lets the recorder finish the look-around it is in, and any it starts right after. */
    const settled = async () => { await delay(400); await waitFor(() => !handle.recorder.busy, 20000, () => 'the look-around never finished'); await delay(300); };

    // A stone platform in the air with the bot in the middle, and a double chest a few blocks east. The
    // chest faces west, so seen from the front its left half is the southern one.
    await cmd('fill -20 69 -20 20 69 20 stone');
    await cmd('fill -20 70 -20 20 80 20 air');
    await cmd(`tp ${NAME} 0.5 70 0.5 -90 0`);
    await cmd('setblock 4 70 0 chest[facing=west,type=right]');
    await cmd('setblock 4 70 1 chest[facing=west,type=left]');
    await cmd('item replace block 4 70 0 container.0 with iron_ingot 30');
    await cmd('item replace block 4 70 0 container.5 with bread 6');
    await delay(2500);
    await settled();

    await step('what is in view is remembered from real chunk data, and what is buried is not', () => {
        const cells = memory().cells;
        assert.equal(cells.read(3, 69, 3), 'stone', 'the platform it stands on');
        assert.equal(cells.read(3, 70, 3), 'air', 'the air just above it was seen empty');
        assert.equal(cells.read(0, 60, 0), null, 'nothing under the platform was seen');
        assert.equal(memory().scope.endsWith('/overworld'), true);
    });

    await step('a real double chest is one thing, and it makes a place', () => {
        const things = memory().things;
        assert.equal(things.count('chest'), 1, 'the game marks the halves left and right; memory joins them');
        const chest = things.get(4, 70, 1);
        assert.deepEqual([chest.x, chest.also?.x, chest.kind], [4, 4, 'container']);
        assert.match(getCommand('!places').perform(agent), /an unnamed site near 4, 70, [01]: chest 1/);
        return { state: chest.state };
    });

    await step('a full look-around fits in a few short slices', async () => {
        // Force a fresh look and time it with no budget, then again in the 4 ms slices the bot really uses.
        bot.emit('blockUpdate', null, { position: bot.entity.position });
        const started = performance.now();
        handle.recorder.tick({ budgetMs: Infinity });
        const whole = performance.now() - started;
        assert.equal(handle.recorder.busy, false);
        bot.emit('blockUpdate', null, { position: bot.entity.position });
        let slices = 0, longest = 0;
        do {
            const t = performance.now();
            handle.recorder.tick({ budgetMs: 4 });
            longest = Math.max(longest, performance.now() - t);
            slices++;
        } while (handle.recorder.busy && slices < 500);
        assert.equal(handle.recorder.busy, false, 'the look-around finished');
        assert.ok(longest < 40, `one slice took ${longest.toFixed(1)} ms`);
        return { wholeLookMs: Number(whole.toFixed(1)), slices, longestSliceMs: Number(longest.toFixed(1)) };
    });

    await step('L4: it opens the chest, walks away, and still knows what was inside', async () => {
        await act('test:walk', () => skills.goToPosition(bot, 2, 70, 0, 0));
        const block = bot.blockAt(new Vec3(4, 70, 0));
        const container = await bot.openContainer(block);
        await delay(400);
        container.close();
        await delay(400);
        assert.deepEqual(memory().things.get(4, 70, 0).contents.items, { iron_ingot: 30, bread: 6 });
        await act('test:walk', () => skills.goToPosition(bot, -14, 70, 0, 0));
        const iron = recall('iron');
        assert.match(iron, /^IN CONTAINERS YOU LOOKED INTO\n- chest at 4, 70, [01]: iron_ingot 30 \(looked .*\), 1\d blocks east, about \d+ seconds on foot by a way you know/);
        return { recall: iron.split('\n')[1] };
    });

    await step('walking laid a trail it can route back along', () => {
        const trail = memory().trail;
        assert.ok(trail.size >= 4, `only ${trail.size} crumbs`);
        const from = trail.nearest(bot.entity.position, { maxDistance: 6 });
        const to = trail.nearest({ x: 2, y: 70, z: 0 }, { maxDistance: 6 });
        const route = trail.route(from.id, to.id);
        assert.ok(route, 'no route back to the chest');
        return { crumbs: trail.size, routeSeconds: Number(route.seconds.toFixed(1)), stops: route.ids.length };
    });

    await step('saved places are kept in world memory', async () => {
        assert.match(await getCommand('!rememberHere').perform(agent, 'west end'), /saved/);
        assert.equal(memory().places.byName('west end').kind, 'named');
        assert.match(recall('west end'), /^PLACE\n- "west end"/);
    });

    await step('L3 and A6: back after a minute away, it notices a new hut and a missing chest, and says so once', async () => {
        await act('test:walk', () => skills.goToPosition(bot, 0, 70, 0, 0));
        await settled();
        // The director takes the bot far away, changes the place, waits out the minute, and brings it back.
        // The place stays loaded meanwhile: a vanilla server unloads a chunk the player has left, and an edit
        // made while it is unloading is lost, so the bot would come back to the place as it was.
        await cmd('forceload add -16 -16 16 16');
        // The far spot is loaded before the bot goes, so its platform is there when it lands. Built on
        // chunks still loading, the platform was missing and the bot fell to its death.
        await cmd('forceload add 288 288 319 319');
        await delay(1000);
        await cmd('fill 295 69 295 305 69 305 stone');
        // A stone wall in front of it while it waits. It stands the whole minute looking at the wall, with
        // nothing changing, and then sees the wall torn down: that happened in front of it, and is no news.
        await cmd('fill 303 70 298 303 72 302 stone');
        await cmd(`tp ${NAME} 300.5 70 300.5`);
        await delay(1500);
        assert.ok(bot.entity.position.x > 299 && bot.entity.position.y >= 69.9, `it stands on the far platform: ${bot.entity.position}`);
        await cmd('fill 8 70 -8 12 72 -4 oak_planks');
        await cmd('fill 9 70 -7 11 71 -5 air');
        await cmd('setblock 4 70 0 air');
        await cmd('setblock 4 70 1 air');
        await cmd('kill @e[type=item]');
        await delay(61_000);
        await cmd('fill 303 70 298 303 72 302 air');
        await delay(1500);
        await settled();
        await delay(2500);
        await settled();
        const watched = await act('test:noop', async () => true);
        assert.doesNotMatch(watched.text ?? watched.message ?? '', /Noticed/, 'it watched the wall come down');
        await cmd(`tp ${NAME} 0.5 70 0.5 -90 0`);
        await delay(1500);
        await settled();
        await delay(2500); // the two quiet seconds before a group of differences becomes a note
        await settled();
        const result = await act('test:noop', async () => true);
        const text = result.text ?? result.message ?? '';
        assert.match(text, /Noticed .*Gone: chest 1\./, text);
        assert.match(text, /Noticed .*New: oak_planks \d+\./, text);
        assert.ok(Number(text.match(/oak_planks (\d+)/)[1]) >= 20, 'the walls it can see are counted, not only the ground row');
        assert.equal(memory().things.count('chest'), 0);
        const again = await act('test:noop', async () => true);
        assert.doesNotMatch(again.text ?? again.message ?? '', /Noticed/, 'a note is passed on once');
        assert.match(recall('changes'), /^CHANGES YOU NOTICED/);
        return { notes: text.split('\n').filter(line => line.startsWith('Noticed')) };
    });

    await step('a place a player told it of stays told until it walks there and sees it; a buried one it walks over stays told', async () => {
        // A walkway south to ground it has never been near, with a chest at the far end. The player gives
        // the lookout as x and z only, as players do, and a cellar ten blocks under the walkway's middle.
        await cmd('forceload add -16 16 16 63');
        await cmd('fill -6 69 21 6 69 60 stone');
        await cmd('fill -6 70 21 6 75 60 air');
        await cmd('setblock 1 70 52 chest[facing=north]');
        await delay(1500);
        const tell = (name, where) => getCommand('!rememberToldPlace').perform(agent, name, where);
        assert.match(tell('lookout', '0, 50'), /^Saved "lookout", as you were told: 0, \?, 50, 50 blocks south\./);
        assert.match(tell('cellar', '0 60 30'), /^Saved "cellar"/);
        assert.match(getCommand('!places').perform(agent), /- "lookout" \(told just now, not seen yet\) at 0, \?, 50: 50 blocks south/);
        assert.equal(memory().places.at({ x: 1, y: 70, z: 52 }), null, 'nothing is filed under the told spot');

        const result = await getCommand('!goToPlace').perform(agent, 'lookout');
        const p = bot.entity.position;
        assert.ok(Math.hypot(p.x, p.z - 50) <= 3, `it walked there: ${p}`);
        assert.match(result, /Seen "lookout", which you were told of, at 0, 70, 50\. It is the site where you saw chest 1\./, result);
        const lookout = memory().places.byName('lookout');
        assert.equal(lookout.kind, 'found', 'seen, the told name went to the site the chest started');
        assert.ok(lookout.told?.seenAt);
        assert.equal(memory().places.byName('cellar').kind, 'told', 'walking over a buried spot is not seeing it');
        assert.match(recall('cellar'), /not seen yet/);
        return { answer: result.split('\n').filter(line => /lookout/.test(line)) };
    });

    await step('a waypoint shared in chat is saved with no model call; one for the Nether goes with the Nether\'s places; a told place taken back is forgotten', async () => {
        const said = [];
        agent.openChat = text => said.push(text);
        try {
            // A player's message comes in as any chat does; the model (the stand-in agent's own handleMessage) is never asked.
            await agent.handleMessage('Steve', 'xaero-waypoint:Tower:T:30:~:-40:6:false:0:Internal-overworld-waypoints');
            assert.deepEqual(said, ['Got it, Steve: "Tower" at 30, ?, -40. I haven\'t seen it yet.']);
            assert.equal(memory().places.byName('Tower')?.told?.by, 'Steve');
            await agent.handleMessage('Steve', '[name:"Fortress", x:120, y:70, z:-300, dim:minecraft:the_nether]');
            assert.equal(said[1], 'Got it, Steve: "Fortress" at 120, 70, -300 in the Nether.');
            assert.equal(memory().places.byName('Fortress'), null, 'not among this dimension\'s places');
            const { loadPlaces } = await import('../../src/agent/memory/places.js');
            const { scopeDir } = await import('../../src/agent/memory/files.js');
            const nether = handle.scope.replace(/[^/]+$/, 'the_nether');
            assert.equal(loadPlaces(scopeDir(MEMORY_DIR, nether), { scope: nether }).byName('Fortress')?.kind, 'told');
            assert.equal(getCommand('!forgetPlace').perform(agent, 'Tower'), 'Forgot "Tower", which Steve told you of.');
            assert.equal(memory().places.byName('Tower'), null);
            return { said };
        } finally {
            agent.openChat = () => {};
        }
    });

    await step('memory is saved, in small files', async () => {
        assert.equal(memory().save(), 0);
        const { readdirSync, statSync } = await import('node:fs');
        const dir = memory().dir;
        const files = readdirSync(dir);
        for (const name of ['trail.json', 'things.json', 'places.json', 'cells']) assert.ok(files.includes(name), `${name} is missing`);
        const regions = readdirSync(path.join(dir, 'cells')).filter(name => name.endsWith('.bin'));
        const bytes = regions.reduce((sum, name) => sum + statSync(path.join(dir, 'cells', name)).size, 0);
        return { regionFiles: regions.length, cellBytes: bytes, trailBytes: statSync(path.join(dir, 'trail.json')).size };
    });

    await step('after all of that, the bot sent no command', () => {
        assert.deepEqual(commandsSent, []);
    });

    console.log(JSON.stringify({ status: 'passed', steps: results.length }));
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: results.length }));
    process.exitCode = 1;
} finally {
    bot?.quit();
    await server.stop();
}
