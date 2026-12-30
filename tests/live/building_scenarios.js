// SPDX-License-Identifier: CC0-1.0
// Building from a plan, on a real server of either edition (no model calls, free to run).
//   node tests/live/building_scenarios.js [--edition=java|bedrock] [--port=55956] [--only=<regex>] [--view=all]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// A bot in survival writes a plan down and builds it with what is in its bag, with fair play, world memory and good
// neighbor's rules on, as an agent starts. The test reads the server's blocks to check what stands there.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { traceOf } from './trace.js';
import { failedStep, repeated } from '../helpers/step_repeat.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { asSchem } from '../helpers/schematic_files.js';
import { tempDir } from '../helpers/temp_dir.js';
import { turnOf } from '../helpers/turn.js';
import { cellsOf, readParts } from '../../src/agent/build_plans/plan.js';

const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || 55956);
const NAME = 'Mason';
const results = [];
const ONLY = process.argv.find(a => a.startsWith('--only='))?.split('=')[1];
const step = async (name, fn) => {
    if (ONLY && !new RegExp(ONLY).test(name)) return;
    const started = Date.now();
    const details = await repeated(fn, { trace }).catch(error => failedStep(name, error));
    const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
    results.push(result);
    console.log(JSON.stringify(result));
};

const G = GROUND_Y;
const stage = await openStage({ port });
let bot, trace;
try {
    const config = { ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true, build_plans: true };
    setSettings(config);
    const { initBot } = await import('../../src/utils/mcdata.js');
    const mc = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { installGoodNeighbor } = await import('../../src/agent/neighbor/install.js');
    const { installBuildPlans } = await import('../../src/agent/build_plans/install.js');
    const { buildPlan, buildPlans, planBuilding, planSchematic, saveBuilding } = await import('../../src/agent/build_plans/commands.js');
    const { tidy } = await import('../../src/agent/build_plans/schematic.js');
    const { editionOf } = await import('../../src/agent/edition/index.js');
    const skills = await import('../../src/agent/library/skills.js');
    const cmd = stage.cmd;

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    trace = traceOf(bot);
    // The parts of a CE agent that skills, reflexes and fair play use, without a model behind them.
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [],
        prompter: { profile: {}, getInitModes: () => ({}) },
        openChat: () => {}, handleMessage: turnOf((source, run) => Promise.resolve(typeof run === 'function' ? run() : undefined)),
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    const handle = fairPlayAsAtStart(agent, { memoryDir: tempDir('building-memory-') });
    assert.ok(handle, 'fair play installed');
    assert.ok(installGoodNeighbor(agent, { config, areasDir: tempDir('building-areas-') }), 'good neighbor installed');
    const schematicDir = tempDir('building-schematics-');
    const { book, shelf } = installBuildPlans(agent, { config, planDir: tempDir('building-plans-'), schematicDir });
    await stage.freezeDay();
    await waitFor(() => handle.wiring && handle.wiring.status !== 'skipped', 12000, () => `the wiring check said: ${handle.wiring?.reason}`);

    const act = (label, fn) => agent.actions.runAction(label, fn, { timeout: 10 });
    const raw = ({ x, y, z }) => bot.blockAt(new Vec3(x, y, z)); // the test may peek; the bot may not
    const give = async (item, count) => {
        item = mc.blockToPlace(bot.registry, item)?.item ?? item; // plans may use Java's names, a console only its own
        const have = () => bot.inventory.items().filter(i => i.name === item).reduce((n, i) => n + i.count, 0), before = have();
        await cmd(`give ${NAME} ${item} ${count}`);
        await waitFor(() => have() >= before + count, 5000, () => `the bot was not given its ${count} ${item}`);
    };

    // Level grass, open sky, the bot at the middle with nothing but tools.
    async function reset() {
        bot.pathfinder.setGoal(null);
        bot.clearControlStates();
        await cmd(`fill -16 ${G} -16 16 ${G + 14} 16 air`);
        await cmd(`fill -16 ${G - 1} -16 16 ${G - 1} 16 grass_block`);
        await cmd(`fill -16 ${G - 3} -16 16 ${G - 2} 16 dirt`);
        await stage.clearEntities();
        await cmd('difficulty peaceful');
        await cmd(`clear ${NAME}`);
        await cmd(`tp ${NAME} 0.5 ${G} 0.5 0 0`);
        for (const tool of ['iron_pickaxe', 'iron_axe', 'iron_shovel']) await give(tool, 1);
        await delay(1500);
    }
    /** What of a plan isn't there, by the server's blocks. */
    const wrong = (parts, corner) => cellsOf(readParts(parts).parts, corner).cells.filter(cell => {
        const block = raw(cell), states = editionOf(bot.registry).builderProps(block);
        if (cell.name === 'air') return !mc.isAir(block.name) && !(cell.half && skills.placementMatches(block.name, mc.blockToPlace(bot.registry, cell.half).block));
        return !skills.placementMatches(block.name, mc.blockToPlace(bot.registry, cell.name).block)
            || Object.entries(cell.states).some(([key, value]) => String(states[key]) !== value);
    }).map(cell => `${cell.name} at ${cell.x},${cell.y},${cell.z} is ${raw(cell).name}`);
    /** Blocks above the ground that the plan doesn't have: what the bot climbed on and left. */
    const strays = (parts, corner) => {
        const planned = new Set(cellsOf(readParts(parts).parts, corner).cells.map(({ x, y, z }) => `${x},${y},${z}`)), found = [];
        for (let x = -12; x <= 14; x++) for (let y = G; y <= G + 8; y++) for (let z = -12; z <= 14; z++)
            if (!planned.has(`${x},${y},${z}`) && !mc.isAir(raw({ x, y, z }).name)) found.push(`${raw({ x, y, z }).name} ${x},${y},${z}`);
        return found.filter(each => !/_door|bed /.test(each));
    };
    /** Calls the build over and over, as the model is told to, until it says it is finished or gets nowhere. */
    async function build(name, most = 5) {
        const said = [];
        for (let call = 0; call < most; call++) {
            const result = await act('test:build', () => buildPlan(bot, book, name));
            said.push(result.text ?? result.message);
            if (result.status === 'ok' || result.status === 'failed') return { result, said };
        }
        return { result: null, said };
    }

    const HUT = 'cobblestone 0 0 0 to 4 0 4; oak_planks 0 1 0 to 4 3 4 walls; oak_log[axis=y] 0 1 0 to 0 3 0; oak_log[axis=y] 4 1 0 to 4 3 0; oak_log[axis=y] 0 1 4 to 0 3 4; oak_log[axis=y] 4 1 4 to 4 3 4; '
        + 'oak_slab[type=bottom] 0 4 0 to 4 4 4; oak_door[facing=north] 2 1 4; glass 0 2 2; glass 4 2 2; torch 1 1 1';

    await step('a hut is built from its plan, floor to roof, with its door', async () => {
        await reset();
        const corner = { x: 4, y: G - 1, z: 2 };
        for (const [item, count] of [['cobblestone', 25], ['oak_planks', 40], ['oak_log', 12], ['oak_slab', 25], ['oak_door', 1], ['glass', 2], ['torch', 1], ['dirt', 16]]) await give(item, count);
        const planned = planBuilding(bot, book, 'hut', corner.x, corner.y, corner.z, HUT);
        assert.equal(planned.status, 'ok', planned.text);
        assert.doesNotMatch(planned.text, /short of|hold up/, planned.text);
        const { result, said } = await build('hut');
        assert.deepEqual(wrong(HUT, corner), [], said.join(' / '));
        assert.equal(result?.status, 'ok', said.join(' / '));
        assert.deepEqual(strays(HUT, corner), [], `what the bot climbed on is gone: ${said.join(' / ')}`);
        // It isn't shut in: it can walk off.
        const away = await act('test:walk', () => skills.goToPosition(bot, -6, G, -6, 1));
        assert.ok(bot.entity.position.distanceTo(new Vec3(-5.5, G, -5.5)) < 3, `the bot is at ${bot.entity.position}: ${away.message}`);
        assert.deepEqual(wrong(HUT, corner), [], 'the hut stands after the walk');
        return { planned: planned.text, said };
    });

    await step('short of planks it says so, goes on with more, and mends a hole', async () => {
        await reset();
        const wall = 'oak_planks 0 0 0 to 7 2 0', corner = { x: -4, y: G, z: 5 };
        await give('oak_planks', 10);
        assert.match(planBuilding(bot, book, 'wall', corner.x, corner.y, corner.z, wall).text, /short of 14 oak_planks/);
        const first = await act('test:build', () => buildPlan(bot, book, 'wall'));
        assert.equal(first.status, 'partial', first.message);
        assert.match(first.text ?? first.message, /10 of the 24 blocks .* are in place\. You are short of 14 oak_planks/);
        await give('oak_planks', 24);
        await give('dirt', 16); // the third layer is out of reach from the ground
        const { said } = await build('wall');
        assert.deepEqual(wrong(wall, corner), [], said.join(' / '));
        await cmd(`fill -2 ${G} 5 -1 ${G + 1} 5 air`);
        await delay(800);
        const { said: mended } = await build('wall');
        assert.deepEqual(wrong(wall, corner), [], mended.join(' / '));
        assert.match(mended.at(-1), /Placed 4 just now/, mended.join(' / '));
        assert.deepEqual(strays(wall, corner), [], `what the bot climbed on is gone: ${[...said, ...mended].join(' / ')}`);
        return { said, mended, list: buildPlans(bot, book) };
    });

    await step('a room cut into a bank: what stands in the way is dug out first', async () => {
        await reset();
        // A bank the bot didn't see made: what it sees put up is someone's build, and stays.
        const X = 90;
        await cmd(`fill ${X - 4} ${G} 4 ${X + 6} ${G + 3} 12 dirt`);
        await cmd(`tp ${NAME} ${X + 0.5} ${G} 0.5 0 0`);
        await delay(1500);
        const room = 'cobblestone 0 0 0 to 4 3 4 shell; air 1 1 1 to 3 2 3; air 2 1 0 to 2 2 0', corner = { x: X - 1, y: G - 1, z: 4 };
        await give('cobblestone', 128);
        const planned = planBuilding(bot, book, 'den', corner.x, corner.y, corner.z, room);
        const { said } = await build('den');
        assert.deepEqual(wrong(room, corner), [], said.join(' / '));
        return { planned: planned.text, said };
    });

    await step('what the bot put down itself is no obstacle: a torch where the floor goes, and a wall of an older plan', async () => {
        await reset();
        const corner = { x: 4, y: G, z: 2 }, was = 'oak_planks 0 0 0 to 4 0 0', now = 'cobblestone 0 0 0 to 4 0 4';
        for (const [item, count] of [['oak_planks', 5], ['cobblestone', 30], ['torch', 1]]) await give(item, count);
        planBuilding(bot, book, 'floor', corner.x, corner.y, corner.z, was);
        await build('floor');
        await act('test:torch', () => skills.placeBlock(bot, 'torch', corner.x + 1, corner.y, corner.z + 2));
        const planned = planBuilding(bot, book, 'floor', corner.x, corner.y, corner.z, now);
        const { said } = await build('floor');
        assert.deepEqual(wrong(now, corner), [], said.join(' / '));
        return { planned: planned.text, said };
    });

    await step('a floor is changed for another under what stands on it: a torch and a chest', async () => {
        await reset();
        const corner = { x: 4, y: G, z: 2 }, on = 'torch 1 1 1; chest[facing=west] 3 1 3';
        for (const [item, count] of [['oak_planks', 25], ['spruce_planks', 25], ['torch', 1], ['chest', 1], ['dirt', 16]]) await give(item, count);
        planBuilding(bot, book, 'room', corner.x, corner.y, corner.z, `oak_planks 0 0 0 to 4 0 4; ${on}`);
        const first = await build('room');
        assert.equal(first.result?.status, 'ok', first.said.join(' / '));
        const now = `spruce_planks 0 0 0 to 4 0 4; ${on}`, planned = planBuilding(bot, book, 'room', corner.x, corner.y, corner.z, now);
        const { said } = await build('room');
        assert.deepEqual(wrong(now, corner), [], said.join(' / '));
        return { planned: planned.text, said };
    });

    // A hillside that rises two blocks every four to the east. The bot stands on the third step, at HILL.
    const HILL = G + 3;
    const slope = async X => {
        await cmd(`fill ${X - 12} ${G - 1} -4 ${X + 12} ${G + 14} 16 air`);
        for (let step = 0; step < 6; step++) await cmd(`fill ${X - 12 + 4 * step} ${G - 2} -4 ${X - 9 + 4 * step} ${HILL - 5 + 2 * step} 16 dirt`);
        await cmd(`tp ${NAME} ${X - 2.5} ${HILL} 1.5 0 0`);
        await delay(1500);
    };
    await step('a hut on a slope: the ground is dug out of it on one side, and filled under it on the other', async () => {
        await reset();
        const X = 130, corner = { x: X - 7, y: HILL - 1, z: 5 }, hut = 'cobblestone 0 0 0 to 7 0 4; oak_planks 0 1 0 to 7 3 4 walls; oak_slab[type=bottom] 0 4 0 to 7 4 4; air 0 1 2 to 0 2 2';
        await slope(X);
        for (const [item, count] of [['cobblestone', 128], ['oak_planks', 80], ['oak_slab', 40], ['dirt', 32]]) await give(item, count);
        const bare = planBuilding(bot, book, 'hill', corner.x, corner.y, corner.z, hut);
        assert.match(bare.text, /falls away under it: \d+ of the blocks/);
        const planned = planBuilding(bot, book, 'hill', corner.x, corner.y, corner.z, `${hut}; cobblestone foundation`);
        const { said } = await build('hill', 8);
        assert.deepEqual(wrong(hut, corner), [], said.join(' / '));
        for (let x = 0; x <= 7; x++) for (let z = 0; z <= 4; z++) {
            assert.ok(!mc.isAir(raw({ x: corner.x + x, y: corner.y - 1, z: corner.z + z }).name), `nothing is under the floor at ${x}, ${z}: ${said.join(' / ')}`);
            if (x % 7 && z % 4) for (const y of [1, 2, 3]) assert.ok(mc.isAir(raw({ x: corner.x + x, y: corner.y + y, z: corner.z + z }).name), `the room is open at ${x}, ${y}, ${z}: ${said.join(' / ')}`);
        }
        return { planned: planned.text, said };
    });

    await step('a tower goes up from the inside, higher than the bot can reach', async () => {
        await reset();
        const corner = { x: 4, y: G, z: 2 }, tower = 'cobblestone 0 0 0 to 4 8 4 walls; oak_planks 0 9 0 to 4 9 4; air 2 0 0 to 2 1 0';
        for (const [item, count] of [['cobblestone', 160], ['oak_planks', 30], ['dirt', 48]]) await give(item, count);
        planBuilding(bot, book, 'tower', corner.x, corner.y, corner.z, tower);
        const { said } = await build('tower', 6);
        assert.deepEqual(wrong(tower, corner), [], said.join(' / '));
        return { said };
    });

    await step('a house somebody saved is built from its file, turned so that its door is where it was asked for', async () => {
        await reset();
        const corner = { x: 4, y: G, z: 1 };
        for (const [item, count] of [['cobblestone', 16], ['spruce_planks', 40], ['spruce_log', 12], ['spruce_door', 1], ['glass', 2], ['spruce_stairs', 5], ['dirt', 32]]) await give(item, count);
        await writeFile(path.join(schematicDir, 'shed.schem'), asSchem(cellsOf(readParts('cobblestone 0 0 0 to 4 0 2; oak_planks 0 1 0 to 4 2 2 walls; oak_log[axis=y] 0 1 0 to 0 2 0; oak_log[axis=y] 4 1 0 to 4 2 0; '
            + 'oak_log[axis=y] 0 1 2 to 0 2 2; oak_log[axis=y] 4 1 2 to 4 2 2; glass 0 2 1; glass 4 2 1; oak_stairs[facing=south,half=bottom] 0 3 0 to 4 3 0; oak_door[facing=north] 2 1 2').parts, { x: 0, y: 0, z: 0 }).cells));
        const planned = await planSchematic(bot, book, shelf, 'my shed', 'shed', corner.x, corner.y, corner.z, { door: 'west', materials: 'oak=spruce' });
        assert.equal(planned.status, 'ok', planned.text);
        assert.match(planned.text, /3 x 5 and 4 high/);
        assert.match(planned.text, /front door is on the west side/);
        const { said } = await build('my shed');
        assert.deepEqual(wrong(book.find('my shed').parts, corner), [], said.join(' / '));
        assert.match(raw({ x: corner.x, y: corner.y + 1, z: corner.z + 2 }).name, /spruce_door/);
        return { planned: planned.text, said };
    });

    await step('a house that stands there is looked over, saved and mended', async () => {
        await reset();
        // Two rooms with a doorway between them, a roof of stairs, a fence leading off, a hill at its back and a tree at its side.
        // It goes up where the bot has never looked: what it saw turn up it would take for somebody's, the hill too.
        const corner = { x: 196, y: G, z: 205 }, house = 'cobblestone 0 0 0 to 8 0 5; oak_planks 0 1 0 to 8 3 5 walls; oak_planks 4 1 1 to 4 3 4; air 4 1 2 to 4 2 2; oak_log[axis=y] 0 1 0 to 0 3 0; oak_log[axis=y] 8 1 0 to 8 3 0; '
            + 'glass 0 2 2; glass 8 2 2; glass 2 2 0; oak_door[facing=south] 6 1 0; oak_stairs[facing=south,half=bottom] 0 4 0 to 8 4 0; oak_stairs[facing=north,half=bottom] 0 4 5 to 8 4 5; '
            + 'oak_stairs[facing=south,half=bottom] 0 5 1 to 8 5 1; oak_stairs[facing=north,half=bottom] 0 5 4 to 8 5 4; oak_planks 0 5 2 to 8 5 3; oak_planks 0 4 1 to 0 4 4; oak_planks 8 4 1 to 8 4 4; crafting_table 1 1 4; torch 7 1 4; torch 2 1 2';
        const { cells } = cellsOf(readParts(house).parts, corner), edition = editionOf(bot.registry), blocks = cells.filter(({ name }) => name !== 'air');
        await stage.keepLoaded(184, 192, 216, 218);
        const put = ({ x, y, z, name, states }) => cmd(`setblock ${x} ${y} ${z} ${edition.blockInCommand(bot.registry, mc.blockToPlace(bot.registry, name).block, states)}`, 20);
        for (const block of blocks) {
            await put(block);
            if (/_door$/.test(block.name)) await put({ ...block, y: block.y + 1, states: { ...block.states, half: 'upper' } });
        }
        await cmd(`fill 205 ${G} 207 212 ${G} 207 oak_fence`);
        await cmd(`fill 191 ${G} 211 208 ${G + 1} 214 dirt`);
        await stage.growOak(192, G, 207);
        await cmd(`tp ${NAME} 200.5 ${G} 200.5 0 0`);
        await stage.letGo();
        await delay(2000);

        const saved = await act('test:save', () => saveBuilding(bot, book, shelf, 'cottage', { x: corner.x + 1, y: G + 2, z: corner.z }));
        assert.equal(saved.status, 'ok', saved.text ?? saved.message);
        const { blocks: kept } = await shelf.read('cottage'), tidied = tidy(kept, { has: name => Boolean(mc.blockToPlace(bot.registry, name)) }).blocks;
        const text = ({ x, y, z, name, states }) => `${mc.javaNameOf(name)} ${x},${y},${z}${states.facing && !/torch/.test(name) ? ` ${states.facing}` : ''}`;
        const have = new Set(tidied.map(text)), want = new Set(blocks.map(block => text({ ...block, x: block.x - corner.x, y: block.y - corner.y, z: block.z - corner.z })));
        assert.deepEqual({ missing: [...want].filter(each => !have.has(each)), extra: [...have].filter(each => !want.has(each)) }, { missing: [], extra: [] }, saved.text);
        assert.match(saved.text, /front door to the north/);

        // A creeper takes a corner, floor and all, and the ground under it.
        await cmd(`fill ${corner.x + 6} ${G - 1} ${corner.z - 1} ${corner.x + 8} ${G + 3} ${corner.z + 2} air`);
        await stage.clearEntities();
        for (const [item, count] of [['oak_planks', 20], ['cobblestone', 16], ['oak_log', 4], ['oak_door', 1], ['glass', 2], ['dirt', 48]]) await give(item, count);
        const { said } = await build('cottage');
        assert.deepEqual(wrong(house, corner), [], said.join(' / '));
        return { saved: saved.text, said };
    });

    if (stage.edition !== 'bedrock') await step('a torch goes on the wall it is asked for', async () => {
        await reset();
        const corner = { x: 4, y: G, z: 2 }, nook = 'cobblestone 0 0 0 to 0 1 2; wall_torch[facing=east] 1 1 1; furnace[facing=east,lit=false] 1 0 0';
        for (const [item, count] of [['cobblestone', 6], ['torch', 1], ['furnace', 1]]) await give(item, count);
        const { text } = planBuilding(bot, book, 'nook', corner.x, corner.y, corner.z, nook);
        assert.doesNotMatch(text, /short of/);
        const { said } = await build('nook');
        assert.deepEqual(wrong(nook, corner), [], said.join(' / '));
        return { said };
    });

    await step('after all of that, the bot sent no command', () => {
        stage.sentNoCommand(bot);
    });

    await step('in cheat mode the blocks are set with their states, doors and beds whole', async () => {
        await reset();
        const corner = { x: 4, y: G, z: 2 }, plan = 'oak_planks 0 0 0 to 4 0 4; oak_stairs[facing=north,half=top] 0 1 0 to 4 1 0; oak_log[axis=x] 1 1 4 to 3 1 4; oak_door[facing=north] 2 1 2; white_bed[facing=south] 4 1 2';
        const modes = bot.modes, chat = bot.chat;
        bot.modes = { ...modes, isOn: name => name === 'cheat' };
        // Fair play stands in the way of an operator, so the console says it. The bot then hears no answer and goes by what it
        // sees, so it looks on from a post where nothing of the plan hides the rest.
        bot.chat = line => void cmd(line.replace(/^\//, ''));
        await cmd(`fill 6 ${G} -5 6 ${G + 3} -5 stone`);
        await cmd(`tp ${NAME} 6.5 ${G + 4} -4.5 0 30`);
        await delay(1000);
        await bot.lookAt(new Vec3(6.5, G + 1, 4.5), true);
        try {
            const planned = planBuilding(bot, book, 'show', corner.x, corner.y, corner.z, plan);
            assert.equal(planned.status, 'ok', planned.text);
            const { said } = await build('show');
            assert.deepEqual(wrong(plan, corner), [], said.join(' / '));
            assert.match(raw({ x: corner.x + 2, y: G + 2, z: corner.z + 2 }).name, /_door$/);
            assert.match(raw({ x: corner.x + 4, y: G + 1, z: corner.z + 3 }).name, /bed$/, said.join(' / '));
            return { said };
        } finally {
            Object.assign(bot, { modes, chat });
        }
    });
    console.log(JSON.stringify({ status: 'passed', steps: results.length }));
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: results.length }));
    process.exitCode = 1;
} finally {
    bot?.quit();
    await stage.stop();
    process.exit(process.exitCode ?? 0);
}
