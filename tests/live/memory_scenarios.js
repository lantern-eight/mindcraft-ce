// SPDX-License-Identifier: CC0-1.0
// Live world-memory scenarios against a real server (no model calls, free to run).
//   node tests/live/memory_scenarios.js [--edition=java|bedrock] [--port=55924]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// The unit tests check each layer on hand-built worlds with a stand-in bot. These check what only a real
// server can: real chunk data, a door and a bed with both their halves, a real double chest, a sign a
// player wrote, a real container window, the bot's real movement. World memory is installed by its normal
// hook, with fair play, and the checks are of what the model is told. The server console is the "director"
// that builds each scene and moves the bot about, so the bot never needs a command or operator rights itself.
// One scenario waits a minute on purpose: a change counts as news only when the bot had not seen the spot
// for that long, and what changes in front of it counts as seen.
//
// MC_TEST_FAIR=off (or --fair=off) runs the scenes with fair play off, when memory opens by itself and
// still records only what was in view.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, EDITION } from './stage.js';
import { fairPlaySettings, lookRound } from '../helpers/live_view.js';
import { recorderOf, storeOf } from '../../src/agent/memory/handle.js';
import { asRead } from '../helpers/news.js';
import { tempDir } from '../helpers/temp_dir.js';
import { handling } from '../helpers/turn.js';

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

// Memory keeps a world's own names for its blocks and their states, and the editions name some differently:
// the plain wooden door and the bed, and the state that tells a door's top half from its bottom one.
const NAMES = {
    java: { door: 'oak_door', bed: 'red_bed', half: ['half', 'upper', 'lower'] },
    bedrock: { door: 'wooden_door', bed: 'bed', half: ['upper_block_bit', '1', '0'] },
}[EDITION];

// A stone platform in the air, its top at y 69, with the bot in the middle at 0, 70, 0, and on it:
const CHEST = [[4, 70, 0], [5, 70, 0]];   // east: a double chest
const DOOR = [-2, 70, -6];                // north: a door standing by itself, the cell of its lower half
const BED = [-3, 70, 3];                  // south-west: a bed
const WHEAT = [-5, 70, -4];               // north-west: one young wheat plant on farmland
const SIGN = [-6, 70, 6];                 // south-west: a sign

// A box of stone round the bot's body where it stands in the middle, which hides everything else from it: the
// lid and the four sides, then a column at each corner. It comes down in the opposite order. The sides hide the
// corner columns from inside, so a corner stands only while the sides do, and the bot never sees one: stone it
// had not seen put there would be news to it.
const column = ([x, z]) => [[x, 70, z], [x, 72, z]];
const BOX = [[[0, 72, 0], [0, 72, 0]], ...[[-1, 0], [1, 0], [0, -1], [0, 1]].map(column), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(column)];

