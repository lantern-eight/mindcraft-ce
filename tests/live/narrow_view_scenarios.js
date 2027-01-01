// SPDX-License-Identifier: CC0-1.0
// Live scenarios for a narrowed field of view (no model calls, free to run).
//   node tests/live/narrow_view_scenarios.js [--edition=java|bedrock] [--port=55924] [--only=<regex>]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// The bot sees through a player's screen: `fov_degrees` 70, the game's own default, about 102 degrees
// across. What is behind it is unknown, to perception and to world memory alike, until it turns. Asked to
// dig, open or build against a block behind it, it turns to the block first, as a player does, and is
// still refused one behind a wall. Turning round toward an enderman never stares at its eyes. The test
// peeks at the real world to check; the bot never may.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { storeOf } from '../../src/agent/memory/handle.js';
import { tempDir } from '../helpers/temp_dir.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const port = Number(arg('port') || 55924);
const ONLY = arg('only');
const NAME = 'Narrow';
const results = [];
const step = async (name, fn) => {
    if (ONLY && !new RegExp(ONLY).test(name)) return;
    const started = Date.now();
    const details = await fn();
    const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
    results.push(result);
    console.log(JSON.stringify(result));
};
const NORTH = 0, SOUTH = Math.PI; // mineflayer's yaw: 0 faces north (-z)

