// SPDX-License-Identifier: CC0-1.0
// Live fair-play scenarios against a real server (no model calls, free to run).
//   node tests/live/fairplay_scenarios.js [--edition=java|bedrock] [--port=55922] [--only=<part of a step's name>] [--repeat=10] [--no-world-memory]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// The unit tests check each rule on hand-built worlds, and fairplay_perception_smoke.js checks sight and
// hearing on their own. These check the whole thing put together the way a real agent runs it: fair play
// installed by its normal hook, with the reach guard, fair legs and the code runner, CE's real skills and
// reflexes, real chunk data and packets. The server console is the "director" that builds each scene, so the
// bot never needs a command or operator rights itself.
//
// Either server sends the bot every block it has loaded, buried or not (the Java one has anti-xray off).
// Passing here means the bot-side rules hold with no help from the server.
//
// World memory is on, as it is in the shipped settings, so these are the rules as a person runs them.
// `--no-world-memory` runs the same scenes with it off, when the bot knows only what is in view now.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, EDITION } from './stage.js';
import { failedStep, repeated } from '../helpers/step_repeat.js';
import { fairPlaySettings, faceToward, LIVE_VIEW } from '../helpers/live_view.js';
import { readByModel } from '../../src/agent/turn/result.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const port = Number(arg('port') || 55922);
const ONLY = arg('only');
const worldMemory = !process.argv.includes('--no-world-memory');
const NAME = 'FairPlayer';
const results = [];
const step = async (name, fn) => {
    if (ONLY && !name.includes(ONLY)) return;
    const started = Date.now();
    const details = await repeated(fn).catch(error => failedStep(name, error));
    const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
    results.push(result);
    console.log(JSON.stringify(result));
};

// How far a survival player reaches a block, from the eye: the game's own number, half a block more on
// Bedrock than on Java. The reach scene stands the bot just inside it and just past it.
const BLOCK_REACH = { java: 4.5, bedrock: 5 }[EDITION];

// A stone platform in the air, with its top at y 69 and the bot in the middle, at 0, 70, 0. It reaches EDGE
// blocks out each way: backing away from the zombie, the bot keeps to ground it has seen, and needs room on
// the platform to back off to.
const EDGE = 28;
const LUMP = [[5, 70, -2], [9, 74, 2]];                  // east: a lump of stone...
const BURIED = [[7, 72, 0], [8, 71, -1], [7, 71, 1]];    // ...with three diamonds buried inside
const IN_VIEW = [5, 71, 0];                              // and later one on its face, in plain view
const CHEST = [0, 70, 8];                                // south: a sealed stone room with a chest in it
const WALL = [[-3, 70, -6], [3, 73, -6]];                // north: a wall, with a zombie behind it
const GAP = [[-1, 70, -6], [1, 71, -6]];                 // ...and the gap opened in it
const ZOMBIE = [0, 70, -9];                              // where that zombie stands

