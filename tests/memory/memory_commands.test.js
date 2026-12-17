// SPDX-License-Identifier: CC0-1.0
// What the model can ask of world memory (!recall, !places, !namePlace), saved places kept in it, and
// turning the whole thing on through the fair-play installer with the `world_memory` setting.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import path from 'node:path';
import Vec3 from 'vec3';
import { fixtureWorld, stubBot, NO_BUDGETS } from '../helpers/fixture_world.js';
import { initModes } from '../../src/agent/modes.js';
import { getCommand } from '../../src/agent/commands/index.js';
import { setWorldQueries, worldQueries } from '../../src/agent/library/world_queries.js';
import { installFairPlay } from '../../src/agent/fairplay/install.js';
import { MemoryBank } from '../../src/agent/memory_bank.js';
import { openMemory } from '../../src/agent/memory/store.js';
import { scopeDir } from '../../src/agent/scope/files.js';
import { installWorldMemory, placeBank } from '../../src/agent/memory/install.js';
import { memoryLinks } from '../../src/agent/library/memory_links.js';
import { namePlace, namePlaceCommand, placesCommand, placesText, recallCommand, recallText, rememberToldPlaceCommand, withNotes } from '../../src/agent/memory/commands.js';
import { recorderOf, storeOf } from '../../src/agent/memory/handle.js';
import { tempDir } from '../helpers/temp_dir.js';

// The handle's public keys: its parts, and the questions code outside memory asks (docs/world-memory.md).
const HANDLE_KEYS = ['perception', 'navigator', 'scope', 'rules', 'waypoints', 'asker', 'links', 'withNotes', 'onPerception', 'save',
    'isOpen', 'dir', 'blockAt', 'seenOpen', 'tagOf', 'ownerOf', 'belongsToSomeone', 'nearestBlocks', 'lookedAt', 'hasCells', 'eachCell',
    'contentsAt', 'thingsWithin', 'findItem', 'placeNamed', 'fieldsNear', 'viewTakenIn'];

const SCOPE = 'local:55916/w1/overworld';
const HERE = { x: 0.5, y: 64, z: 0.5 };

function clock(start = 1_000_000) {
    let t = start;
    const now = () => t;
    now.advance = ms => { t += ms; };
    return now;
}

/** A memory filled by hand: a base with chests to the east, sand to the north, cows, wheat and a trail. */
function filled() {
    const now = clock();
    const memory = openMemory({ baseDir: tempDir('recall-'), scope: SCOPE, now });
    for (let x = 0; x <= 20; x += 0.25) { now.advance(50); memory.trail.visit({ x: x + 0.5, y: 64, z: 0.5 }); }
    const crumb = memory.trail.current;
    for (const [pos, name] of [[[20, 64, 2], 'chest'], [[22, 64, 2], 'chest'], [[21, 64, 4], 'furnace'], [[20, 64, 5], 'red_bed'], [[24, 64, 3], 'oak_door']]) {
        const { thing } = memory.things.see({ x: pos[0], y: pos[1], z: pos[2] }, name, { from: crumb });
        memory.places.noteThing(thing);
        memory.cells.write(...pos, name);
    }
    memory.things.setContents({ x: 20, y: 64, z: 2 }, [{ name: 'iron_ingot', count: 30 }, { name: 'bread', count: 4 }]);
    memory.things.see({ x: 3, y: 12, z: -40 }, 'diamond_ore');
    for (let x = 0; x < 6; x++) memory.cells.write(x, 63, -30, 'sand');
    memory.cells.markLooked(0, 3, -2, null);
    memory.things.setHerds(2, 4, 0, [{ kind: 'cow', count: 4, x: 40, y: 64, z: 3 }]);
    memory.things.setField(1, 4, 1, 'wheat', { count: 12, ripe: 5, min: { x: 16, y: 64, z: 16 }, max: { x: 19, y: 64, z: 18 } });
    now.advance(600_000);
    return { memory, now };
}