const stage = await openStage({ port });
let bot;
try {
    setSettings({ ...rootSettings, ...stage.settings,
        fair_play: 'custom', fair_play_custom: { fov_degrees: 70 }, world_memory: true });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { guardGaze, stares } = await import('../../src/agent/reflexes/gaze.js');
    const { attach } = await import('../helpers/attach.js');
    const { editionOf } = await import('../../src/agent/edition/index.js');
    const world = await import('../../src/agent/library/world.js');
    const skills = await import('../../src/agent/library/skills.js');
    const { getCommand } = await import('../../src/agent/commands/index.js');
    const { looksOf } = await import('../../src/agent/perception/look_around.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    const cmd = stage.cmd;
    const edition = editionOf(bot.registry);

    // The parts of a CE agent that fair play uses, without a model behind them. The modes are set up but
    // never run, so nothing turns the bot's head but the scenes themselves.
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
    initModes(agent);
    const handle = fairPlayAsAtStart(agent, { memoryDir: tempDir('narrow-view-memory-') });
    assert.ok(handle, 'fair play installed');
    attach(bot, guardGaze);
    const act = (label, fn) => agent.actions.runAction(label, fn, { timeout: 3 });
    const at = (x, y, z) => new Vec3(x, y, z);
    const rawName = (x, y, z) => bot.blockAt(at(x, y, z))?.name; // the test may peek; the bot may not
    const raw = name => Object.values(bot.entities).filter(e => e.name === name);
    const sees = pos => handle.perception.blockAt(pos)?.name ?? null;
    const remembers = (x, y, z) => storeOf(agent).cells.read(x, y, z);
    const knowsMob = name => world.getNearbyEntities(bot, 24).some(e => e.name === name);

    // A stone floor with its top at y 69 and open air above, the bot in the middle facing north. Each scene
    // starts from this.
    async function reset() {
        await cmd('kill @e[type=!player]');
        await cmd('fill -14 60 -14 14 69 14 stone');
        await cmd('fill -14 70 -14 14 90 14 air');
        await cmd(`clear ${NAME}`);
        await cmd(`tp ${NAME} 0.5 70 0.5 180 0`); // the game's yaw 180 faces north
        await delay(1500);
        await bot.look(NORTH, 0, true);
    }
    await stage.freezeDay();
    await stage.noSpawning();
    await waitFor(() => handle.wiring && handle.wiring.status !== 'skipped', 12000, () => `the wiring check said: ${handle.wiring?.reason}`);
    assert.equal(handle.wiring.status, 'ok', handle.wiring.reason);

    await step('a control: an ore, a chest and a pig behind the bot are unknown, to perception and memory, until it turns', async () => {
        await reset();
        await cmd('setblock 0 70 6 diamond_ore');
        await cmd('setblock 3 70 5 chest');
        await cmd('setblock 0 70 -6 gold_ore'); // in front, as a check that it does see
        await stage.summonStill('pig', -2.5, 70, 7.5);
        await waitFor(() => raw('pig').length === 1 && rawName(0, 70, 6) === 'diamond_ore', 5000);
        await delay(1500); // a few of the recorder's looks
        assert.equal(sees(at(0, 70, -6)), 'gold_ore', 'the ore in front');
        assert.equal(remembers(0, 70, -6), 'gold_ore');
        assert.equal(sees(at(0, 70, 6)), null, 'the ore behind');
        assert.equal(remembers(0, 70, 6), null, 'memory did not record it either');
        assert.equal(storeOf(agent).things.get(3, 70, 5), null, 'nor the chest');
        assert.equal(knowsMob('pig'), false, 'nor the pig');

        await bot.look(SOUTH, -0.2, true);
        await delay(1000);
        assert.equal(sees(at(0, 70, 6)), 'diamond_ore');
        assert.equal(remembers(0, 70, 6), 'diamond_ore', 'remembered once seen');
        assert.equal(storeOf(agent).things.get(3, 70, 5)?.name, 'chest');
        assert.equal(knowsMob('pig'), true);

        await bot.look(NORTH, 0, true);
        await delay(4000); // longer than a mob that slips out of view is kept
        assert.equal(sees(at(0, 70, 6)), 'diamond_ore', 'out of view again: answered from memory');
        assert.equal(knowsMob('pig'), false, 'the pig is forgotten once out of view');
    });

    await step('acting behind: the bot turns to dig, open and build against a block behind it, and succeeds', async () => {
        await reset();
        await cmd('setblock 0 70 2 dirt');
        await cmd('setblock 2 70 1 chest');
        await cmd('setblock -2 70 2 stone');
        await cmd(`give ${NAME} iron_shovel`);
        await cmd(`give ${NAME} oak_planks 4`);
        await waitFor(() => rawName(0, 70, 2) === 'dirt' && rawName(-2, 70, 2) === 'stone', 5000);
        await delay(500);
        assert.equal(handle.perception.seesCell(at(0, 70, 2)), false, 'the dirt is behind');

        const dug = await act('test:dig', () => bot.dig(bot.blockAt(at(0, 70, 2))));
        assert.equal(dug.status, 'ok', dug.text);
        await waitFor(() => rawName(0, 70, 2) === 'air', 5000, () => 'the dirt was not dug');
        const yawAfterDig = bot.entity.yaw;

        await bot.look(NORTH, 0, true);
        const opened = await act('test:open', async () => { const window = await bot.openContainer(bot.blockAt(at(2, 70, 1))); bot.closeWindow(window); });
        assert.equal(opened.status, 'ok', opened.text);

        await bot.look(NORTH, 0, true);
        const placed = await act('test:place', async () => {
            await bot.equip(bot.inventory.items().find(item => item.name === 'oak_planks'), 'hand');
            await bot.placeBlock(bot.blockAt(at(-2, 70, 2)), new Vec3(0, 1, 0));
        });
        assert.equal(placed.status, 'ok', placed.text);
        await waitFor(() => rawName(-2, 71, 2) === 'oak_planks', 5000, () => 'nothing was placed');
        return { yawAfterDigDeg: Number((yawAfterDig * 180 / Math.PI).toFixed(1)) };
    });

    await step('acting behind a wall: the bot turns, sees the wall, and is refused as before', async () => {
        await reset();
        await cmd('fill -2 70 2 2 72 2 stone');
        await cmd('setblock 0 70 3 chest');
        await waitFor(() => rawName(0, 70, 3) === 'chest', 5000);
        await delay(500);
        const result = await act('test:open', () => bot.openContainer(bot.blockAt(at(0, 70, 3))));
        assert.notEqual(result.status, 'ok', result.text);
        assert.match(result.text, /can't see the block at 0, 70, 3/);
        assert.ok(Math.cos(bot.entity.yaw - SOUTH) > 0.9, 'it turned to look');
        return { text: result.text.trim() };
    });

    await step('told to hit a pig behind it once, the bot turns and hits it, and swings at nothing where a pig no longer is', async () => {
        const told = {};
        for (const stays of [true, false]) {
            await reset();
            await cmd('fill 8 62 8 8 63 8 air'); // a hole under the floor, out of view from everywhere
            await stage.summonStill('pig', 0.5, 70, 3);
            await waitFor(() => raw('pig').length === 1, 5000);
            const [pig] = raw('pig');
            await bot.look(SOUTH, -0.2, true);
            await waitFor(() => knowsMob('pig'), 5000, () => 'the pig was never seen');
            await bot.look(NORTH, 0, true);
            const known = world.getNearbyEntities(bot, 24).find(e => e.name === 'pig');
            assert.ok(known && known !== pig, 'known by where it was last seen');
            if (!stays) await cmd('tp @e[type=pig] 8.5 62 8.5');
            let hurt = 0;
            const onHurt = entity => { if (entity.id === pig.id) hurt++; };
            bot.on('entityHurt', onHurt);
            try {
                const result = await act('test:hit', () => skills.attackEntity(bot, known, false));
                await delay(700);
                told[stays ? 'stayed' : 'left'] = result.text.trim();
                assert.equal(hurt, stays ? 1 : 0, result.text);
                if (!stays) assert.match(result.text, /Lost sight of pig before it could be hit/);
            } finally { bot.off('entityHurt', onHurt); }
        }
        return told;
    });

    await step('a search with nothing in view looks round first, and finds the log behind the bot', async () => {
        await reset();
        // Somewhere the bot has not looked round from lately: the scenes before turned it every way at the middle.
        await cmd(`tp ${NAME} 8.5 70 -6.5 180 0`);
        await cmd('setblock 8 70 1 oak_log');
        await cmd(`give ${NAME} iron_axe`);
        await waitFor(() => rawName(8, 70, 1) === 'oak_log', 5000);
        await delay(1500);
        await bot.look(NORTH, 0, true);
        // It may have come into the world right here facing south, and a way looked at just now is not looked at again.
        await waitFor(() => looksOf(bot).unseen().length >= 5, 20000, () => `it has looked south from here: ${looksOf(bot).unseen()}`);
        assert.equal(sees(at(8, 70, 1)), null, 'behind the bot');
        const result = await act('test:collect', () => skills.collectBlock(bot, 'oak_log', 1));
        assert.equal(result.status, 'ok', result.text);
        await waitFor(() => rawName(8, 70, 1) === 'air', 5000, () => `the log is still there: ${result.text}`);
        return { text: result.text.trim().split('\n').slice(-1)[0] };
    });

    await step('!lookAround turns the bot round, and what was behind it is known after', async () => {
        await reset();
        await cmd('setblock 2 70 6 gold_block');
        await cmd('setblock -3 70 5 chest');
        await cmd('setblock 1 70 -5 crafting_table'); // in front of it all along
        await stage.summonStill('pig', 5.5, 70, 7.5);
        await waitFor(() => rawName(2, 70, 6) === 'gold_block' && rawName(-3, 70, 5) === 'chest' && rawName(1, 70, -5) === 'crafting_table', 5000);
        await delay(2000);
        assert.equal(sees(at(2, 70, 6)), null);
        const said = String(await getCommand('!lookAround', agent).perform(agent));
        assert.match(said, /Looked around\.\nAbout: .*1 pig [89] blocks south-east/);
        assert.match(said, /Standing there: 1 crafting_table 5 blocks north, 1 chest 6 blocks south-west/);
        assert.equal(remembers(2, 70, 6), 'gold_block', 'world memory saw it as the bot turned');
        // Down on the world's own ground there is land to every side.
        await cmd(`tp ${NAME} 40.5 ${GROUND_Y} 0.5 180 0`);
        await delay(2500);
        const below = String(await getCommand('!lookAround', agent).perform(agent));
        assert.match(below, /\nLand: north open land.*; east open land.*; south open land.*; west open land/);
        return { said, below };
    });

    // In the open a look is over in a moment. Among leaves, each of them seen through to the next, it takes far longer.
    for (const where of ['in the open', 'in a clearing']) await step(`!lookAround ${where}, beside water that spreads and blocks that keep changing, takes about as long as a quiet one`, async () => {
        await reset();
        if (where === 'in a clearing') {
            await cmd('fill -14 70 -14 14 76 14 oak_leaves');
            await cmd('fill -5 70 -5 5 76 5 air');
        }
        await delay(3000);
        let changes = 0;
        const onChange = () => { changes++; };
        const timed = async () => {
            changes = 0;
            bot.on('blockUpdate', onChange);
            const began = Date.now();
            try { assert.match(String(await getCommand('!lookAround', agent).perform(agent)), /^Looked around\./); } finally { bot.off('blockUpdate', onChange); }
            return { ms: Date.now() - began, changes };
        };
        const quiet = await timed();
        const source = stage.edition === 'bedrock' ? 'flowing_water' : 'water'; // what spreads from a console's hand
        await cmd(`setblock 4 72 -4 ${source}`, 0); // comes down and spreads over the floor
        const water = await timed();
        await cmd('setblock 4 72 -4 air', 0); // and drains away
        const drains = await timed();
        let working = true;
        const others = [-4, -3, -2, 2, 3].map(async x => { for (let n = 0; working; n++) await cmd(`setblock ${x} 70 -4 ${n % 2 ? 'air' : 'stone'}`); });
        const busy = await timed();
        working = false;
        await Promise.all(others);
        const told = JSON.stringify({ quiet, water, drains, busy });
        assert.ok(water.changes > 5 && busy.changes > 5, `the scene: ${told}`);
        for (const { ms } of [water, drains, busy]) assert.ok(ms < quiet.ms * 2 + 2000, told);
        return { quiet, water, drains, busy };
    });

    await step('an enderman behind the bot: turning round toward its eyes never stares, and it never turns on the bot', async () => {
        await reset();
        // On the world's own ground, not the floor in the sky the other scenes use: an enderman a console can't
        // root to the spot goes where it likes, a few dozen blocks at a time, and comes down on whatever ground
        // lies under the place it picked. On the flat ground that is always in view of the bot.
        await cmd(`tp ${NAME} 0.5 ${GROUND_Y} 0.5 180 0`);
        await delay(1500);
        await bot.look(NORTH, 0, true);
        await cmd('difficulty normal'); // peaceful takes every enderman away
        await stage.giveEffect(NAME, 'resistance', 60, 4);
        await cmd('time set midnight');
        // An enderman on the ground, twelve blocks behind the bot. Called again, it takes the place of one that
        // has gone too far off.
        const NEAR = 40;
        let enderman = null;
        const near = e => e.isValid !== false && Math.abs(e.position.y - GROUND_Y) < 2 && e.position.distanceTo(bot.entity.position) < NEAR;
        const summon = async () => {
            await cmd('kill @e[type=enderman]');
            await delay(300);
            await stage.summonStill('enderman', 0.5, GROUND_Y, 12.5, { wits: true });
            const onGround = () => raw('enderman').find(near);
            await waitFor(onGround, 5000, () => `no enderman near on the ground after the summon: endermen at [${raw('enderman').map(e => e.position.floored()).join('; ')}]`);
            enderman = onGround();
        };
        await summon();
        const creepy = bot.registry.entitiesByName.enderman.metadataKeys?.indexOf('creepy') ?? -1;
        const angry = () => (creepy >= 0 && enderman.metadata[creepy] === true) || edition.isAggressive(bot.registry, enderman);
        const eyes = () => enderman.position.offset(0, 2.55, 0);
        const inClearLine = () => handle.perception.entitiesInSightAnyWay(64, e => e.name === 'enderman').length > 0;
        // The yaw that faces straight away from where the enderman stands now.
        const awayFrom = spot => Math.atan2(spot.x - bot.entity.position.x, spot.z - bot.entity.position.z);
        const stoodAt = enderman.position.clone();
        await bot.look(awayFrom(stoodAt), 0, true);
        await delay(4000); // anything seen while setting up is forgotten
        if (enderman.position.distanceTo(stoodAt) < 0.5) assert.equal(knowsMob('enderman'), false, 'behind the bot, so out of view');
        // A turn counts when the enderman stood where it was all through it, in a clear line from the bot's eye:
        // one that went elsewhere meanwhile, or behind something, was not looked in the eye. One that has gone
        // too far off has another put in its place.
        let turns = 0, lowered = 0, passedOver = 0;
        const misses = [];  // the turns passed over, and why, for the message when too few counted
        const started = Date.now();
        while (Date.now() - started < 8000 || (turns < 2 && Date.now() - started < 60000)) {
            const from = enderman.position.clone();
            await bot.look(awayFrom(from), 0, true); // face away
            await delay(300);                        // past the guard's 250 ms between asks
            await bot.lookAt(eyes(), true);          // and turn round straight at its eyes
            const moved = enderman.position.distanceTo(from), seen = inClearLine();
            if (moved > 0.5 || !seen) {
                passedOver++;
                misses.push({ moved: Math.round(moved * 10) / 10, seen, at: enderman.position.floored(), valid: enderman.isValid });
                if (!near(enderman)) await summon();
                continue;
            }
            turns++;
            const eye = bot.entity.position.offset(0, 1.62, 0);
            const said = () => JSON.stringify({ turn: turns, bot: bot.entity.position, yaw: bot.entity.yaw, pitch: bot.entity.pitch, enderman: enderman.position });
            assert.equal(stares(eye, bot.entity.yaw, bot.entity.pitch, [eyes()]), false, `the turn stared: ${said()}`);
            if (bot.entity.pitch < Math.atan2(eyes().y - eye.y, Math.hypot(eyes().x - eye.x, eyes().z - eye.z)) - 0.01) lowered++;
            await delay(300);
            assert.equal(angry(), false, 'it turned on the bot');
        }
        assert.ok(turns >= 2, `the bot turned toward the enderman's eyes with it in a clear line (${turns} turns, ${passedOver} passed over: ${JSON.stringify(misses.slice(-6))})`);
        await cmd('kill @e[type=enderman]');
        await cmd('difficulty peaceful');
        await cmd('time set noon');
        return { turns, lowered, passedOver };
    });

    console.log(JSON.stringify({ status: 'passed', steps: results.length }));
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: results.length }));
    process.exitCode = 1;
} finally {
    bot?.quit();
    await stage.stop();
}