const stage = await openStage({ port });
let bot;
try {
    setSettings({ ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: worldMemory });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { SEARCH_HINT: MEMORY_HINT, SEARCH_HINT_NO_MEMORY } = await import('../../src/agent/fairplay/commands.js');
    const SEARCH_HINT = worldMemory ? MEMORY_HINT : SEARCH_HINT_NO_MEMORY; // the sentence an empty search gets
    const { getCommand } = await import('../../src/agent/commands/index.js');
    const skills = await import('../../src/agent/library/skills.js');
    const world = await import('../../src/agent/library/world.js');
    const { lookAround } = await import('../../src/agent/perception/look_around.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    const cmd = stage.cmd;
    const fill = (a, b, block) => cmd(`fill ${a.join(' ')} ${b.join(' ')} ${block}`);
    const set = (cell, block) => cmd(`setblock ${cell.join(' ')} ${block}`);
    /** Puts the bot in the middle of a cell, facing a way: 0 is south, 90 west, 180 north, -90 east. */
    const tpTo = async ([x, y, z], yaw = 0) => { await cmd(`tp ${NAME} ${x + 0.5} ${y} ${z + 0.5} ${yaw} 0`); await delay(1000); };
    const HOME = [0, 70, 0];

    // The parts of a CE agent that skills, reflexes and fair play use, without a model behind them.
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [],
        prompter: { profile: {}, getInitModes: () => ({}) },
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
    const handle = fairPlayAsAtStart(agent, {
        memoryDir: mkdtempSync(path.join(tmpdir(), 'fair-live-memory-')),
    });
    assert.ok(handle, 'fair play installed');
    assert.equal(Boolean(agent.worldMemory), worldMemory, 'world memory is on or off as asked');
    assert.ok(handle.legs, 'routes are planned over what the bot has seen');
    assert.match(handle.scope, /^world:-?[0-9a-f]+\//, `what the bot knows is kept by the world's name: ${handle.scope}`);
    // An action's result as the model reads it: with what the modules add in passing (src/agent/turn/result.js).
    const act = async (label, fn) => readByModel(agent, await agent.actions.runAction(label, fn, { timeout: 1 }));
    const rawName = (x, y, z) => bot.blockAt(new Vec3(x, y, z))?.name; // the test may peek at the truth; the bot may not
    const count = item => bot.inventory.items().filter(i => i.name === item).reduce((n, i) => n + i.count, 0);
    const said = stage.said(bot); // each chat line the bot sends, as it leaves the client

    // The bot is still where it joined, on the world's own ground, when fair play checks its wiring.
    await step('at spawn, fair play checked its own wiring: a block buried under the bot was unknown to it', async () => {
        // A check that found no buried block at once (the ground not loaded yet) tries again five seconds later.
        await waitFor(() => handle.wiring && handle.wiring.status !== 'skipped', 12000, () => `the check said: ${handle.wiring?.reason}`);
        assert.equal(handle.wiring.status, 'ok', handle.wiring.reason);
        return { wiring: handle.wiring.reason };
    });

    // The platform, the bot in the middle facing east, with a pickaxe and some dirt.
    await stage.noSpawning();
    await stage.freezeDay();
    await fill([-EDGE, 69, -EDGE], [EDGE, 69, EDGE], 'stone');
    for (const y of [70, 76]) await fill([-EDGE, y, -EDGE], [EDGE, y + 5, EDGE], 'air');
    stage.fillsFit();
    await tpTo(HOME, -90);
    await cmd(`give ${NAME} iron_pickaxe`);
    await cmd(`give ${NAME} dirt 8`);
    await fill(...LUMP, 'stone');
    for (const cell of BURIED) await set(cell, 'diamond_ore');
    await fill([-2, 70, 6], [2, 73, 10], 'stone');
    await fill([-1, 70, 7], [1, 72, 9], 'air');
    await set(CHEST, 'chest');
    await delay(2500);
    assert.equal(rawName(0, 69, 0), 'stone', 'the bot stands on the platform');

    await step('the bot is a plain survival player, and a slash command it tries never leaves the client', async () => {
        assert.equal(bot.game.gameMode, 'survival');
        assert.equal(handle.violation, null);
        bot.chat('/give @s diamond 64');
        await delay(1200);
        assert.equal(count('diamond'), 0);
        stage.sentNoCommand(bot);
    });

    await step('nor does one on a later line of a message, and one where a long message is cut is sent as chat', async () => {
        bot.chat('on my way\n /give @s diamond 64');
        bot.chat('a'.repeat(256) + '/give @s diamond 64');
        await delay(1200);
        assert.equal(count('diamond'), 0);
        stage.sentNoCommand(bot);
        assert.ok(!said.some(text => text.includes('on my way')), `the whole message was dropped: ${JSON.stringify(said)}`);
        assert.ok(said.includes('∕give @s diamond 64'), `the long one was said, its slash made plain: ${JSON.stringify(said)}`);
    });

    await step('what a player cannot type is taken out of the bot\'s chat, and the server keeps the bot', async () => {
        let gone = null;
        const onKicked = reason => { gone = `kicked: ${JSON.stringify(reason)}`; };
        const onEnd = reason => { gone = `disconnected: ${reason}`; };
        bot.once('kicked', onKicked);
        bot.once('end', onEnd);
        bot.chat('§cred\x07 sky\tat night');
        await delay(1500); // a server that minds what it was sent drops the player at once
        bot.removeListener('kicked', onKicked);
        bot.removeListener('end', onEnd);
        assert.ok(said.includes('red sky at night'), `the bot said: ${JSON.stringify(said)}`);
        assert.equal(gone, null, gone);
    });

    await step('what the model reads about its surroundings leaves out the buried diamonds', async () => {
        await tpTo(HOME, -90);
        const diamond = bot.registry.blocksByName.diamond_ore.id;
        assert.equal(bot.findBlocks({ matching: diamond, maxDistance: 16, count: 10 }).length, 3, 'the raw bot was sent all three');
        const nearby = getCommand('!nearbyBlocks').perform(agent);
        assert.match(nearby, /- stone/);
        assert.doesNotMatch(nearby, /diamond/);
    });

    await step('asked for diamonds it has not seen, the bot says so and does not walk toward the buried ones', async () => {
        const start = bot.entity.position.clone();
        const result = await act('test:collect', () => skills.collectBlockResult(bot, 'diamond_ore', 3));
        assert.notEqual(result.status, 'ok', result.text);
        assert.ok(result.text.includes(SEARCH_HINT), result.text);
        assert.ok(bot.entity.position.distanceTo(start) < 1.5, 'it stayed where it was');
        for (const [x, y, z] of BURIED) assert.equal(rawName(x, y, z), 'diamond_ore');
        return { text: result.text.replace(SEARCH_HINT, '').trim() };
    });

    await step('with one diamond in view it mines that one, and the buried ones stay untouched', async () => {
        await set(IN_VIEW, 'diamond_ore'); // on the face of the lump, in plain view
        await faceToward(bot, new Vec3(...IN_VIEW).offset(0.5, 0.5, 0.5)); // and the bot facing it
        await delay(800);
        const dirt = count('dirt');
        const result = await act('test:collect', () => skills.collectBlockResult(bot, 'diamond_ore', 3));
        assert.equal(result.broken, 1, result.text);
        assert.equal(count('diamond'), 1, result.text);
        for (const [x, y, z] of BURIED) assert.equal(rawName(x, y, z), 'diamond_ore', `the buried diamond at ${x}, ${y}, ${z} is still there`);
        // Fetching the drop took no digging or placing: the diamond's notch is the only change to the lump, and
        // the bot still has all its dirt. (The drop tends to slide to the back of the notch.)
        const dug = [];
        for (let x = LUMP[0][0]; x <= LUMP[1][0]; x++) for (let y = LUMP[0][1]; y <= LUMP[1][1]; y++) for (let z = LUMP[0][2]; z <= LUMP[1][2]; z++) {
            const here = String([x, y, z]);
            const expected = here === String(IN_VIEW) ? 'air' : BURIED.some(cell => String(cell) === here) ? 'diamond_ore' : 'stone';
            if (rawName(x, y, z) !== expected) dug.push(`${here}:${rawName(x, y, z)}`);
        }
        assert.deepEqual(dug, [], 'only the diamond was dug');
        assert.equal(count('dirt'), dirt, `no block was placed: ${result.text}`);
        if (worldMemory) {
            const recall = getCommand('!recall', agent).perform(agent, 'diamond_ore');
            for (const cell of BURIED) assert.ok(!recall.includes(cell.join(', ')), recall);
        }
        return { text: result.text.replace(SEARCH_HINT, '').trim() };
    });

    await step('a chest two blocks behind a wall cannot be opened, though it is within reach', async () => {
        await tpTo([0, 70, 5], 0); // right up against the room's north wall
        const chest = bot.blockAt(new Vec3(...CHEST)); // the test hands it the real block; a skill never could
        const result = await act('test:open', () => bot.openContainer(chest));
        assert.equal(result.status, 'failed', result.text);
        assert.match(result.text, new RegExp(`can't see the block at ${CHEST.join(', ')}`));
        assert.equal(bot.currentWindow ?? null, null, 'no window opened');
        await tpTo(HOME, 0);
    });

    await step('reach: a block just inside a survival player\'s reach is dug; one half a block farther is refused', async () => {
        const block = [-5, 71, 0]; // west, at eye height: its near face is 4 blocks west of the middle
        // Stands the bot so that face is that far from its eye, straight west.
        const standAt = async distance => {
            await cmd(`tp ${NAME} ${(block[0] + 1 + distance + 0.0001).toFixed(4)} 70 0.5 90 0`);
            await delay(1500);
        };
        const near = BLOCK_REACH - 0.2, far = BLOCK_REACH + 0.3;
        try {
            // Where the bot stands must be clear: a block left there has the server push the bot out of it,
            // nearer the target.
            await fill([-4, 70, -1], [2, 72, 1], 'air');
            await set(block, 'dirt');
            await standAt(near);
            const dug = await act('test:dig', () => bot.dig(bot.blockAt(new Vec3(...block))));
            assert.notEqual(dug.status, 'failed', dug.text);
            await waitFor(() => rawName(...block) === 'air', 4000, () => `the server kept the dirt: ${dug.text}`);

            await set(block, 'dirt');
            await standAt(far);
            const refused = await act('test:dig', () => bot.dig(bot.blockAt(new Vec3(...block))));
            assert.equal(refused.status, 'failed', refused.text);
            assert.ok(refused.text.includes(`it is ${far.toFixed(1)} blocks away and you can reach ${BLOCK_REACH}.`), refused.text);
            assert.equal(rawName(...block), 'dirt');
            return { dugAt: near, refused: refused.text.trim() };
        } finally {
            await set(block, 'air');
            await stage.clearEntities(); // the dirt it dug
            await tpTo(HOME, 0);
        }
    });

    await step('the chest in the sealed room is not found; once a doorway is opened it is, and the skill works', async () => {
        const dirt = count('dirt');
        const before = await act('test:chest', () => skills.putInChest(bot, 'dirt', 1));
        assert.match(before.text, /Could not find a chest( or barrel)? nearby/);
        assert.equal(count('dirt'), dirt);
        await fill([0, 70, 6], [0, 71, 6], 'air'); // a doorway facing the bot
        await delay(800);
        const after = await act('test:chest', () => skills.putInChest(bot, 'dirt', 1));
        assert.equal(after.status, 'ok', after.text);
        await waitFor(() => count('dirt') === dirt - 1, 3000, () => `the bot holds ${count('dirt')} dirt, not ${dirt - 1}: ${after.text}`);
        if (worldMemory) assert.match(getCommand('!recall', agent).perform(agent, 'chest'), /REMEMBERED chest/);
        return { text: after.text.trim() };
    });

    // CE's reflex to flee a hostile mob fires only when the bot could walk to it, so the zombie stands on the
    // platform itself: behind a wall, then in plain sight through a gap opened in it.
    await step('a zombie behind a wall triggers no reflex; once there is a gap to see it through, the bot backs away', async () => {
        await fill(...WALL, 'stone');
        await cmd('difficulty easy');
        await cmd('time set midnight'); // so it doesn't burn
        await tpTo([0, 70, -3], 180);
        const spot = new Vec3(...ZOMBIE).offset(0.5, 0, 0.5);
        await stage.summonStill('zombie', spot.x, spot.y, spot.z);
        await delay(1500);
        const zombies = () => Object.values(bot.entities).filter(e => e.name === 'zombie' && e.position.distanceTo(spot) < 3);
        assert.equal(zombies().length, 1, 'the raw bot knows about the zombie');
        const start = bot.entity.position.clone();
        await bot.modes.update();
        await delay(300);
        assert.equal(agent.actions.executing, false, 'no reflex fired');
        // It may well hear the zombie groan through the wall, and say so, but it must not list it as seen.
        const report = getCommand('!entities').perform(agent);
        assert.doesNotMatch(report, /entities: \d+ zombie/, report);
        await fill(...GAP, 'air');
        await faceToward(bot, spot.offset(0, 1, 0)); // looking through it
        await delay(800);
        assert.match(getCommand('!entities').perform(agent), /entities: 1 zombie/, 'now it is seen');
        assert.ok(zombies()[0].position.distanceTo(spot) < 1, 'the zombie stayed where it was put');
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
                const zombie = zombies()[0], p = bot.entity.position;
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
        await stage.clearEntities();
        await cmd('difficulty peaceful');
        await cmd('time set noon');
        await fill(...WALL, 'air');
        await tpTo(HOME, -90);
        return { reflex, moved: Number(moved.toFixed(1)), heardBeforeSeen: /heard: zombie/.test(report) };
    });

    await step('told to hit a pig four and a half blocks away once, the bot walks within reach and hits it', async () => {
        await tpTo(HOME, 90); // facing west
        await stage.summonStill('pig', -4, 70, 0.5);
        await delay(1200);
        const pig = world.getNearestEntityWhere(bot, e => e.name === 'pig', 16);
        assert.ok(pig, 'the pig is in view');
        const result = await act('test:hit', () => skills.attackEntity(bot, pig, false));
        assert.equal(result.status, 'ok', result.text);
        assert.doesNotMatch(result.text, /can't reach/);
        assert.ok(bot.entity.position.distanceTo(pig.position) < 3.5, 'it walked up to the pig');
        await stage.clearEntities();
        return { text: result.text.trim() };
    });

    await step('told to attack a pig it saw a few seconds ago, with its back to it now, the bot turns to where it was and kills it', async () => {
        const known = () => world.getNearestEntityWhere(bot, e => e.name === 'pig', 16);
        await tpTo(HOME, 90); // facing west
        await stage.summonStill('pig', -6, 70, 0.5);
        await delay(1200);
        assert.ok(known(), 'the pig is in view');
        // It has looked every way a moment ago, so there is nothing to look round for.
        await lookAround(bot, { since: Date.now() });
        await bot.look(-Math.PI / 2, 0);
        if (LIVE_VIEW === 'narrow') await waitFor(() => !known(), 8000, () => 'the pig never went out of view'); // all around, it stays in view
        const result = await act('test:attack', () => skills.attackNearest(bot, 'pig'));
        assert.equal(result.status, 'ok', result.text);
        await stage.clearEntities();
        await tpTo(HOME, 90);
        const none = await act('test:attack', () => skills.attackNearest(bot, 'sheep'));
        assert.match(none.text, /Could not find any sheep to attack\./, none.text);
        return { text: result.text.trim(), none: none.text.trim() };
    });

    await step('the combat plugin, swinging on its own timer, does not hit a zombie sealed behind a wall', async () => {
        await cmd('difficulty easy');
        await cmd('time set midnight');
        await tpTo(HOME, 90); // facing west
        await fill([-4, 70, -1], [-2, 72, 1], 'stone');  // a stone box west of the bot...
        await fill([-3, 70, 0], [-3, 71, 0], 'air');     // ...with room for one zombie, within reach but out of sight
        await stage.summonStill('zombie', -2.5, 70, 0.5);
        await delay(1200);
        const zombie = Object.values(bot.entities).find(e => e.name === 'zombie'); // the test may peek; the bot may not
        assert.ok(zombie, 'the raw bot knows about the zombie');
        let hurt = 0;
        const onHurt = entity => { if (entity === zombie) hurt++; };
        bot.on('entityHurt', onHurt);
        try {
            // As a reflex's fight leaves it: the plugin told to fight, and swinging whenever its timer says.
            bot.pvp.attack(zombie);
            await delay(4000);
            bot.pvp.stop();
            const throughWall = hurt;
            // With the wall in front of it gone, the same fight lands its hits.
            await fill([-2, 70, 0], [-2, 71, 0], 'air');
            await delay(800);
            bot.pvp.attack(zombie);
            await waitFor(() => hurt > 0, 6000, () => 'in plain view, the plugin never hit the zombie');
            bot.pvp.stop();
            assert.equal(throughWall, 0, `the zombie was hit ${throughWall} times through the wall`);
            return { throughWall, inView: hurt };
        } finally {
            bot.pvp.stop();
            bot.off('entityHurt', onHurt);
            await stage.clearEntities();
            await fill([-4, 70, -1], [-2, 72, 1], 'air');
            await cmd('difficulty peaceful');
            await cmd('time set noon');
            await stage.giveEffect(NAME, 'instant_health', 1, 5);
        }
    });

    await step('generated code, run by the fair-play code runner, finds only the diamond the bot has seen', async () => {
        await tpTo(HOME, -90);
        await set(IN_VIEW, 'diamond_ore'); // one on the lump's face, in plain view
        await faceToward(bot, new Vec3(...IN_VIEW).offset(0.5, 0.5, 0.5));
        await delay(800);
        const { runner } = handle.codeRunner();
        const found = await runner.compile(`(async bot => {
            const all = bot.findBlocks({ matching: block => block.name === 'diamond_ore', maxDistance: 16, count: 10 });
            const buried = bot.blockAt(new Vec3(${BURIED[0].join(', ')}));
            return { all: all.map(p => [p.x, p.y, p.z]), buried: buried ? buried.name : null };
        })`).main();
        assert.deepEqual(found.all, [IN_VIEW], JSON.stringify(found));
        assert.equal(found.buried, null);
        return found;
    });

    await step('made an operator, or put in creative, the bot refuses to act until that is undone', async () => {
        await cmd(`op ${NAME}`);
        await waitFor(() => handle.violation, 5000, () => 'the bot never noticed it was made an operator');
        assert.match(handle.violation, /operator/);
        const refused = await act('test:anything', async () => { throw new Error('this must not run'); });
        assert.equal(refused.status, 'blocked');
        assert.match(refused.text, /operator/);
        await cmd(`deop ${NAME}`);
        await waitFor(() => !handle.violation, 5000, () => `the violation never cleared: ${handle.violation}`);
        await cmd(`gamemode creative ${NAME}`);
        await waitFor(() => handle.violation, 5000, () => 'the bot never noticed creative mode');
        assert.match(handle.violation, /creative/);
        await cmd(`gamemode survival ${NAME}`);
        await waitFor(() => !handle.violation, 5000, () => `the violation never cleared: ${handle.violation}`);
    });

    await step('after all of that, the bot sent no command', () => {
        stage.sentNoCommand(bot);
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
    await stage.stop();
    process.exit(process.exitCode ?? 0);
}
