// SPDX-License-Identifier: CC0-1.0
// Getting out of places a route can't simply walk out of, on a real Bedrock Dedicated Server (no model calls,
// free to run).
//   BEDROCK_TEST_HOST=... BEDROCK_TEST_PORT=... BEDROCK_TEST_CONSOLE="..." node tests/live/bedrock_legs.js [--only=<regex>] [--story]
// bedrock_fixture.js explains the variables; docs/bedrock.md shows a throwaway server to point them at.
// NEVER a world you care about: the scenes are built and torn down from the console.
//
// The Bedrock twin of the last two scenes of legs_scenarios.js, built the same way on a platform high over the
// bot's spawn:
//
//   1. Gravel fallen onto the bot, at its feet and head, in a deposit with gravel over every block round it.
//      It digs its way out.
//   2. A frozen pond, with the bot in the water under the ice. It breaks through the ice and climbs out,
//      without running out of air and without digging into the basin's walls beside the pond.
//
// Both lean on the pathfinder and the adapter the `bedrock` branch pins (swimming up through a roof, a dig
// that ends in water), so a scene that fails here and passes on Java points at a pin or the edition seam.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { bedrockTestServer, bedrockTestSettings, createReport, delay, freshStart } from './bedrock_fixture.js';
import { fairPlaySettings } from '../helpers/live_view.js';

const NAME = 'BedrockLegs';
const ONLY = process.argv.find(a => a.startsWith('--only='))?.split('=')[1];
// --story prints each scene's story (what happened, second by second) even when it passes.
const STORY = process.argv.includes('--story');
// Every scene is tried, and a failure doesn't end the run: each is its own question.
const { attempt, summary } = createReport();
const step = (name, fn) => (ONLY && !new RegExp(ONLY).test(name) ? Promise.resolve() : attempt(name, fn));
const server = bedrockTestServer();
if (!server.hasConsole) throw new Error('The scenes are built from the server console: set BEDROCK_TEST_CONSOLE');
const cmd = server.command;

// `origin` is the corner of the arena the scene under way is built in; `home` is the first one, over the bot.
let bot, origin, home;
const at = (dx, dy, dz) => origin.offset(dx, dy, dz);
const xyz = position => `${position.x} ${position.y} ${position.z}`;
const fill = (a, b, block) => cmd(`fill ${xyz(at(...a))} ${xyz(at(...b))} ${block}`);
// The arena's extent: the scenes and the ground round them, cleared before each scene and at the end.
const LOW = [-6, -3, -10], HIGH = [26, 9, 10];
// Each scene has an arena of its own, this far along z from the last, as the Java scenes each have their own
// stretch of ground. Built where the last scene was, a scene met what the bot remembered of that one: the
// gravel and stone it had seen there, and the ground fair legs took to go on behind their faces, kept until
// seen. Over the frozen pond, the stone and gravel of the gravel scene, on the same spot a block higher, stood
// in for the way down the pond's corner, and the bot built out into the open air for the rest of the trip.
const ARENA_GAP = 40;
const arenas = [];
function arena(index) {
    origin = home.offset(0, 0, index * ARENA_GAP);
    if (!arenas.some(o => o.equals(origin))) arenas.push(origin);
}

