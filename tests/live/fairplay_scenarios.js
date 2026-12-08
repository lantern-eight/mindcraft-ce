// SPDX-License-Identifier: CC0-1.0
// Live fair-play scenarios against a real server (no model calls, free to run).
//   node tests/live/fairplay_scenarios.js [--port=55922]
// Needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR.
//
// The unit tests check each rule on hand-built worlds. These check the whole thing put together the way
// a real agent runs it: fair play installed by its normal hook, CE's real skills and reflexes, real
// chunk data and packets. The server console is the "director" that builds each scene, so the bot
// never needs a command or operator rights itself.
//
// The throwaway server has anti-xray off, so the bot is sent every buried ore. Passing here means the
// bot-side rules hold with no help from the server.
//
// World memory is on, as it is in the shipped settings, so these are the rules as a person runs them.
// `--no-world-memory` runs the same scenes with it off, when the bot knows only what is in view now.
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

const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || 55922);
const worldMemory = !process.argv.includes('--no-world-memory');
const NAME = 'FairPlayer';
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
    setSettings({ ...rootSettings, host: '127.0.0.1', port, minecraft_version: GAME_VERSION, minecraft_edition: 'java', auth: 'offline', ...fairPlaySettings(), world_memory: worldMemory });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { installFairPlay } = await import('../../src/agent/fairplay/install.js');
    const { SEARCH_HINT: MEMORY_HINT, SEARCH_HINT_NO_MEMORY } = await import('../../src/agent/fairplay/commands.js');
    const SEARCH_HINT = worldMemory ? MEMORY_HINT : SEARCH_HINT_NO_MEMORY; // the sentence an empty search gets
    const { getCommand } = await import('../../src/agent/commands/index.js');
    const skills = await import('../../src/agent/library/skills.js');
    const world = await import('../../src/agent/library/world.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await once(bot, 'spawn');
    const cmd = server.command;
    // Every command the bot sends, watched at the packet: a vanilla server doesn't log a player's commands.
    const commandsSent = [];
    const write = bot._client.write.bind(bot._client);
    bot._client.write = (name, params, ...rest) => {
        if (name.startsWith('chat_command')) commandsSent.push(`/${params?.command}`);
        else if (name === 'chat' && String(params?.message).startsWith('/')) commandsSent.push(params.message);
        return write(name, params, ...rest);
    };

    // The parts of a CE agent that skills, reflexes and fair play use, without a model behind them.
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [],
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
    bot.on('mining_progress', ({ message }) => agent.actions.reportProgress(message));
    initModes(agent);
    // What the bot remembers goes to a throwaway folder either way, never into this repository.
    const handle = installFairPlay(agent, {
        memoryDir: mkdtempSync(path.join(tmpdir(), 'fair-live-memory-')),
    });
    assert.ok(handle, 'fair play installed');
    assert.equal(Boolean(handle.memory), worldMemory, 'world memory is on or off as asked');
    const act = (label, fn) => agent.actions.runAction(label, fn, { timeout: 1 });
    const rawName = (x, y, z) => bot.blockAt(new Vec3(x, y, z))?.name; // the test may peek at the truth; the bot may not
    const count = item => bot.inventory.items().filter(i => i.name === item).reduce((n, i) => n + i.count, 0);

    // A stone platform in the air, the bot in the middle facing east, with a pickaxe and some dirt.
    await cmd('fill -14 69 -14 14 69 14 stone');
    await cmd('fill -14 70 -14 14 80 14 air');
    await cmd(`tp ${NAME} 0.5 70 0.5 -90 0`);
    await cmd(`give ${NAME} iron_pickaxe`);
    await cmd(`give ${NAME} dirt 8`);
    // East: a lump of stone with three diamonds buried inside.
    await cmd('fill 5 70 -2 9 74 2 stone');
    const buried = [[7, 72, 0], [8, 71, -1], [7, 71, 1]];
    for (const [x, y, z] of buried) await cmd(`setblock ${x} ${y} ${z} diamond_ore`);
    // South: a sealed stone room with a chest in it.
    await cmd('fill -2 70 6 2 73 10 stone');
    await cmd('fill -1 70 7 1 72 9 air');
    await cmd('setblock 0 70 8 chest');
    await delay(2500);

    await step('V1: the bot is a plain survival player, and a slash command it tries never leaves the client', async () => {
        assert.equal(bot.game.gameMode, 'survival');
        assert.equal(handle.violation, null);
        bot.chat('/give @s diamond 64');
        await delay(1200);
        assert.equal(count('diamond'), 0);
        assert.deepEqual(commandsSent, [], 'no command was sent');
    });

    await step('V1: nor does one on a later line of a message, or past where a long message is cut', async () => {
        bot.chat('on my way\n/give @s diamond 64');
        bot.chat('a'.repeat(256) + '/give @s diamond 64');
        await delay(1200);
        assert.equal(count('diamond'), 0);
        assert.deepEqual(commandsSent, [], 'no command was sent');
        assert.doesNotMatch(server.log, /on my way/, 'the whole message was dropped');
    });

    await step('V1: what a player cannot type is taken out of the bot\'s chat, and the server keeps the bot', async () => {
        let kicked = null;
        const onKicked = reason => { kicked = reason; };
        bot.once('kicked', onKicked);
        bot.chat('§cred\x07 sky\tat night');
        await waitFor(() => server.log.includes(`<${NAME}> red sky at night`) || kicked, 5000,
            () => 'the message never reached the server');
        bot.removeListener('kicked', onKicked);
        assert.equal(kicked, null, `kicked: ${JSON.stringify(kicked)}`);
    });

    await step('F6: at spawn, fair play checked its own wiring: a block buried under the bot was unknown to it', async () => {
        // A check that found no buried block at once (the ground not loaded yet) tries again five seconds later.
        await waitFor(() => handle.wiring && handle.wiring.status !== 'skipped', 12000, () => `the check said: ${handle.wiring?.reason}`);
        assert.equal(handle.wiring.status, 'ok', handle.wiring.reason);
    });

    await step('what the model reads about its surroundings leaves out the buried diamonds', () => {
        const diamond = bot.registry.blocksByName.diamond_ore.id;
        assert.equal(bot.findBlocks({ matching: diamond, maxDistance: 16, count: 10 }).length, 3, 'the raw bot was sent all three');
        const nearby = getCommand('!nearbyBlocks').perform(agent);
        assert.match(nearby, /- stone/);
        assert.doesNotMatch(nearby, /diamond/);
    });

    await step('P4: asked for diamonds it has not seen, the bot says so and does not walk toward the buried ones', async () => {
        const start = bot.entity.position.clone();
        const result = await act('test:collect', () => skills.collectBlockResult(bot, 'diamond_ore', 3));
        assert.notEqual(result.status, 'ok', result.text);
        assert.ok(result.text.includes(SEARCH_HINT), result.text);
        assert.ok(bot.entity.position.distanceTo(start) < 1.5, 'it stayed where it was');
        for (const [x, y, z] of buried) assert.equal(rawName(x, y, z), 'diamond_ore');
        return { text: result.text.replace(SEARCH_HINT, '').trim() };
    });

    await step('V3: with one diamond in view it mines that one, and the buried ones stay untouched', async () => {
        await cmd('setblock 5 71 0 diamond_ore'); // on the face of the lump, in plain view
        await bot.lookAt(new Vec3(5.5, 71.5, 0.5), true); // and the bot facing it
        await delay(800);
        const result = await act('test:collect', () => skills.collectBlockResult(bot, 'diamond_ore', 3));
        assert.equal(result.broken, 1, result.text);
        assert.equal(count('diamond'), 1, result.text);
        for (const [x, y, z] of buried) assert.equal(rawName(x, y, z), 'diamond_ore', `the buried diamond at ${x}, ${y}, ${z} is still there`);
        // Fetching the drop took no digging or placing: the diamond's notch is the only change to the lump, and
        // the bot still has all its dirt. (The drop tends to slide to the back of the notch, where an older
        // pickup dug the stone above to climb in after it.)
        const dug = [];
        for (let x = 5; x <= 9; x++) for (let y = 70; y <= 74; y++) for (let z = -2; z <= 2; z++) {
            const expected = x === 5 && y === 71 && z === 0 ? 'air' : buried.some(([bx, by, bz]) => bx === x && by === y && bz === z) ? 'diamond_ore' : 'stone';
            if (rawName(x, y, z) !== expected) dug.push(`${x},${y},${z}:${rawName(x, y, z)}`);
        }
        assert.deepEqual(dug, [], 'only the diamond was dug');
        assert.equal(count('dirt'), 8, 'no block was placed');
        if (worldMemory) {
            const recall = getCommand('!recall').perform(agent, 'diamond_ore');
            for (const [x, y, z] of buried) assert.ok(!recall.includes(`${x}, ${y}, ${z}`), recall);
        }
        return { text: result.text.replace(SEARCH_HINT, '').trim() };
    });

    await step('R1: a chest two blocks behind a wall cannot be opened, though it is within reach', async () => {
        await cmd(`tp ${NAME} 0.5 70 5.5 0 0`); // right up against the room's north wall
        await delay(800);
        const chest = bot.blockAt(new Vec3(0, 70, 8)); // the test hands it the real block; a skill never could
        const result = await act('test:open', () => bot.openContainer(chest));
        assert.equal(result.status, 'failed', result.text);
        assert.match(result.text, /can't see the block at 0, 70, 8/);
        await cmd(`tp ${NAME} 0.5 70 0.5 0 0`);
        await delay(800);
    });

    await step('V6: the chest in the sealed room is not found; once a doorway is opened it is, and the skill works', async () => {
        // How much dirt it holds is counted here, not assumed, because fetching the diamond earlier may
        // have cost one. The diamond drops into the hole its ore left, one block up. When it comes to
        // rest deep in the hole, the bot digs the stone above to step in. When it comes to rest on the
        // lip, the bot places a block in front to stand level with it. Which one is the game's chance.
        const dirt = count('dirt');
        const before = await act('test:chest', () => skills.putInChest(bot, 'dirt', 1));
        assert.match(before.text, /Could not find a chest( or barrel)? nearby/);
        assert.equal(count('dirt'), dirt);
        await cmd('fill 0 70 6 0 71 6 air'); // a doorway facing the bot
        await delay(800);
        const after = await act('test:chest', () => skills.putInChest(bot, 'dirt', 1));
        assert.equal(after.status, 'ok', after.text);
        assert.equal(count('dirt'), dirt - 1, after.text);
        if (worldMemory) assert.match(getCommand('!recall').perform(agent, 'chest'), /REMEMBERED chest/);
        return { text: after.text.trim() };
    });

    await step('V5: a zombie behind a wall triggers no reflex; once there is a gap to see it through, the bot reacts', async () => {
        await cmd('difficulty easy');
        await cmd('time set midnight');
        await cmd(`tp ${NAME} 0.5 70 -2.5 180 0`);
        await cmd('fill -3 70 -6 3 73 -6 stone'); // a wall to the north
        await cmd('summon zombie 0.5 70 -8.5 {NoAI:1b}');
        await delay(1500);
        assert.equal(Object.values(bot.entities).filter(e => e.name === 'zombie').length, 1, 'the raw bot knows about the zombie');
        const start = bot.entity.position.clone();
        await bot.modes.update();
        await delay(300);
        assert.equal(agent.actions.executing, false, 'no reflex fired');
        // It may well hear the zombie groan through the wall, and say so, but it must not list it as seen.
        const report = getCommand('!entities').perform(agent);
        assert.doesNotMatch(report, /entities: \d+ zombie/, report);
        await cmd('fill -1 70 -6 1 71 -6 air'); // a gap in the wall
        await bot.lookAt(new Vec3(0.5, 71, -8.5), true); // looking through it
        await delay(800);
        assert.match(getCommand('!entities').perform(agent), /entities: 1 zombie/, 'now it is seen');
        // CE's first reflex to a hostile mob in view is "cowardice": back away from it.
        await bot.modes.update();
        await waitFor(() => agent.actions.executing, 3000, () => 'no reflex fired once the zombie was in view');
        const reflex = agent.actions.currentActionLabel;
        // Where the bot went while the reflex ran, with each route it was given and each one dropped.
        const track = [];
        const onReset = why => track.push(`reset:${why}`);
        const onPath = result => track.push(`path:${result.status}/${result.path.length}`);
        bot.on('path_reset', onReset);
        bot.on('path_update', onPath);
        const tracking = setInterval(() => { const p = bot.entity.position; track.push(`${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`); }, 500);
        try {
            // What the bot is doing when a reflex doesn't end: the action under way, where the zombie is and
            // whether the bot still sees it, which way it faces, and what its legs are set to.
            const state = () => {
                const zombie = Object.values(bot.entities).find(e => e.name === 'zombie'), p = bot.entity.position;
                return `action ${agent.actions.currentActionLabel}; zombie ${zombie ? p.distanceTo(zombie.position).toFixed(1) : '?'} away, `
                    + `${/\d+ zombie/.test(getCommand('!entities').perform(agent)) ? 'seen' : 'not seen'}; yaw ${bot.entity.yaw.toFixed(2)}; `
                    + `goal ${bot.pathfinder.goal?.constructor?.name ?? 'none'}, moving ${bot.pathfinder.isMoving()}, interrupt ${bot.interrupt_code}`;
            };
            await waitFor(() => !agent.actions.executing, 30000, () => `the reflex never finished (${state()}; ${track.slice(0, 12).join(' ')} ... ${track.slice(-6).join(' ')})`);
        } finally {
            clearInterval(tracking);
            bot.off('path_reset', onReset);
            bot.off('path_update', onPath);
        }
        const moved = bot.entity.position.distanceTo(start);
        // It runs until the zombie is out of sight again, which the wall beside the gap makes a few blocks: how
        // few depends on how often the run was planned again on the way. Standing still would be none.
        assert.ok(moved > 3, `the bot moved away (${moved.toFixed(1)} blocks: ${track.join(' ')})`);
        await cmd('kill @e[type=zombie]');
        await cmd('difficulty peaceful');
        return { reflex, heardBeforeSeen: /heard: zombie/.test(report) };
    });

    await step('U2: told to hit a pig four and a half blocks away once, the bot walks within reach and hits it', async () => {
        await cmd(`tp ${NAME} 0.5 70 0.5 90 0`); // facing west
        await cmd('summon pig -4 70 0.5 {NoAI:1b}');
        await delay(1200);
        const pig = world.getNearestEntityWhere(bot, e => e.name === 'pig', 16);
        assert.ok(pig, 'the pig is in view');
        const result = await act('test:hit', () => skills.attackEntity(bot, pig, false));
        assert.equal(result.status, 'ok', result.text);
        assert.doesNotMatch(result.text, /can't reach/);
        assert.ok(bot.entity.position.distanceTo(pig.position) < 3.5, 'it walked up to the pig');
        await cmd('kill @e[type=pig]');
        return { text: result.text.trim() };
    });

    await step('F2: the combat plugin, swinging on its own timer, does not hit a zombie sealed behind a wall', async () => {
        await cmd('difficulty easy');
        await cmd(`tp ${NAME} 0.5 70 0.5 90 0`); // facing west
        await cmd('fill -4 70 -1 -2 72 1 stone');  // a stone box west of the bot...
        await cmd('fill -3 70 0 -3 71 0 air');     // ...with room for one zombie, within reach but out of sight
        await cmd('summon zombie -2.5 70 0.5 {NoAI:1b,PersistenceRequired:1b}');
        await delay(1200);
        const zombie = Object.values(bot.entities).find(e => e.name === 'zombie'); // the test may peek; the bot may not
        assert.ok(zombie, 'the raw bot knows about the zombie');
        let hurt = 0;
        const onHurt = entity => { if (entity === zombie) hurt++; };
        bot.on('entityHurt', onHurt);
        // As a reflex's fight leaves it: the plugin told to fight, and swinging whenever its timer says.
        bot.pvp.attack(zombie);
        await delay(4000);
        bot.pvp.stop();
        const throughWall = hurt;
        // With the wall in front of it gone, the same fight lands its hits.
        await cmd('fill -2 70 0 -2 71 0 air');
        await delay(800);
        bot.pvp.attack(zombie);
        await delay(3000);
        bot.pvp.stop();
        bot.off('entityHurt', onHurt);
        await cmd('kill @e[type=zombie]');
        await cmd('fill -4 70 -1 -2 72 1 air');
        await cmd('difficulty peaceful');
        assert.equal(throughWall, 0, `the zombie was hit ${throughWall} times through the wall`);
        assert.ok(hurt > 0, 'in plain view, the plugin hits it');
        return { throughWall, inView: hurt };
    });

    await step('L4: made an operator, or put in creative, the bot refuses to act until that is undone', async () => {
        await cmd(`op ${NAME}`);
        await waitFor(() => handle.violation, 5000, () => 'the bot never noticed it was made an operator');
        assert.match(handle.violation, /operator/);
        const refused = await act('test:anything', async () => { throw new Error('this must not run'); });
        assert.equal(refused.status, 'blocked');
        assert.match(refused.text, /operator/);
        await cmd(`deop ${NAME}`);
        await waitFor(() => !handle.violation, 5000, () => 'the violation never cleared');
        await cmd(`gamemode creative ${NAME}`);
        await waitFor(() => handle.violation, 5000, () => 'the bot never noticed creative mode');
        assert.match(handle.violation, /creative/);
        await cmd(`gamemode survival ${NAME}`);
        await waitFor(() => !handle.violation, 5000, () => 'the violation never cleared');
    });

    await step('V2: after all of that, the bot sent no command', () => {
        assert.deepEqual(commandsSent, []);
    });

    // Searches that ran out of time answered from part of the world: worth knowing, not a failure.
    const searchesCut = handle.perception?.stats().searchesCut ?? 0;
    console.log(JSON.stringify({ status: 'passed', steps: results.length, worldMemory, searchesCut }));
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: results.length }));
    process.exitCode = 1;
} finally {
    bot?.quit();
    await server.stop();
}