test('!recall answers for a block, a thing, a kind, an item, an animal, a crop, a place and changes', () => {
    const { memory, now } = filled();
    const recall = what => recallText(memory, HERE, what, { now });

    const sand = recall('sand').split('\n');
    assert.equal(sand[0], 'REMEMBERED sand (nearest first)');
    assert.match(sand[1], /^- at 0, 63, -30: 30 blocks north, seen 10 minutes ago$/);
    assert.equal(sand.at(-1), '- and more farther away');

    const chest = recall('chest').split('\n');
    assert.match(chest[1], /^- at 20, 64, 2: 20 blocks east, seen 10 minutes ago, about \d+ seconds on foot by a way you know; inside 10 minutes ago: iron_ingot 30, bread 4$/);
    assert.equal(chest.length, 3);

    assert.match(recall('containers'), /- chest at 20, 64, 2.*\n- furnace at 21, 64, 4.*\n- chest at 22, 64, 2/);
    assert.match(recall('doors'), /- oak_door at 24, 64, 3/);

    const iron = recall('iron');
    assert.match(iron, /^IN CONTAINERS YOU LOOKED INTO\n- chest at 20, 64, 2: iron_ingot 30 \(looked 10 minutes ago\), 20 blocks east, about \d+ seconds on foot/);
    assert.match(recall('diamond_ore'), /- at 3, 12, -40: \d+ blocks north/);
    assert.match(recall('cow'), /^ANIMALS YOU REMEMBER\n- cow x4 near 40, 64, 3: 40 blocks east, seen 10 minutes ago/);
    assert.match(recall('wheat'), /FIELDS YOU REMEMBER\n- wheat x12 \(5 ripe when last seen\) near 18, 64, 17/);
    assert.match(recall('unobtainium'), /^You don't remember any "unobtainium"\./);
    assert.equal(recall('changes'), 'You have not noticed any place changing.');

    memory.places.name(1, 'the base');
    assert.match(recall('The Base'), /^PLACE\n- "the base" near 22, 64, 4: chest 2, furnace 1, oak_door 1, red_bed 1 \(2\d blocks east\), about \d+ seconds on foot by a way you know$/);

    memory.changes.see({ x: 20, y: 64, z: 2, before: 'chest', after: 'air', place: 1, lookedBefore: true });
    now.advance(2000);
    memory.changes.settle();
    assert.equal(recall('changes'), 'CHANGES YOU NOTICED (newest first)\n- just now: Noticed at the base: Gone: chest 1.');
});

test('!recall says whose each remembered chest is, when it is handed a way to ask', () => {
    const { memory, now } = filled();
    // Whose, as chest sorting's book answers: one chest is Alice's, the other nobody has spoken for, and a
    // furnace is no chest.
    const chestOwnerOf = thing => (thing.name !== 'chest' ? null : thing.x === 20 ? "Alice's" : 'unclaimed');
    const recall = what => recallText(memory, HERE, what, { now, chestOwnerOf });
    const chest = recall('chest').split('\n');
    assert.match(chest[1], /^- at 20, 64, 2: 20 blocks east, seen 10 minutes ago, about \d+ seconds on foot by a way you know; Alice's; inside 10 minutes ago: iron_ingot 30, bread 4$/);
    assert.match(chest[2], /^- at 22, 64, 2: .*seen 10 minutes ago; unclaimed$/);
    const all = recall('containers');
    assert.match(all, /- chest at 20, 64, 2: [^\n]*; Alice's; inside/);
    assert.match(all, /- furnace at 21, 64, 4: [^;\n]*$/m, 'nothing is said of whose a furnace is');
    assert.match(recall('iron'), /^IN CONTAINERS YOU LOOKED INTO\n- chest at 20, 64, 2 \(Alice's\): iron_ingot 30 \(looked 10 minutes ago\)/);
    // A way of asking that fails says nothing, and the answer still comes.
    const broken = recallText(memory, HERE, 'chest', { now, chestOwnerOf: () => { throw new Error('no book'); } });
    assert.match(broken, /^REMEMBERED chest \(nearest first\)\n- at 20, 64, 2: [^;]*; inside/);
});

test('!places lists what is where, and !namePlace names the place the bot stands in', () => {
    const { memory } = filled();
    assert.equal(placesText(memory, HERE), 'PLACES YOU KNOW (nearest first)\n- an unnamed site near 22, 64, 4: chest 2, furnace 1, oak_door 1, red_bed 1 (22 blocks east)');
    assert.equal(namePlace(memory, { x: 21.5, y: 64, z: 3.5 }, ' home '), 'This place is now called "home".');
    // Named where the bot stood, the place is told from that spot.
    assert.match(placesText(memory, { x: 21.5, y: 64, z: 3.5 }), /- "home" near 21, 64, 3: .* \(you are here\)$/);
    assert.equal(namePlace(memory, { x: -200.5, y: 70, z: 9.5 }, 'lookout'), 'There is no known site here, so this spot is saved as "lookout".');
    assert.match(placesText(memory, HERE), /- "lookout" near -201, 70, 9: nothing remembered there \(\d+ blocks west\)$/);

    // A name already given nearby is not taken over: the new name is a spot of its own beside it.
    assert.equal(namePlace(memory, { x: -197.5, y: 70, z: 9.5 }, 'mine'),
        'Saved this spot as "mine". "lookout" nearby keeps its name.');
    assert.equal(memory.places.byName('lookout').spot.x, -200.5, 'the doorstep is still "lookout"');
    assert.equal(memory.places.byName('mine').spot.x, -197.5);
    assert.equal(namePlace(memory, { x: 22.5, y: 64, z: 4.5 }, 'kitchen'), 'Saved this spot as "kitchen". "home" nearby keeps its name.');
    assert.equal(memory.places.byName('home').kind, 'found', 'a named site keeps its name too');

    const empty = openMemory({ baseDir: tempDir('recall-'), scope: SCOPE });
    assert.match(placesText(empty, HERE), /^You don't know of any places yet\./);
});

test('a change note is added to an action result once, and never when there is none', () => {
    const { memory, now } = filled();
    const result = { success: true, text: 'You have reached the base.', message: 'You have reached the base.' };
    assert.equal(withNotes(result, memory), result, 'nothing noticed: the result is untouched');
    memory.changes.see({ x: 20, y: 64, z: 2, before: 'chest', after: 'air', place: 1, lookedBefore: true });
    now.advance(2000);
    memory.changes.settle();
    assert.equal(withNotes(result, memory).text, 'You have reached the base.\nNoticed at a site near 20, 64, 2: Gone: chest 1.');
    assert.equal(withNotes(result, memory), result, 'each note is passed on once');
    assert.equal(withNotes(result, null), result);
    assert.equal(withNotes('plain text', memory), 'plain text');
});

test('saved places live in world memory, behind the same calls the old place bank had', () => {
    const { memory } = filled();
    const old = new MemoryBank();
    old.rememberPlace('mine', 5, 20, 5);            // saved before world memory was on
    let open = null;
    const bank = placeBank(() => open, old);
    assert.deepEqual(bank.recallPlace('mine'), [5, 20, 5], 'with no world open, the old bank answers');

    open = memory;
    bank.rememberPlace('camp', 100.5, 70, -3.5);
    assert.deepEqual(bank.recallPlace('camp'), [100.5, 70, -3.5]);
    assert.equal(memory.places.byName('camp').kind, 'named', 'it is a place now');
    assert.deepEqual(old.recallPlace('camp'), [100.5, 70, -3.5], 'and still in the old bank, so nothing is lost if memory is turned off');
    assert.deepEqual(bank.getJson(), { mine: [5, 20, 5], camp: [100.5, 70, -3.5] });
    assert.equal(bank.getKeys(), 'mine, camp');

    bank.loadJson({ mine: [5, 20, 5], quarry: [9, 40, 9] });   // the agent system loading its save file
    assert.deepEqual(memory.places.byName('quarry').spot, { x: 9, y: 40, z: 9 });
    assert.deepEqual(bank.recallPlace('quarry'), [9, 40, 9]);
    assert.equal(bank.recallPlace('nowhere'), undefined);
});

test('world_memory: true turns it on, installed before fair play, which sees with its eyes, per world, and saves it', async () => {
    const w = fixtureWorld({ min: [-16, -4, -16], max: [16, 16, 16] });
    w.fill('stone', [-16, 0, -16], [16, 0, 16]);
    w.set('chest', 3, 1, 3);
    w.fill('stone', [5, 1, -3], [5, 3, 3]);
    w.set('sand', 8, 1, 0);                          // behind the wall
    const bot = stubBot(w);
    bot._client = new EventEmitter();
    bot.game = { gameMode: 'survival', dimension: 'overworld', minY: -64, height: 384 };
    bot.worldIdentity = 'w1';
    bot.chat = () => {};
    bot.entity.onGround = true;
    const agent = {
        name: 'Fairy', bot, task: null, openChat: () => {}, memory_bank: new MemoryBank(),
        prompter: { profile: {}, getInitModes: () => ({}) },
        actions: { runAction: async () => ({ success: true, text: 'done', message: 'done' }) },
    };
    initModes(agent);
    const memoryDir = tempDir('fair-memory-');
    // Seeing all around: the chest and the sand are on different sides of the bot.
    const config = { fair_play: 'custom', fair_play_custom: { fov_degrees: 360 }, world_memory: true, host: 'localhost', port: 1 };
    installWorldMemory(agent, { config, memoryDir, perceptionOptions: { ...NO_BUDGETS }, links: memoryLinks });
    const handle = installFairPlay(agent, { config, perceptionOptions: { ...NO_BUDGETS } });
    try {
        assert.ok(storeOf(agent), 'world memory is open');
        assert.equal(storeOf(agent).scope, 'world:w1/overworld');
        recorderOf(agent).tick({ budgetMs: Infinity });
        assert.equal(storeOf(agent).cells.read(3, 1, 3), 'chest');
        assert.equal(storeOf(agent).cells.read(8, 1, 0), null, 'the sand behind the wall was not seen');

        // The model's commands answer from it.
        assert.match(getCommand('!recall').perform(agent, 'chest'), /^REMEMBERED chest \(nearest first\)\n- at 3, 1, 3/);
        assert.match(getCommand('!recall').perform(agent, 'sand'), /^You don't remember any "sand"/);
        assert.match(getCommand('!places').perform(agent), /an unnamed site near 3, 1, 3: chest 1/);
        assert.equal(getCommand('!namePlace').perform(agent, 'hut'), 'This place is now called "hut".');
        agent.memory_bank.rememberPlace('door', 1, 1, 1);
        assert.equal(storeOf(agent).places.byName('door').kind, 'named', 'a saved spot inside a named site is a place of its own');
        assert.deepEqual(agent.memory_bank.recallPlace('door'), [1, 1, 1]);
        // A routed trip asks the same places (agent.memory, memory/route_memory.js).
        assert.equal(agent.memory.enabled, true);
        assert.deepEqual(agent.memory.placesNear(0, 0, 10).map(place => place.name), ['door', 'hut']);

        // A new dimension gets a memory of its own; the old one is saved on the way out.
        bot.game.dimension = 'the_nether';
        bot.emit('spawn');
        assert.equal(storeOf(agent).scope, 'world:w1/the_nether');
        assert.equal(storeOf(agent).cells.read(3, 1, 3), null);
        assert.equal(existsSync(path.join(scopeDir(memoryDir, 'world:w1/overworld'), 'things.json')), true);
        assert.equal(openMemory({ baseDir: memoryDir, scope: 'world:w1/overworld' }).places.byName('hut').id, 1);
    } finally {
        bot.emit('end');
        setWorldQueries(null);
    }
});

test('what the bot remembers is saved when the process exits before the connection\'s end reaches memory', async () => {
    // The agent exits from its own listener on the connection's end, and when it is asked to stop; memory's
    // listener on the end never runs then. A child process stands in for the agent's.
    const { spawnSync } = await import('node:child_process');
    const { pathToFileURL } = await import('node:url');
    const memoryDir = tempDir('exit-memory-');
    const from = file => JSON.stringify(pathToFileURL(path.resolve(file)).href);
    const script = `
        import { EventEmitter } from 'node:events';
        import { fixtureWorld, stubBot, NO_BUDGETS } from ${from('tests/helpers/fixture_world.js')};
        import { installWorldMemory } from ${from('src/agent/memory/install.js')};
        import { recorderOf } from ${from('src/agent/memory/handle.js')};
        const w = fixtureWorld({ min: [-16, -4, -16], max: [16, 16, 16] });
        w.fill('stone', [-16, 0, -16], [16, 0, 16]);
        w.set('chest', 3, 1, 3);
        const bot = stubBot(w);
        bot._client = new EventEmitter();
        bot.game = { gameMode: 'survival', dimension: 'overworld', minY: -64, height: 384 };
        bot.worldIdentity = 'w1';
        bot.entity.onGround = true;
        bot.once('end', () => process.exit(1)); // the agent's own listener, added first
        const agent = { name: 'Plain', bot, actions: {} };
        installWorldMemory(agent, { config: { world_memory: true }, memoryDir: ${JSON.stringify(memoryDir)},
            perceptionOptions: { ...NO_BUDGETS }, saveEveryMs: 3_600_000 });
        recorderOf(agent).tick({ budgetMs: Infinity });
        bot.emit('end');
    `;
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
    assert.equal(child.status, 1, child.stderr);
    const memory = openMemory({ baseDir: memoryDir, scope: 'world:w1/overworld' });
    assert.equal(memory.cells.read(3, 1, 3), 'chest', 'the chest seen before the exit was saved');
});

test('with fair play off, world_memory still records only what was in view, and brings nothing else of fair play', async () => {
    const w = fixtureWorld({ min: [-16, -4, -16], max: [16, 16, 16] });
    w.fill('stone', [-16, 0, -16], [16, 0, 16]);
    w.set('chest', 3, 1, 3);
    w.set('chest', -3, 1, -3);                       // behind the bot: memory sees all round
    w.fill('stone', [5, 1, -3], [5, 3, 3]);
    w.set('sand', 8, 1, 0);                          // behind the wall
    const bot = stubBot(w);
    bot._client = new EventEmitter();
    bot.game = { gameMode: 'creative', dimension: 'overworld', minY: -64, height: 384 };
    bot.worldIdentity = 'w2';
    const said = [];
    bot.chat = message => said.push(message);
    bot.entity.onGround = true;
    const agent = {
        name: 'Plain', bot, task: null, openChat: () => {}, memory_bank: new MemoryBank(),
        prompter: { profile: {}, getInitModes: () => ({}) },
        actions: { runAction: async () => ({ success: true, text: 'done', message: 'done' }) },
    };
    initModes(agent);
    const memoryDir = tempDir('plain-memory-');
    const config = { fair_play: 'off', world_memory: true, host: 'localhost', port: 1 };
    assert.equal(installFairPlay(agent, { config }), null, 'fair play is off');
    const handle = installWorldMemory(agent, { config, memoryDir, perceptionOptions: { ...NO_BUDGETS } });
    try {
        assert.equal(agent.worldMemory, handle);
        assert.equal(installWorldMemory(agent, { config, memoryDir }), handle, 'opened once');
        assert.equal(handle.rules.fov_degrees, 360, 'all round the bot');
        assert.equal(handle.rules.sight, 'rays', 'but never through a wall');
        recorderOf(agent).tick({ budgetMs: Infinity });
        assert.equal(storeOf(agent).cells.read(3, 1, 3), 'chest');
        assert.equal(storeOf(agent).cells.read(-3, 1, -3), 'chest');
        assert.equal(storeOf(agent).cells.read(8, 1, 0), null, 'the sand behind the wall was not seen');
        assert.match(getCommand('!recall').perform(agent, 'chest'), /^REMEMBERED chest \(nearest first\)/);

        // Code outside memory asks the handle's questions, and finds no store or recorder to reach into.
        assert.deepEqual(Object.keys(handle).sort(), [...HANDLE_KEYS].sort(), 'the handle holds the documented keys and no others');
        assert.equal(handle.isOpen, true);
        assert.equal(handle.dir, storeOf(agent).dir);
        assert.equal(handle.blockAt(3, 1, 3), 'chest');
        assert.equal(handle.blockAt(8, 1, 0), null);
        assert.deepEqual(handle.nearestBlocks(['chest'], { x: 0, y: 1, z: 0 }, { limit: 2 }).map(hit => hit.name), ['chest', 'chest']);
        assert.equal(handle.thingsWithin({ x: 2, y: 0, z: 2 }, { x: 4, y: 2, z: 4 }).length, 1);
        assert.equal(handle.viewTakenIn, recorderOf(agent).viewTakenIn);

        // Nothing else of fair play: world.js answers as the stock bot does, slash commands go out, and a
        // creative bot is not stopped.
        assert.equal(agent.fairPlay, undefined);
        assert.equal(worldQueries().blockAt(bot, new Vec3(8, 1, 0))?.name, 'sand', 'world.js still sees the sand');
        bot.chat('/time set day');
        assert.deepEqual(said, ['/time set day']);
        assert.equal((await agent.actions.runAction('action:test', async () => {})).message, 'done');
        // Change notes go only on a result the model reads: a mode's, a goal's or a resumed action's is never shown to it.
        const withNotes = handle.withNotes;
        handle.withNotes = result => ({ ...result, message: `${result.message}\nNoticed: a note` });
        try {
            assert.equal((await agent.actions.runAction('mode:torch_placing', async () => {})).message, 'done');
            assert.equal((await agent.actions.runAction('npc:returnHome', async () => {})).message, 'done');
            assert.equal((await agent.actions.runAction('action:test', async () => {})).message, 'done\nNoticed: a note');
            // Nor is the result of an action run again from idle.
            assert.equal((await agent.actions.runAction('action:followPlayer', async () => {}, { resume: true, resumed: true })).message, 'done');
        } finally { handle.withNotes = withNotes; }
    } finally {
        bot.emit('end');
        setWorldQueries(null);
    }
});

test('memory\'s commands say the bot is not in the world while it has no position', () => {
    const w = fixtureWorld({ min: [-8, -4, -8], max: [8, 8, 8] });
    w.fill('stone', [-8, 0, -8], [8, 0, 8]);
    w.set('chest', 3, 1, 3);
    const bot = stubBot(w);
    bot._client = new EventEmitter();
    bot.game = { gameMode: 'survival', dimension: 'overworld', minY: -64, height: 384 };
    bot.worldIdentity = 'w6';
    bot.chat = () => {};
    const agent = {
        name: 'NoPosition', bot, task: null, openChat: () => {}, memory_bank: new MemoryBank(),
        prompter: { profile: {}, getInitModes: () => ({}) },
        actions: { runAction: async () => ({ success: true, text: 'done', message: 'done' }) },
    };
    initModes(agent);
    const config = { fair_play: 'off', world_memory: true, host: 'localhost', port: 1 };
    installWorldMemory(agent, { config, memoryDir: tempDir('no-position-memory-'), perceptionOptions: { ...NO_BUDGETS } });
    const entity = bot.entity;
    try {
        // Before the bot spawns, or while it respawns, it stands nowhere: nothing can be told from where it is.
        for (const noPosition of [null, { id: 1 }]) {
            bot.entity = noPosition;
            assert.equal(recallCommand.perform(agent, 'chest'), 'You are not in the world right now.');
            assert.equal(placesCommand.perform(agent), 'You are not in the world right now.');
            assert.equal(namePlaceCommand.perform(agent, 'here'), 'You are not in the world right now.');
            assert.equal(rememberToldPlaceCommand.perform(agent, 'farm', '10 64 10'), 'You are not in the world right now.');
        }
    } finally {
        bot.entity = entity;
        bot.emit('end');
    }
});

test('memory\'s !recall stays shown with the map off, and passes the map a spot', async () => {
    const { blacklistCommands, getCommand, isCommandHidden, registerCommand } = await import('../../src/agent/commands/index.js');
    const { topographyList } = await import('../../src/agent/commands/topography.js');
    const map = topographyList.find(command => command.name === '!mapRecall');
    const taken = getCommand('!recall');
    blacklistCommands(['!recall']);
    registerCommand(recallCommand);
    const perform = map.perform;
    map.perform = (agent, x, z) => `the map at ${x}, ${z}`;
    try {
        const agent = name => ({ prompter: { profile: { cartography_enabled: name === 'on' } }, worldMemory: null, bot: { entity: { position: { x: 0, y: 64, z: 0 } } } });
        assert.equal(isCommandHidden(agent('off'), '!recall'), false, 'the map being off does not hide memory\'s command');
        assert.equal(isCommandHidden(agent('off'), '!overview'), true, 'it still hides the map\'s own');
        assert.equal(recallCommand.perform(agent('on'), '120 -40'), 'the map at 120, -40');
        assert.equal(recallCommand.perform(agent('on'), '120, -40'), 'the map at 120, -40');
        assert.match(recallCommand.perform(agent('off'), '120 -40'), /World memory is off/, 'with the map off a spot is asked of memory');
        assert.match(recallCommand.perform(agent('on'), 'sand'), /World memory is off/, 'anything else is asked of memory');

        // The map's own checks go with the question, as they would for !mapRecall itself.
        const inNether = { ...agent('on'), bot: { entity: { position: { x: 0, y: 64, z: 0 } }, game: { dimension: 'the_nether' } } };
        assert.match(recallCommand.perform(inNether, '120 -40'), /^Terrain data is only available in the overworld/,
            'outside the overworld the map is not asked, so the model never gets the overworld\'s ground for the Nether');
        const blocked = { ...agent('on'), blocked_actions: ['!mapRecall'] };
        assert.match(recallCommand.perform(blocked, '120 -40'), /World memory is off/, 'a blocked !mapRecall is not reached through !recall');
    } finally {
        map.perform = perform;
        blacklistCommands(['!recall']);
        if (taken) registerCommand(taken);
    }
});