try {
    setSettings({ ...rootSettings, ...bedrockTestSettings(server), ...fairPlaySettings(), world_memory: true });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { installFairPlay } = await import('../../src/agent/fairplay/install.js');
    const { setTravelGuide } = await import('../../src/agent/library/travel_guide.js');
    const skills = await import('../../src/agent/library/skills.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await Promise.race([once(bot, 'spawn'), delay(30000).then(() => { throw new Error('No spawn within 30 s'); })]);
    await delay(2500);
    await freshStart(server, [bot]); // the world as a script expects it, whatever the last run left
    // A platform high above the ground, straight above the bot, in chunks it already has. Its top layer is at
    // the origin's height, so a bot standing on it has its feet one block up.
    home = bot.entity.position.floored().offset(0, 40, 0);
    arena(0);
    await cmd('gamerule domobspawning false');
    await cmd('difficulty peaceful');
    await cmd('time set noon');

    // The parts of a Mindcraft agent that skills and fair play use, without a model behind them.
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
    initModes(agent);
    // What the bot remembers goes to a throwaway folder, never into this repository.
    const handle = installFairPlay(agent, { memoryDir: mkdtempSync(path.join(tmpdir(), 'bedrock-legs-memory-')) });
    assert.ok(handle?.legs, 'routes are planned over what the bot has seen');
    setTravelGuide(null); // the legs alone, as in legs_scenarios.js: no walk here follows the trail

    const rawName = (dx, dy, dz) => bot.blockAt(at(dx, dy, dz))?.name; // the test may peek at the truth

    /**
     * Builds a scene on a bare platform while the bot waits on the ground far below, where it can't see it: a
     * bot that watched the scene go up would remember what was there before, and that memory would be what the
     * scene measured. Stone, a dirt top at the origin's height, open air over it.
     */
    async function build(blocks) {
        await cmd(`tp ${NAME} ${origin.x + 0.5} ${origin.y - 40} ${origin.z + 0.5}`, 1500);
        await fill(LOW, [HIGH[0], -1, HIGH[2]], 'stone');
        await fill([LOW[0], 0, LOW[2]], [HIGH[0], 0, HIGH[2]], 'dirt');
        await fill([LOW[0], 1, LOW[2]], HIGH, 'air');
        for (const [a, b, block] of blocks) await fill(a, b, block);
        await cmd('kill @e[type=item]');
    }

    /**
     * Empties the bot's inventory and gives it a scene's kit ("name" or "name count" each), and returns once the
     * bot holds all of it. The server says it gave the items even when they never reach the bot's inventory: in
     * some runs of the pond scene the bot held neither its pickaxe nor its cobblestone, and the same items lay on
     * the ground below the platform at the next scene. With nothing to build with, it couldn't bridge out over the
     * basin's rim, and its walk ended with no way found. So each give is checked, and made again if it doesn't arrive.
     */
    async function giveKit(items) {
        await cmd(`clear ${NAME}`);
        await cmd(`effect ${NAME} clear`);
        const have = name => bot.inventory.items().filter(i => i.name === name).reduce((n, i) => n + i.count, 0);
        const wanted = items.map(item => { const [name, count = '1'] = item.split(' '); return { item, name, count: Number(count) }; });
        let missing = wanted;
        for (let tries = 0; tries < 3 && missing.length; tries++) {
            if (tries) console.log(`gave again: ${missing.map(w => w.item).join(', ')}`);
            for (const { item } of missing) await cmd(`give ${NAME} ${item}`, 700);
            const until = Date.now() + 3000;
            while (Date.now() < until && wanted.some(w => have(w.name) < w.count)) await delay(200);
            missing = wanted.filter(w => have(w.name) < w.count);
        }
        assert.deepEqual(missing.map(w => w.item), [], 'the bot holds its kit');
    }

    /**
     * Teleports the bot into a scene and returns once it is there, without the usual wait to settle: in the
     * gravel or under the ice, the bot is losing health or air from the moment it lands, as a player is from the
     * moment the gravel falls on them, and waiting cost it half its health before it could act.
     */
    async function dropInto(x, y, z) {
        const target = new Vec3(origin.x + x, origin.y + y, origin.z + z);
        const there = () => bot.entity.position.distanceTo(target) < 1;
        const landed = new Promise(resolve => {
            const check = () => { if (there()) { bot.off('move', check); bot.off('forcedMove', check); resolve(); } };
            bot.on('move', check); bot.on('forcedMove', check);
            setTimeout(() => { bot.off('move', check); bot.off('forcedMove', check); resolve(); }, 3000);
        });
        await cmd(`tp ${NAME} ${target.x} ${target.y} ${target.z} -90 0`, 0);
        await landed;
        await delay(200); // the chunk round the bot as the server sends it after a teleport
    }

    /**
     * Walks to a spot with the travel skill, and says what happened: whether the bot died, the least air it
     * had, how far short it stopped, and a story of the walk second by second, printed when a scene fails.
     */
    async function walkAlive(goal, { deadlineMs = 120000 } = {}) {
        let died = false, lowestAir = Infinity;
        const onDeath = () => { died = true; };
        const onAir = () => { if (Number.isFinite(bot.oxygenLevel)) lowestAir = Math.min(lowestAir, bot.oxygenLevel); };
        const started = Date.now(), story = [];
        const stamp = () => ((Date.now() - started) / 1000).toFixed(1);
        const sampler = setInterval(() => {
            const p = bot.entity.position, cell = dy => bot.blockAt(new Vec3(Math.floor(p.x), Math.floor(p.y + dy), Math.floor(p.z)))?.name;
            const local = p.minus(origin);
            story.push(`${stamp()} feet ${local.x.toFixed(1)},${local.y.toFixed(1)},${local.z.toFixed(1)} ${cell(0.01)}/${cell(1.6)} ground ${bot.entity.onGround} `
                + `water ${bot.entity.isInWater} air ${bot.oxygenLevel} hp ${bot.health?.toFixed(1)} why ${JSON.stringify(handle.legs?.replanWhy ?? {})}`);
        }, 1000);
        // What a dug cell turned into, then and a moment later: ice over water, say, leaves water on one edition
        // and may leave air or water that drains on the other.
        const cellNow = pos => { const b = bot.blockAt(pos); return b ? `${b.name}${b.getProperties ? JSON.stringify(b.getProperties()) : ''}` : 'unloaded'; };
        const onDig = kind => block => {
            story.push(`${stamp()} ${kind} ${block?.name} with ${bot.heldItem?.name ?? 'hand'} ${block?.position?.minus(origin)}`
                + (kind === 'diggingCompleted' && block?.position ? ` now ${cellNow(block.position)}` : ''));
            if (kind === 'diggingCompleted' && block?.position) setTimeout(() => story.push(`${stamp()} dug cell ${block.position.minus(origin)} is ${cellNow(block.position)}`), 500);
        };
        const digEvents = ['diggingCompleted', 'diggingAborted'].map(kind => [kind, onDig(kind)]);
        let lastHealth = bot.health;
        digEvents.push(['health', () => { if (bot.health !== lastHealth) story.push(`${stamp()} health ${lastHealth?.toFixed(1)} -> ${bot.health?.toFixed(1)}`); lastHealth = bot.health; }]);
        for (const [kind, fn] of digEvents) bot.on(kind, fn);
        let lastPath = '';
        const onPath = r => {
            const text = `path ${r.status} cost ${r.cost?.toFixed?.(1)} steps ${r.path?.length} cells ${r.path?.slice(0, 10)
                .map(n => `${n.x - 0.5 - origin.x},${n.y - origin.y},${n.z - 0.5 - origin.z}${n.toBreak?.length ? 'd' + n.toBreak.length : ''}${n.toPlace?.length ? 'p' : ''}`).join(' ')}`;
            if (text !== lastPath) story.push(`${stamp()} ${text}`);
            lastPath = text;
        };
        const onReset = reason => story.push(`${stamp()} reset ${reason}`);
        bot.on('death', onDeath); bot.on('breath', onAir); bot.on('move', onAir); bot.on('path_update', onPath); bot.on('path_reset', onReset);
        let timer;
        try {
            const target = at(...goal);
            const deadline = new Promise(resolve => { timer = setTimeout(() => { agent.requestInterrupt(); resolve({ text: 'deadline' }); }, deadlineMs); });
            const result = await Promise.race([
                agent.actions.runAction('test:walk', () => skills.goToPosition(bot, target.x, target.y, target.z, 1), { timeout: Math.ceil(deadlineMs / 60000) + 1 }),
                deadline,
            ]);
            const p = bot.entity.position;
            const left = Number(Math.hypot(p.x - (target.x + 0.5), p.y - target.y, p.z - (target.z + 0.5)).toFixed(1));
            return { text: (result?.text ?? result?.message ?? '').trim().slice(0, 200), seconds: Number(((Date.now() - started) / 1000).toFixed(1)), left, died, lowestAir, story };
        } finally {
            clearTimeout(timer);
            clearInterval(sampler);
            for (const [kind, fn] of digEvents) bot.off(kind, fn);
            bot.off('death', onDeath); bot.off('breath', onAir); bot.off('move', onAir); bot.off('path_update', onPath); bot.off('path_reset', onReset);
        }
    }

    // ---- 1. Buried in gravel ----
    // A deposit of gravel in a mass of stone, and gravel fallen onto the bot: at its feet, its head, and over every
    // block round it. The pathfinder alone digs nothing with gravel over it, and a bot buried this way in a cave had
    // no step it could take, and suffocated.
    await step('buried in gravel, the bot digs its way out', async () => {
        arena(0);
        await build([
            [[6, 1, -4], [14, 7, 4], 'stone'],
            [[9, 2, -1], [11, 7, 1], 'gravel'],
            [[10, 1, 0], [10, 1, 0], 'gravel'],
        ]);
        await giveKit(['stone_pickaxe', 'stone_shovel', 'cobblestone 64']);
        await dropInto(10.5, 1, 0.5);
        assert.equal(rawName(10, 2, 0), 'gravel', 'its head is in the gravel');
        const trip = await walkAlive([20, 1, 0]);
        if (STORY || trip.died || trip.left > 2) console.log(`gravel story (origin ${origin}):\n  ${trip.story.slice(0, 400).join('\n  ')}`);
        assert.equal(trip.died, false, `the bot did not die (${trip.text})`);
        assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
        const { story, ...rest } = trip;
        return rest;
    });

    // ---- 2. Under the ice of a pond ----
    // A pond four blocks deep in a stone basin, frozen over, and the bot in the water just under the ice, with the
    // goal on the ground beside the basin. There is no air anywhere under the ice: the way out is up through it.
    await step('in water under ice, the bot breaks through and climbs out', async () => {
        arena(1);
        await build([
            [[6, 1, -4], [14, 6, 4], 'stone'],
            [[7, 2, -3], [13, 5, 3], 'water'],
            [[7, 6, -3], [13, 6, 3], 'ice'],
        ]);
        await giveKit(['stone_pickaxe', 'cobblestone 64']);
        await dropInto(10.5, 4, 0.5);
        assert.equal(rawName(10, 6, 0), 'ice', 'ice over its head');
        const trip = await walkAlive([20, 1, 0]);
        // Out of the water, it went down without digging into the basin's walls beside the pond, which it saw
        // through the ice: a dig there lets the pond out onto the bot.
        const opened = [];
        for (let y = 2; y <= 5; y++) {
            for (let z = -3; z <= 3; z++) for (const x of [6, 14]) if (rawName(x, y, z) !== 'stone') opened.push(`${x},${y},${z}`);
            for (let x = 7; x <= 13; x++) for (const z of [-4, 4]) if (rawName(x, y, z) !== 'stone') opened.push(`${x},${y},${z}`);
        }
        if (STORY || trip.died || trip.lowestAir <= 0 || trip.left > 2 || opened.length) {
            console.log(`pond story (origin ${origin}):\n  ${trip.story.slice(0, 400).join('\n  ')}`);
        }
        assert.equal(trip.died, false, `the bot did not die (${trip.text})`);
        assert.ok(trip.lowestAir > 0, `it never ran out of air (lowest ${trip.lowestAir})`);
        assert.ok(trip.left <= 2, `it stopped ${trip.left} blocks short: ${trip.text}`);
        assert.deepEqual(opened, [], 'the walls beside the pond are whole');
        const { story, ...rest } = trip;
        return rest;
    });
} catch (error) {
    console.error(error);
    process.exitCode = 1;
} finally {
    try {
        for (const corner of arenas) { origin = corner; await fill(LOW, HIGH, 'air'); }
    } catch (error) { console.error('Tear-down failed:', error.message); }
    bot?.quit();
    const result = summary();
    // An --only that names no scene ran nothing, which is not a pass.
    if (ONLY && result.status === 'passed' && !result.steps) Object.assign(result, { status: 'failed', error: `--only=${ONLY} names no scene` });
    console.log(JSON.stringify(result));
    if (result.status !== 'passed') process.exitCode = 1;
    setTimeout(() => process.exit(), 1000).unref();
}