const stage = await openStage({ port });
let bot;
try {
    setSettings({ ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { installWorldMemory } = await import('../../src/agent/memory/install.js');
    const { getCommand } = await import('../../src/agent/commands/index.js');
    const { MemoryBank } = await import('../../src/agent/memory_bank.js');
    const skills = await import('../../src/agent/library/skills.js');
    const { propsOfState } = await import('../../src/agent/memory/block_state.js');
    const { youRemember } = await import('../../src/agent/library/search_look.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    const cmd = stage.cmd;
    const fill = (a, b, block) => cmd(`fill ${a.join(' ')} ${b.join(' ')} ${block}`);
    const set = (cell, block) => cmd(`setblock ${cell.join(' ')} ${block}`);
    const box = async block => { for (const [a, b] of block === 'air' ? [...BOX].reverse() : BOX) await fill(a, b, block); };
    await stage.noSpawning();
    await stage.freezeDay();

    // The platform and what stands on it.
    await fill([-20, 69, -20], [20, 69, 20], 'stone');
    await fill([-20, 70, -20], [20, 80, 20], 'air');
    await stage.doubleChest(...CHEST[0]);
    await stage.putInSlot(...CHEST[0], 0, 'iron_ingot', 30);
    await stage.putInSlot(...CHEST[0], 5, 'bread', 6);
    await stage.door(...DOOR);
    await stage.bed(...BED);
    await set([WHEAT[0], WHEAT[1] - 1, WHEAT[2]], 'farmland');
    await set(WHEAT, 'wheat');
    await stage.sign(...SIGN);
    // A sign's text is a player's to write: the test writes it with the bot's own hands, standing in front
    // of it, before memory is watching. A server takes a sign's text only from a player it opened the sign
    // for, so the bot clicks the sign first, as a player does.
    await cmd(`tp ${NAME} ${SIGN[0] + 0.5} 70 ${SIGN[2] + 2.5} 180 0`);
    await delay(1500);
    {
        const sign = bot.blockAt(new Vec3(...SIGN));
        const opened = once(bot, 'signOpen');
        await bot.lookAt(sign.position.offset(0.5, 0.5, 0.5), true);
        await bot.activateBlock(sign);
        await Promise.race([opened, delay(5000).then(() => { throw new Error('The server never opened the sign'); })]);
        bot.updateSign(sign, 'Iron\nin the east');
        await delay(800);
    }
    await cmd(`tp ${NAME} 0.5 70 0.5 -90 0`);
    await delay(1500);

    // The parts of a CE agent that skills and fair play use, without a model behind them.
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [], memory_bank: new MemoryBank(),
        prompter: { profile: {}, getInitModes: () => ({}) },
        openChat: () => {}, handleMessage: handling(() => {}),
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    const memoryDir = tempDir('memory-live-');
    const MEMORY_DIR = memoryDir;
    // Memory opens with fair play when it is on, and by itself when it is off (MC_TEST_FAIR=off).
    fairPlayAsAtStart(agent, { memoryDir });
    const handle = installWorldMemory(agent, { memoryDir });
    assert.ok(storeOf(agent), 'world memory is on');
    const memory = () => storeOf(agent);
    // An action's result as the model reads it: with what the modules add in passing (src/agent/turn/result.js).
    const act = async (label, fn) => asRead(agent, await agent.actions.runAction(label, fn, { timeout: 1 }));
    const recall = what => getCommand('!recall', agent).perform(agent, what);
    /** Lets the recorder finish the look-around it is in, and any it starts right after. */
    const settled = async () => { await delay(400); await waitFor(() => !recorderOf(agent).busy, 20000, () => 'the look-around never finished'); await delay(300); };
    const cellsOf = thing => [thing, thing.also].filter(Boolean).map(p => [p.x, p.y, p.z].join(',')).sort();
    const walkTo = (x, y, z) => act('test:walk', () => skills.goToPosition(bot, x, y, z, 0));
    /** Puts the bot in the exact middle of the platform, facing east: a walk can end a little off it. */
    const toMiddle = async () => { await cmd(`tp ${NAME} 0.5 70 0.5 -90 0`); await delay(1000); };

    await delay(1500);
    await settled();
    // Through a player's screen the bot looks round the platform, as a player arriving would.
    await lookRound(bot, settled);

    await step('what is in view is remembered from real chunk data, and what is buried is not', () => {
        const cells = memory().cells;
        assert.equal(cells.read(3, 69, 3), 'stone', 'the platform it stands on');
        assert.equal(cells.read(3, 70, 3), 'air', 'the air just above it was seen empty');
        assert.equal(cells.read(0, 60, 0), null, 'nothing under the platform was seen');
        assert.equal(memory().scope.endsWith('/overworld'), true);
    });

    await step('a real double chest is one thing, and it makes a place', () => {
        const things = memory().things;
        assert.equal(things.count('chest'), 1, 'the two halves are one chest');
        const chest = things.get(...CHEST[1]);
        assert.equal(chest?.kind, 'container', JSON.stringify(chest));
        assert.deepEqual(cellsOf(chest), CHEST.map(String), 'with its other half');
        const places = getCommand('!places', agent).perform(agent);
        assert.match(places, /an unnamed site near [^\n]*chest 1/, places);
        return { state: chest.state };
    });

    await step('the door and the bed are each one thing, under the names this edition gives them', () => {
        const things = memory().things;
        const door = things.get(...DOOR);
        assert.equal(door?.kind, 'passage', `door: ${JSON.stringify(door)}`);
        assert.equal(door.name, NAMES.door);
        assert.deepEqual(cellsOf(door), [String(DOOR), String([DOOR[0], DOOR[1] + 1, DOOR[2]])], 'both halves');
        assert.equal(things.count(NAMES.door), 1);
        const bed = things.get(...BED);
        assert.equal(bed?.kind, 'bed', `bed: ${JSON.stringify(bed)}`);
        assert.equal(bed.name, NAMES.bed);
        assert.equal(cellsOf(bed).length, 2, 'both halves');
        assert.equal(things.count(NAMES.bed), 1);
        return { door: door.state, bed: bed.state };
    });

    await step('the wheat is a field, with one plant that is not ripe', () => {
        const fields = memory().things.fieldsNear({ x: WHEAT[0], y: WHEAT[1], z: WHEAT[2] }, { maxDistance: 16 });
        assert.ok(fields.some(field => field.crop === 'wheat' && field.count === 1 && field.ripe === 0), JSON.stringify(fields));
    });

    await step('the sign is remembered with what it says, as a player wrote it', () => {
        const sign = memory().things.get(...SIGN);
        assert.equal(sign?.kind, 'sign', JSON.stringify(sign));
        assert.equal(sign.text, 'Iron / in the east');
    });

    await step('walled in, the bot still knows the door, as it last saw it', async () => {
        await toMiddle();
        await settled();
        await box('stone');
        await delay(1000);
        try {
            const [state, upper, lower] = NAMES.half;
            handle.perception.invalidate();
            const top = handle.perception.blockAt(new Vec3(DOOR[0], DOOR[1] + 1, DOOR[2]));
            assert.ok(top?.rememberedAt, 'the upper half comes from memory, not from the world');
            assert.equal(top.name, NAMES.door);
            assert.equal(propsOfState(bot.registry, top.stateId)[state], upper);
            const bottom = handle.perception.blockAt(new Vec3(...DOOR));
            assert.ok(bottom?.rememberedAt, 'and the lower half');
            assert.equal(propsOfState(bot.registry, bottom.stateId)[state], lower);
        } finally {
            await box('air');
            await delay(800);
            await settled();
        }
    });

    await step('a full look-around fits in a few short slices', async () => {
        // Force a fresh look and time it with no budget, then again in the 4 ms slices the bot really uses.
        bot.emit('blockUpdate', null, { position: bot.entity.position });
        const started = performance.now();
        recorderOf(agent).tick({ budgetMs: Infinity });
        const whole = performance.now() - started;
        assert.equal(recorderOf(agent).busy, false);
        bot.emit('blockUpdate', null, { position: bot.entity.position });
        let slices = 0, longest = 0;
        do {
            const t = performance.now();
            recorderOf(agent).tick({ budgetMs: 4 });
            longest = Math.max(longest, performance.now() - t);
            slices++;
        } while (recorderOf(agent).busy && slices < 500);
        assert.equal(recorderOf(agent).busy, false, 'the look-around finished');
        assert.ok(longest < 40, `one slice took ${longest.toFixed(1)} ms`);
        return { wholeLookMs: Number(whole.toFixed(1)), slices, longestSliceMs: Number(longest.toFixed(1)) };
    });

    await step('it opens the chest, walks away, and still knows what was inside', async () => {
        await walkTo(2, 70, 0);
        const container = await bot.openContainer(bot.blockAt(new Vec3(...CHEST[0])));
        await delay(400);
        container.close();
        await delay(400);
        assert.deepEqual(memory().things.get(...CHEST[0]).contents.items, { iron_ingot: 30, bread: 6 });
        await walkTo(-14, 70, 0);
        const iron = recall('iron');
        assert.match(iron, /^IN CONTAINERS YOU LOOKED INTO\n- chest at [45], 70, 0: iron_ingot 30 \(looked .*\), 1\d blocks east, about \d+ seconds on foot by a way you know/, iron);
        return { recall: iron.split('\n')[1] };
    });

    await step('walking laid a trail it can route back along', () => {
        const trail = memory().trail;
        const from = trail.nearest(bot.entity.position, { maxDistance: 6 });
        const to = trail.nearest({ x: 2, y: 70, z: 0 }, { maxDistance: 6 });
        const route = trail.route(from.id, to.id);
        assert.ok(route, 'no route back to the chest');
        // How many crumbs that is depends on where the bot's jumps land. What holds for any walk is that no two
        // in a row are so far apart (twice the join radius) that a walk across the gap would miss them both.
        assert.ok(route.points.length >= 3, `only ${route.points.length} crumbs on the way back`);
        const longest = Math.max(...route.points.slice(1).map((p, i) => Math.hypot(p.x - route.points[i].x, p.y - route.points[i].y, p.z - route.points[i].z)));
        assert.ok(longest <= 5.1, `${longest.toFixed(1)} blocks between two crumbs`);
        return { crumbs: trail.size, longestGap: Number(longest.toFixed(1)), routeSeconds: Number(route.seconds.toFixed(1)), stops: route.ids.length };
    });

    await step('saved places are kept in world memory', async () => {
        assert.match(await getCommand('!rememberHere').perform(agent, 'west end'), /saved/);
        assert.equal(memory().places.byName('west end').kind, 'named');
        assert.match(recall('west end'), /^PLACE\n- "west end"/);
    });

    await step('and A6: after a minute unable to see, it notices a new hut and a missing chest, and says so once', async () => {
        await walkTo(0, 70, 0);
        await toMiddle();
        await settled();
        // Notes from the scenes before this one wait for a result the model reads: told now, so that the next
        // result's notes are this scene's own.
        await act('action:noop', async () => true);
        // Boxed in, the bot sees nothing of the platform while the director changes it and waits out the
        // minute. Then the box is taken down in front of it: that it watched, and it is no news.
        await box('stone');
        await delay(800);
        await fill([8, 70, -8], [12, 72, -4], 'oak_planks');
        await fill([9, 70, -7], [11, 71, -5], 'air');
        for (const cell of CHEST) await set(cell, 'air');
        await stage.clearEntities(); // what the chest held, where a server drops it
        await delay(61_000);
        await box('air');
        await delay(1500);
        await settled();
        await delay(2500); // the two quiet seconds before a group of differences becomes a note
        await settled();
        const result = await act('test:noop', async () => true);
        const text = result.text ?? result.message ?? '';
        assert.match(text, /Noticed .*Gone: chest 1\./, text);
        assert.match(text, /Noticed .*New: oak_planks \d+\./, text);
        assert.doesNotMatch(text, /stone/, `it watched its box of stone open: ${text}`);
        // The hut stands partly on the chest's site, so its planks may be told in two notes.
        const planks = [...text.matchAll(/New: [^\n]*oak_planks (\d+)/g)].reduce((sum, found) => sum + Number(found[1]), 0);
        // Told short of the walls, how the rest stood: groups still gathering, and what they came to a while after.
        const short = async () => {
            const { pending } = memory().changes;
            await delay(6000);
            return `${pending} groups still gathering; later: ${memory().changes.recent(4).map(note => note.text).join(' / ')}`;
        };
        assert.ok(planks >= 20, `the walls it can see are counted, not only the ground row: ${text}${planks >= 20 ? '' : ` (${await short()})`}`);
        assert.equal(memory().things.count('chest'), 0);
        const again = await act('action:noop', async () => true);
        assert.doesNotMatch(again.text ?? again.message ?? '', /Noticed/, 'a note is passed on once');
        assert.match(recall('changes'), /^CHANGES YOU NOTICED/);
        return { notes: text.split('\n').filter(line => line.startsWith('Noticed')) };
    });

    await step('a place a player told it of stays told until it walks there and sees it; a buried one it walks over stays told', async () => {
        // A walkway south to ground it has never been near, with a chest at the far end. The player gives
        // the lookout as x and z only, as players do, and a cellar ten blocks under the walkway's middle.
        await stage.keepLoaded(-16, 16, 16, 63);
        await fill([-6, 69, 21], [6, 69, 60], 'stone');
        await fill([-6, 70, 21], [6, 75, 60], 'air');
        await set([1, 70, 52], 'chest');
        await delay(1500);
        const tell = (name, where) => getCommand('!rememberToldPlace', agent).perform(agent, name, where);
        assert.match(tell('lookout', '0, 50'), /^Saved "lookout", as you were told: 0, \?, 50, 50 blocks south\./);
        assert.match(tell('cellar', '0 60 30'), /^Saved "cellar"/);
        assert.match(getCommand('!places', agent).perform(agent), /- "lookout" \(told just now, not seen yet\) at 0, \?, 50: 50 blocks south/);
        assert.equal(memory().places.at({ x: 1, y: 70, z: 52 }), null, 'nothing is filed under the told spot');

        // The command's answer as the model reads it: that the told place was seen is a note, added there.
        const result = asRead(agent, await getCommand('!goToPlace', agent).perform(agent, 'lookout'));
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
            const { scopeDir } = await import('../../src/agent/scope/files.js');
            const nether = handle.scope.replace(/[^/]+$/, 'the_nether');
            assert.equal(loadPlaces(scopeDir(MEMORY_DIR, nether), { scope: nether }).byName('Fortress')?.kind, 'told');
            assert.equal(getCommand('!forgetPlace', agent).perform(agent, 'Tower'), 'Forgot "Tower", which Steve told you of.');
            assert.equal(memory().places.byName('Tower'), null);
            return { said };
        } finally {
            agent.openChat = () => {};
        }
    });

    await step('far from it all the bot is told where it remembers sheep, a villager, a furnace, a bed, iron in a chest and a vein of ore, and the places it knows; it walks nowhere, and forgets the sheep once it saw them gone', async () => {
        const FLOCK = [[-14, 14], [-15, 15]], STORE = [3, 70, 3], FURNACE = [3, 70, -3], FAR = 60;
        await stage.keepLoaded(-16, -8, FAR + 8, 16);
        await fill([21, 69, -3], [FAR + 4, 69, 3], 'stone');
        await fill([21, 70, -3], [FAR + 4, 74, 3], 'air');
        await fill([FAR - 8, 69, 1], [FAR - 6, 69, 2], 'iron_ore');
        await set(STORE, 'chest');
        await stage.putInSlot(...STORE, 0, 'iron_ingot', 30);
        await set(FURNACE, 'furnace');
        const told = (label, skill) => act(label, skill).then(({ text }) => text);
        const search = range => told('action:searchForEntity', () => skills.goToNearestEntity(bot, 'sheep', 4, range));
        try {
            for (const [x, z] of FLOCK) await stage.summonStill('sheep', x, 70, z);
            // In a pen, for the edition whose villagers can't be made to stand still.
            await fill([6, 70, 14], [8, 70, 16], 'oak_fence');
            await set([7, 70, 15], 'air');
            await stage.summonVillager(7, 70, 15, { job: 'mason' });
            await toMiddle();
            await delay(1000);
            await lookRound(bot, settled);
            const chest = await bot.openContainer(bot.blockAt(new Vec3(...STORE)));
            await delay(400);
            chest.close();
            await delay(400);
            await cmd(`tp ${NAME} ${FAR}.5 70 0.5 -90 0`);
            await delay(2000);
            await settled();
            const stood = bot.entity.position.clone();
            const sheep = await search(24);
            assert.match(sheep, /Could not find any sheep in 24 blocks\. You remember 2 \([a-z_ ,0-9]+\) at -1[4-6], 70, 1[4-6]: 7\d blocks west, seen (just now|a minute ago)\./, sheep);
            const furnace = await told('action:searchForBlock', () => skills.goToNearestBlock(bot, 'furnace', 2, 32));
            assert.match(furnace, /Could not find any furnace in 32 blocks\. You remember one at 3, 70, -3: 5\d blocks west, seen [^;]*\./, furnace);
            const villager = await told('action:showVillagerTrades', () => skills.showVillagerTrades(bot, -1));
            assert.match(villager, /No villagers found nearby\. You remember one at 7, 70, 15: 5\d blocks west, seen [^;]*\./, villager);
            const places = asRead(agent, await getCommand('!goToPlace', agent).perform(agent, 'base'));
            assert.match(places, /You don't know a place called "base"\. The nearest places you know: [^\n]*\bfurnace\b/, places);
            await settled();
            const bed = youRemember(bot, { thing: 'bed' }, { range: 32 });
            assert.match(bed, new RegExp(`^ You remember ${NAMES.bed} at -[345], 70, [234]: 6\\d blocks west, seen [^;]*\\.$`), bed);
            const iron = await told('action:equip', () => skills.equip(bot, 'iron_ingot'));
            assert.match(iron, /You do not have any iron_ingot to equip\. You remember 30 iron_ingot in the chest at 3, 70, 3: 5\d blocks west, looked into [^;.]*\.\n/, iron);
            const plan = getCommand('!getCraftingPlan', agent).perform(agent, 'iron_pickaxe', 1);
            assert.match(plan, /- 3 iron_ingot[^\n]*\n(- [^\n]*\n)*You remember 30 iron_ingot in the chest at 3, 70, 3: /, plan);
            assert.match(recall('iron_ore'), /^REMEMBERED iron_ore \(nearest first\)\n- iron_ore x6 at 54, 69, [12]: \d blocks west, seen [^\n]*$/, recall('iron_ore'));
            assert.ok(bot.entity.position.distanceTo(stood) < 1, 'it stayed where it was');

            // The flock is gone when it comes to look, and so is what is left lying of it for a second.
            await stage.clearEntities();
            await delay(1500);
            await toMiddle();
            await lookRound(bot, settled);
            const after = await search(45);
            assert.doesNotMatch(after, /You remember/, after);
            return { sheep, furnace, villager, places, bed, iron, plan };
        } finally {
            await stage.clearEntities();
            await toMiddle();
        }
    });

    await step('memory is saved, in small files', async () => {
        assert.equal(memory().save(), 0);
        const dir = memory().dir;
        const files = readdirSync(dir);
        for (const name of ['trail.json', 'things.json', 'places.json', 'cells']) assert.ok(files.includes(name), `${name} is missing`);
        const regions = readdirSync(path.join(dir, 'cells')).filter(name => name.endsWith('.bin'));
        const bytes = regions.reduce((sum, name) => sum + statSync(path.join(dir, 'cells', name)).size, 0);
        return { regionFiles: regions.length, cellBytes: bytes, trailBytes: statSync(path.join(dir, 'trail.json')).size };
    });

    await step('after all of that, the bot sent no command', () => {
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
    process.exit(process.exitCode ?? 0);
}
