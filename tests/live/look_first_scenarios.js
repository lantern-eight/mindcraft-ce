// SPDX-License-Identifier: CC0-1.0
// Live scenarios for skills that are given a block by its coordinates (no model calls, free to run).
//   node tests/live/look_first_scenarios.js [--edition=java|bedrock] [--port=55923] [--only=<regex>] [--repeat=<times>]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// Under fair play these skills look at a block before they decide anything from it (look_first.js):
// told to break or build at a spot inside the ground, the bot goes to look, and says it can't see the
// block instead of naming it. Placing picks a side the bot can see. digDown digs Mindcraft-CE's staircase,
// which sees each block it will stand on before stepping onto it (DIG_DOWN_STAIRS), and goToSurface climbs by what
// the bot knows of the column above it. With tool care, a staircase that wears out its stone pickaxe is dug on with a new one,
// made on the spot, or ends where there is nothing to make one from and goes on with the iron one only when asked again. The test peeks at the real blocks to check; the bot never may.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, EDITION } from './stage.js';
import { traceOf } from './trace.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { failedStep, repeated } from '../helpers/step_repeat.js';
import { tempDir } from '../helpers/temp_dir.js';

const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || 55923);
const NAME = 'LookFirst';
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

const stage = await openStage({ port });
let bot, trace;
try {
    setSettings({ ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const skills = await import('../../src/agent/library/skills.js');

    const { installToolCare } = await import('../../src/agent/toolcare/install.js');
    const { usesLeft } = await import('../../src/agent/toolcare/choose.js');
    const { asRead } = await import('../helpers/news.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    trace = traceOf(bot);
    const cmd = stage.cmd;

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
    initModes(agent);
    const handle = fairPlayAsAtStart(agent, { memoryDir: tempDir('look-first-memory-') });
    assert.ok(handle, 'fair play installed');
    const act = (label, fn) => agent.actions.runAction(label, fn, { timeout: 3 });
    const rawName = (x, y, z) => bot.blockAt(new Vec3(x, y, z))?.name; // the test may peek; the bot may not
    const feet = () => bot.entity.position.floored();
    // The cells round a spot, a layer a line from one below to two above: what is there, and after a slash what
    // the bot knows there, where that differs (`?` when it knows nothing). For a failure to say what the bot met.
    const { knownBlockAt } = await import('../../src/agent/library/look_first.js');
    const around = at => [-1, 0, 1, 2].map(dy => `y ${at.y + dy}: ` + [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => {
        const cell = at.offset(dx, dy, dz), real = rawName(cell.x, cell.y, cell.z), known = knownBlockAt(bot, cell);
        return `${dx},${dz} ${real}${known?.name === real ? '' : `/${known?.name ?? '?'}`}`;
    }).join(', ')).join('\n');

    // A thick stone floor with its top at y 69 and open air above, the bot in the middle. Each scene
    // starts from this, so one scene's digging can't spoil the next.
    async function reset({ facing = -90, x = 0 } = {}) {
        await cmd(`fill ${x - 12} 56 -12 ${x + 12} 69 12 stone`);
        await cmd(`fill ${x - 12} 70 -12 ${x + 12} 90 12 air`);
        await cmd(`clear ${NAME}`);
        await cmd(`tp ${NAME} ${x + 0.5} 70 0.5 ${facing} 0`);
        await cmd(`give ${NAME} iron_pickaxe`);
        await cmd(`give ${NAME} iron_shovel`);
        await cmd(`give ${NAME} dirt 16`);
        await delay(1500);
    }
    await stage.freezeDay();
    await stage.keepLoaded(-12, -12, 152, 12); // the scenes that are built on ground of their own go east
    await waitFor(() => handle.wiring && handle.wiring.status !== 'skipped', 12000, () => `the wiring check said: ${handle.wiring?.reason}`);

    await step('told to break a block under the floor, the bot goes to look, and says it cannot see it rather than what it is', async () => {
        await reset();
        await cmd('setblock 3 68 0 lava'); // one block under the floor, sealed in by stone
        await delay(800);
        const result = await act('test:break', () => skills.breakBlockAt(bot, 3, 68, 0));
        assert.notEqual(result.status, 'ok', result.text);
        assert.match(result.text, /can't see the block at 3, 68, 0/);
        assert.doesNotMatch(result.text, /lava/);
        assert.equal(rawName(3, 68, 0), 'lava', 'and nothing was dug');
        assert.ok(bot.entity.position.distanceTo(new Vec3(3.5, 68, 0.5)) < 3.5, 'it walked over to look');
        return { text: result.text.trim() };
    });

    await step('told to build where a block is buried, the bot does not say what is in the way, and digs nothing', async () => {
        await reset();
        await cmd('setblock -3 67 2 diamond_ore');
        await delay(800);
        const result = await act('test:place', () => skills.placeBlock(bot, 'dirt', -3, 67, 2));
        assert.notEqual(result.status, 'ok', result.text);
        assert.match(result.text, /Cannot place dirt at \(-3, 67, 2\): You can't see the block at -3, 67, 2/);
        assert.doesNotMatch(result.text, /diamond/);
        assert.equal(rawName(-3, 67, 2), 'diamond_ore');
        return { text: result.text.trim() };
    });

    await step('placing picks a side the bot can see: under a block it would click from below, it builds off the floor instead', async () => {
        await reset();
        // A block overhead at 3, 71, 0. Asked to place against its underside ("top"), which faces away from an
        // eye above it, the bot builds off the floor's top instead. Before, it chose the underside and the
        // placement was refused.
        await cmd('setblock 3 71 0 stone');
        await delay(800);
        const result = await act('test:place', () => skills.placeBlock(bot, 'dirt', 3, 70, 0, 'top'));
        assert.equal(result.status, 'ok', result.text);
        assert.equal(rawName(3, 70, 0), 'dirt');
        assert.doesNotMatch(result.text, /Failed to place|can't see/);
        return { text: result.text.trim() };
    });

    await step('told to place blocks a few steps off in the open, the bot walks to each and never first the other way', async () => {
        await reset();
        const walk = await act('test:walk', () => skills.goToPosition(bot, 6, 70, 0, 0));
        assert.equal(walk.status, 'ok', walk.text);
        // Each spot is just out of reach from the one before: to the side, on past it, and back across.
        const strays = [];
        for (const [x, z] of [[6, 5], [6, -4], [0, -4], [1, 4]]) {
            const spot = new Vec3(x, 70, z), away = () => bot.entity.position.distanceTo(spot);
            const from = bot.entity.position.clone(), set = away();
            let farthest = set;
            const watch = () => { farthest = Math.max(farthest, away()); };
            bot.on('move', watch);
            const result = await act('test:place', () => skills.placeBlock(bot, 'dirt', x, 70, z));
            bot.off('move', watch);
            assert.equal(result.status, 'ok', result.text);
            assert.equal(rawName(x, 70, z), 'dirt');
            strays.push({ spot: [x, z], from: [from.x, from.z].map(n => Number(n.toFixed(1))), away: Number(set.toFixed(1)), stray: Number((farthest - set).toFixed(2)) });
        }
        assert.ok(strays.every(s => s.stray < 1), `it went away from the spot first: ${JSON.stringify(strays)}`);
        return { strays };
    });

    // A bot in its own shelter, told to put a block down where it stands: it steps aside on foot, or says it can't.
    await step('told to put a chest where it stands in a shelter with no room to spare, the bot steps aside and leaves the walls whole', async () => {
        const walls = [];
        // A room `size` wide and two high round the bot, in cobblestone.
        const shelter = async size => {
            await reset();
            await cmd(`give ${NAME} chest`);
            await cmd(`fill -1 70 -1 ${size} 72 ${size} cobblestone`);
            await cmd(`fill 0 70 0 ${size - 1} 71 ${size - 1} air`);
            const middle = Math.floor((size - 1) / 2) + 0.5;
            await cmd(`tp ${NAME} ${middle} 70 ${middle} -90 0`);
            await delay(1200);
            walls.length = 0;
            for (let x = -1; x <= size; x++) for (let y = 70; y <= 72; y++) for (let z = -1; z <= size; z++)
                if (rawName(x, y, z) === 'cobblestone') walls.push([x, y, z]);
            return Math.floor(middle);
        };
        const broken = () => walls.filter(([x, y, z]) => rawName(x, y, z) !== 'cobblestone');
        const dirt = () => bot.inventory.items().filter(item => item.name === 'dirt').reduce((sum, item) => sum + item.count, 0);
        const said = [];
        for (const size of [3, 2]) {
            const at = await shelter(size);
            const result = await act('test:place', () => skills.placeBlock(bot, 'chest', at, 70, at));
            assert.deepEqual(broken(), [], `a wall was broken in a room ${size} wide: ${result.text}`);
            assert.equal(result.status, 'ok', `a room ${size} wide: ${result.text}\nat ${bot.entity.position}\n${around(new Vec3(at, 70, at))}`);
            assert.equal(rawName(at, 70, at), 'chest');
            assert.equal(dirt(), 16, 'nothing else was placed');
            said.push(result.text.trim());
        }
        const at = await shelter(1);
        const result = await act('test:place', () => skills.placeBlock(bot, 'chest', at, 70, at));
        assert.notEqual(result.status, 'ok', result.text);
        assert.match(result.text, /could not step back from the spot without digging or building/);
        assert.deepEqual(broken(), [], `a wall was broken in the nook: ${result.text}`);
        assert.equal(dirt(), 16, 'nothing was placed');
        return { said: [...said, result.text.trim()] };
    });

    // Mindcraft-CE's !fillBlocks. Fair play keeps cheat mode off, so the box is filled by hand, every block
    // looked at and placed within reach like any other; and a cheat /fill could never leave the chat guard.
    await step('fillBlocks under fair play: asked for cheat mode it is refused, and the box is filled by hand from the dirt held', async () => {
        await reset();
        assert.equal(bot.modes.setOn('cheat', true), false, 'cheat mode stays off under fair play');
        assert.equal(bot.modes.isOn('cheat'), false);
        const result = await act('test:fill', () => skills.fillBlocks(bot, 'dirt', 3, 70, -1, 4, 71, 0));
        assert.equal(result.status, 'ok', `${result.text}\n${around(new Vec3(3, 70, 0))}`);
        const cells = [[3, 70, -1], [4, 70, -1], [3, 70, 0], [4, 70, 0], [3, 71, -1], [4, 71, -1], [3, 71, 0], [4, 71, 0]];
        assert.deepEqual(cells.filter(([x, y, z]) => rawName(x, y, z) !== 'dirt'), [], result.text);
        assert.match(result.text, /Filled 8 of 8 blocks with dirt/);
        return { text: result.text.trim() };
    });

    await step('a stair asked to face north, from north of its spot, is placed from the south, looking north', async () => {
        await reset();
        await cmd(`give ${NAME} oak_stairs 4`);
        await delay(800);
        // The spot is south of the bot, which faces east: it walks round to the far side and looks north as it
        // clicks the floor, which sets the facing; the floor's top sets a bottom half.
        const result = await act('test:stair', () => skills.placeBlock(bot, 'oak_stairs', 0, 70, 3, 'bottom', false, { facing: 'north', half: 'bottom' }));
        assert.equal(result.status, 'ok', result.text);
        await waitFor(() => rawName(0, 70, 3) === 'oak_stairs', 3000, () => `${rawName(0, 70, 3)} at the spot`);
        const props = bot.blockAt(new Vec3(0, 70, 3)).getProperties();
        // Bedrock keeps a stair's facing as a number, and its half as whether it is upside down.
        const facing = EDITION === 'bedrock' ? ['east', 'west', 'south', 'north'][Number(props.weirdo_direction)] : props.facing;
        const top = EDITION === 'bedrock' ? Boolean(Number(props.upside_down_bit)) : props.half === 'top';
        assert.equal(facing, 'north', `the stair faces ${facing}: ${JSON.stringify(props)}`);
        assert.equal(top, false, 'a bottom half');
        assert.ok(bot.entity.position.z > 3.5, `it stood south of the spot, at z ${bot.entity.position.z.toFixed(1)}`);
        return { text: result.text.trim(), props };
    });

    await step('the building tool places a stair facing east and reads it back in the same words, reads the one facing north, and turns it', async () => {
        // No reset: the stair facing north still stands at 0, 70, 3, and the bot holds the other three.
        const { default: PlaceBlockAtTool } = await import('../../src/agent/commands/tools/stateful_place_block.js');
        const { blockSnapshot } = await import('../../src/agent/commands/tools/block_state.js');
        const result = await new PlaceBlockAtTool().execute(agent, 'oak_stairs', -3, 70, 0, 'bottom', { facing: 'east', half: 'bottom' });
        assert.equal(result.status, 'ok', result.text);
        assert.match(result.text, /Placement verified/);
        const placed = blockSnapshot(bot, new Vec3(-3, 70, 0));
        // The first stair is read with the bot looking at it: out of view it is remembered as a stair, not by its facing.
        await bot.lookAt(new Vec3(0.5, 70.3, 3.5), true);
        await delay(600);
        const first = blockSnapshot(bot, new Vec3(0, 70, 3));
        assert.deepEqual([placed.name, placed.properties.facing, placed.properties.half], ['oak_stairs', 'east', 'bottom'], JSON.stringify(placed));
        assert.deepEqual([first.name, first.properties.facing, first.properties.half], ['oak_stairs', 'north', 'bottom'], JSON.stringify(first));
        // Asked for the first stair to face east, the tool doesn't take the one facing north for it: it sets it again.
        const turned = await new PlaceBlockAtTool().execute(agent, 'oak_stairs', 0, 70, 3, 'bottom', { facing: 'east', half: 'bottom' });
        assert.equal(turned.status, 'ok', turned.text);
        assert.doesNotMatch(turned.text, /Already matches/);
        const raw = bot.blockAt(new Vec3(0, 70, 3)).getProperties();
        assert.equal(EDITION === 'bedrock' ? ['east', 'west', 'south', 'north'][Number(raw.weirdo_direction)] : raw.facing, 'east', JSON.stringify(raw));
        return { text: result.text.trim() };
    });

    await step('tilling a block in view works as it always did', async () => {
        await reset();
        await cmd('fill 2 69 -1 2 69 1 grass_block');
        // Water within four blocks keeps the new farmland wet. Dry farmland with nothing planted turns back
        // to dirt, and on Bedrock that can come within a few ticks of the hoe, before the seeds are down.
        await cmd('setblock 4 69 0 water');
        await cmd(`give ${NAME} iron_hoe`);
        await cmd(`give ${NAME} wheat_seeds 4`);
        await delay(800);
        const result = await act('test:till', () => skills.tillAndSow(bot, 2, 69, 0, 'wheat_seeds'));
        assert.equal(result.status, 'ok', `${result.text}\nholding ${bot.heldItem?.name ?? 'nothing'}, at ${feet()}\n${around(new Vec3(2, 69, 0))}`);
        await waitFor(() => rawName(2, 69, 0) === 'farmland' && rawName(2, 70, 0) === 'wheat', 3000, () => `${rawName(2, 69, 0)} under ${rawName(2, 70, 0)}`);
        return { text: result.text.trim() };
    });

    await step('digDown digs a staircase, and never learns of the lava under where a shaft would have gone', async () => {
        await reset({ facing: -90 }); // east
        await cmd('setblock 0 66 0 lava'); // three blocks under the bot's feet, sealed in
        await delay(800);
        const start = feet();
        const result = await act('test:dig', () => skills.digDown(bot, 4));
        assert.equal(result.status, 'ok', result.text);
        assert.match(result.text, /Dug down 4 blocks/);
        assert.doesNotMatch(result.text, /lava/);
        assert.equal(start.y - feet().y, 4, `it went down ${start.y - feet().y}`);
        assert.ok(feet().x >= start.x + 3, `it went east, to x ${feet().x}`);
        assert.equal(rawName(0, 66, 0), 'lava', 'the lava under its first spot is untouched');
        assert.equal(bot.health, 20);
        return { text: result.text.trim() };
    });

    await step('digDown steps aside from lava it uncovers under the next step, and is never burned', async () => {
        await reset({ facing: -90 }); // east
        await cmd('setblock 3 66 0 lava'); // under the third step
        await delay(800);
        const start = feet();
        const result = await act('test:dig', () => skills.digDown(bot, 6));
        // Round the lava and on down, or stopped with the reason said: never into it.
        if (result.status === 'ok') assert.equal(start.y - feet().y, 6, `it went down ${start.y - feet().y}`);
        else assert.match(result.text, /Dug down \d+ blocks .*\(/);
        assert.notEqual(rawName(feet().x, feet().y, feet().z), 'lava', 'it is not standing in the lava');
        await delay(1500);
        assert.equal(bot.health, 20, 'and it did not get burned');
        return { text: result.text.trim() };
    });

    /** Runs `dig` and tells how many blocks it took, how long, and how far the bot dropped at a time at most. */
    const dugBy = async dig => {
        let blocks = 0, stood = bot.entity.position.y, furthest = 0;
        const onDug = () => { blocks++; };
        const watch = () => {
            furthest = Math.max(furthest, stood - bot.entity.position.y);
            if (bot.entity.onGround) stood = bot.entity.position.y;
        };
        bot.on('diggingCompleted', onDug);
        bot.on('physicsTick', watch);
        const started = Date.now();
        try {
            const result = await act('test:dig', dig);
            const seconds = Number(((Date.now() - started) / 1000).toFixed(1));
            await delay(1500); // a slide or a fall it is still in
            return { result, blocks, seconds, fell: Number(furthest.toFixed(1)) };
        } finally {
            bot.off('diggingCompleted', onDug);
            bot.off('physicsTick', watch);
        }
    };

    await step('digDown ten levels in plain stone is a stair one block wide, each step taken at once', async () => {
        await reset({ facing: -90, x: 20 }); // east
        const start = feet();
        const { result, blocks, seconds, fell } = await dugBy(() => skills.digDown(bot, 10));
        const told = `${blocks} blocks in ${seconds} s, fell ${fell}: ${result.text.trim()}`;
        assert.equal(start.y - feet().y, 10, told);
        assert.ok(blocks <= 33, told);
        assert.ok(seconds < 60, told);
        assert.equal(bot.health, 20, told);
        return { blocks, seconds };
    });

    await step('digDown out at the brink of a cave stays on its step, and goes down along the wall', async () => {
        // The stair comes out at the fourth step. All the land from there on is hollow, down to y 57.
        await reset({ facing: -90, x: 60 }); // east
        await cmd('fill 65 57 -12 72 68 12 air');
        await delay(800);
        const start = feet();
        const { result, blocks, seconds, fell } = await dugBy(() => skills.digDown(bot, 8));
        const told = `${blocks} blocks in ${seconds} s, fell ${fell}, at ${bot.entity.position}: ${result.text.trim()}`;
        assert.ok(fell <= 3, told);
        assert.equal(bot.health, 20, told);
        assert.equal(rawName(64, 67, 0), 'air', `the scene: the stair came out into the cave. ${told}`);
        assert.ok(start.y - feet().y >= 8, told);
        return { blocks, seconds, fell };
    });

    // A hanging spike falls with the block it hangs from, so it is no ground for the step that digs that block. A
    // hollow with a roof two blocks thick, a spike under every block of it, and a drop of nine to its floor, all round
    // the one column the bot stands on: whichever way the staircase goes, its first step goes into the roof, and the
    // second one's last dig opens it. Each hollow is on ground of its own: a bot that remembers one there doesn't dig into
    // its roof. The first is where the scene before it stood, whose solid rock the bot remembers.
    for (const [n, spike] of ['pointed_dripstone', 'sulfur_spike', 'icicle'].filter(name => bot.registry.blocksByName[name]).entries()) {
        await step(`digDown into the roof of a hollow hung with ${spike} takes no fall`, async () => {
            const mid = 40 * n;
            await reset({ facing: -90, x: mid }); // east
            await cmd(`fill ${mid - 7} 59 -7 ${mid + 7} 67 7 air`);
            await cmd(`fill ${mid - 7} 67 -7 ${mid + 7} 67 7 ${stage.block(spike, { vertical_direction: 'down', thickness: 'tip' })}`);
            await cmd(`fill ${mid} 59 0 ${mid} 67 0 stone`);
            await delay(800);
            assert.equal(rawName(mid + 2, 67, 0), spike, 'the scene: a spike hangs under the second step');
            const { result, fell } = await dugBy(() => skills.digDown(bot, 2));
            const seen = `${result.text.trim()}\nfell ${fell}, health ${bot.health}, at ${bot.entity.position}`;
            assert.ok(fell <= 3, `it fell: ${seen}`);
            assert.equal(bot.health, 20, seen);
            const opened = [];
            for (let x = -7; x <= 7; x++) for (let z = -7; z <= 7; z++) if ((x || z) && rawName(mid + x, 68, z) === 'air') opened.push(`${x},${z}`);
            assert.ok(opened.length, `the scene: the staircase opened the roof of the hollow. ${seen}`);
            return { opened, fell, text: result.text.trim() };
        });
    }

    await step('from a sealed cave goToSurface climbs by what it sees, without naming the surface first, and gets out', async () => {
        await reset();
        // A hill over the bot: stone up to 80, a cave 2 high around the bot from 70.
        await cmd('fill -6 70 -6 6 80 6 stone');
        await cmd('fill -2 70 -2 2 71 2 air');
        await cmd(`tp ${NAME} 0.5 70 0.5`);
        await delay(1500);
        const result = await act('test:surface', () => skills.goToSurface(bot));
        const lines = result.text.split('\n').filter(line => /Going up|surface|higher/.test(line));
        assert.equal(result.status, 'ok', result.text);
        // What it said before it got there names no level it couldn't see: under the cave's roof it climbs
        // without a word, and the only line may be its arrival.
        const before = lines.filter(line => !/Reached the surface/.test(line));
        assert.ok(!before.some(line => /y=81/.test(line)), `the words before it got out do not give away the surface: ${before.join(' | ')}`);
        assert.ok(feet().y >= 81, `it got to y ${feet().y}: ${result.text}\n${around(feet())}`);
        assert.match(result.text, /Reached the surface at y=8\d/);
        return { said: lines };
    });

    // With tool care: a stone pickaxe with a few uses more than its last, and an iron one that is to stay as it is.
    let toolCare = null;
    const held = name => bot.inventory.items().filter(item => item.name === name);
    const used = name => held(name).map(item => item.durabilityUsed ?? 0);
    const withToolCare = () => {
        toolCare ??= installToolCare(agent, { config: { tool_care: true } });
        assert.ok(toolCare, 'tool care is in place');
    };
    const wornStair = async (x, makings) => {
        withToolCare();
        await reset({ facing: -90, x }); // east
        await cmd(`clear ${NAME}`);
        await stage.giveWorn(NAME, 'stone_pickaxe', 131 - 16);
        for (const item of ['iron_pickaxe', 'cobblestone 16', ...makings]) await cmd(`give ${NAME} ${item}`);
        await delay(1200);
        assert.deepEqual(used('stone_pickaxe'), [115], `the scene: ${bot.inventory.items().map(item => `${item.name} ${item.durabilityUsed}`)}`);
        return await dugBy(() => skills.digDown(bot, 10));
    };

    await step('digDown with tool care makes its next stone pickaxe on the stairs, and never uses the iron one', async () => {
        const { result, blocks, seconds } = await wornStair(110, ['oak_planks 8']);
        const told = `${blocks} blocks in ${seconds} s, stone ${used('stone_pickaxe')}, iron ${used('iron_pickaxe')}: ${result.text.trim()}`;
        assert.equal(feet().y, 60, told);
        assert.deepEqual(used('iron_pickaxe'), [0], told);
        assert.equal(held('stone_pickaxe').length, 1, told);
        assert.ok(used('stone_pickaxe')[0] < 30, told);
        assert.match(result.text, /^Your stone_pickaxe was nearly worn out, so you made a new stone_pickaxe\.\nDug down 10 blocks/, told);
        assert.equal(held('crafting_table').length, 1, `the table came along: ${told}`);
        assert.match(asRead(agent, 'Done.'), /^Your stone_pickaxe wore out and broke\. You have: (iron_pickaxe, stone_pickaxe|stone_pickaxe, iron_pickaxe)\.$/m);
        return { blocks, seconds, text: result.text.trim() };
    });

    await step('digDown with tool care and nothing to make a pickaxe from stops and says so, goes on with the iron one when asked again, and the bot gets out', async () => {
        const { result, blocks } = await wornStair(140, []);
        const told = `${blocks} blocks, stone ${used('stone_pickaxe')}, iron ${used('iron_pickaxe')}, at ${feet()}: ${result.text.trim()}`;
        assert.ok(feet().y > 60 && feet().y < 70, told);
        assert.deepEqual(used('iron_pickaxe'), [0], told);
        assert.match(result.text, /your stone_pickaxe \(\d uses left\) is nearly worn out and your iron_pickaxe \(250 uses left\) is kept for the ore that needs it\. A new stone_pickaxe takes 6 planks \(or logs\); you carry \d+ cobblestone\. Asked for again, the dig goes on with your iron_pickaxe\)/, told);
        const from = feet().y, again = await act('test:dig', () => skills.digDown(bot, 4));
        assert.ok(feet().y === from - 4 && used('iron_pickaxe')[0] > 0, `from ${from} to ${feet().y}, iron ${used('iron_pickaxe')}: ${again.text}`);
        const out = await act('test:surface', () => skills.goToSurface(bot));
        assert.equal(feet().y, 70, `${told}\n${out.text}`);
        return { blocks, text: result.text.trim(), iron: used('iron_pickaxe')[0] };
    });

    await step('digDown with tool care, shut in by rock with the iron pickaxe alone, stops before the first step and says so', async () => {
        withToolCare();
        await reset({ x: 170 });
        // What is under the step it would take is out of sight here.
        await cmd('fill 170 62 0 170 63 0 air');
        await cmd(`tp ${NAME} 170.5 62 0.5 -90 0`);
        await delay(1500);
        const unseen = new Vec3(171, 61, 0);
        assert.ok(feet().y === 62 && !knownBlockAt(bot, unseen), `the scene: at ${feet()}, and ${unseen} is ${knownBlockAt(bot, unseen)?.name}`);
        const { result, blocks } = await dugBy(() => skills.digDown(bot, 10));
        assert.deepEqual([feet().y, blocks, used('iron_pickaxe')], [62, 0, [0]], result.text);
        assert.match(result.text, /Dug down 0 blocks.*\(your iron_pickaxe \(250 uses left\) is kept for the ore that needs it\. A new stone_pickaxe takes .*Asked for again, the dig goes on with your iron_pickaxe\)/);
        return { text: result.text.trim() };
    });

    await step('a worn pickaxe that is thrown out, or lost in a death, right after a dig has not worn out', async () => {
        toolCare ??= installToolCare(agent, { config: { tool_care: true } });
        for (const [n, lose] of [() => bot.tossStack(bot.heldItem), async () => {
            const back = new Promise(resolve => { bot.once('death', () => bot.once('spawn', resolve)); });
            await stage.hurt(NAME, 100);
            await back;
        }].entries()) {
            await reset({ x: 110 });
            await cmd(`clear ${NAME}`);
            await stage.giveWorn(NAME, 'stone_pickaxe', 131 - 3);
            await waitFor(() => held('stone_pickaxe').length, 5000, () => 'the pickaxe is in the bag');
            await bot.equip(held('stone_pickaxe')[0], 'hand');
            await bot.dig(bot.blockAt(new Vec3(112, 69, 0)));
            asRead(agent, 'Done.'); // what broke in the scenes before is told
            await waitFor(() => usesLeft(bot.heldItem) === 2, 2000, () => `it has two uses left, and ${usesLeft(bot.heldItem)}`);
            await lose();
            await waitFor(() => !held('stone_pickaxe').length, 5000, () => 'the pickaxe is gone');
            await delay(500);
            assert.doesNotMatch(asRead(agent, 'Done.'), /wore out/, `way ${n}`);
        }
        return {};
    });

    await step('after all of that, the bot issued no command of its own', () => {
        stage.sentNoCommand(bot);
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
