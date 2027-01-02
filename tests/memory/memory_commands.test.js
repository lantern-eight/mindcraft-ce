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
import { worldQueries } from '../../src/agent/library/world_queries.js';
import { ask, run } from '../../src/agent/framework/index.js';
import { LOOK_ROUND } from '../../src/agent/perception/points.js';
import { ROUTE_MEMORY } from '../../src/agent/library/points.js';
import { fairPlayAsAtStart } from '../helpers/fair_play_at_start.js';
import { MemoryBank } from '../../src/agent/memory_bank.js';
import { savedPlacesOf } from '../../src/agent/points.js';
import { openMemory } from '../../src/agent/memory/store.js';
import { scopeDir } from '../../src/agent/scope/files.js';
import { installWorldMemory, placeBank } from '../../src/agent/memory/install.js';
import { goToPlace, lastSeenText, namePlace, namePlaceCommand, placesCommand, placesText, recallCommand, recallText, rememberToldPlaceCommand } from '../../src/agent/memory/commands.js';
import { STORE, recorderOf, storeOf } from '../../src/agent/memory/handle.js';
import { newsOf } from '../../src/agent/memory/news.js';
import { NEWS } from '../../src/agent/turn/points.js';
import { SIGHT_KINDS } from '../../src/agent/memory/sight_kinds.js';
import { actionsOver } from '../helpers/actions.js';
import { attach } from '../helpers/attach.js';
import { asRead } from '../helpers/news.js';
import { tempDir } from '../helpers/temp_dir.js';
import { answerPage } from '../../src/agent/page/points.js';

// The handle's public keys: its parts, and the questions code outside memory asks (docs/world-memory.md).
const HANDLE_KEYS = ['perception', 'navigator', 'scope', 'rules', 'save',
    'isOpen', 'dir', 'blockAt', 'seenOpen', 'tagOf', 'ownerOf', 'belongsToSomeone', 'nearestBlocks', 'lookedAt', 'hasCells', 'herdsNear', 'eachCell',
    'contentsAt', 'thingsWithin', 'findItem', 'placeAt', 'placeNamed', 'placesNear', 'openingsNear', 'home', 'isOwn', 'ownThings', 'fieldsNear', 'takeInView'];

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
    assert.equal(sand[1], '- sand x6 at 0, 63, -30: 30 blocks north, seen 10 minutes ago');
    assert.equal(sand.length, 2);

    const chest = recall('chest').split('\n');
    assert.match(chest[1], /^- at 20, 64, 2: 20 blocks east, seen 10 minutes ago, about \d+ seconds on foot by a way you know; inside 10 minutes ago: iron_ingot 30, bread 4$/);
    assert.equal(chest.length, 3);

    assert.match(recall('containers'), /- chest at 20, 64, 2.*\n- furnace at 21, 64, 4.*\n- chest at 22, 64, 2/);
    assert.match(recall('doors'), /- oak_door at 24, 64, 3/);

    const iron = recall('iron');
    assert.match(iron, /^IN CONTAINERS YOU LOOKED INTO\n- chest at 20, 64, 2: iron_ingot 30 \(looked 10 minutes ago\), 20 blocks east, about \d+ seconds on foot/);
    assert.match(recall('diamond_ore'), /- diamond_ore x1 at 3, 12, -40: \d+ blocks north/);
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

test('a name the bot doesn\'t know is answered with the nearest places it does know, named or not, and what is at each', async () => {
    const nothing = openMemory({ baseDir: tempDir('recall-'), scope: 'world:nowhere/overworld' });
    const bot = { entity: { position: HERE } }, goTo = () => assert.fail('it walks nowhere');
    const ask = async memory => (await goToPlace({ bot, worldMemory: { [STORE]: memory } }, ' base ', { goTo })).text;
    assert.equal(await ask(nothing), 'You don\'t know a place called "base". You know of no place yet.');
    assert.equal(lastSeenText(nothing, HERE, { place: 'base' }), null);

    const { memory } = filled();
    const site = 'an unnamed site near 22, 64, 4: chest 2, furnace 1, oak_door 1, red_bed 1 (22 blocks east)';
    assert.equal(await ask(memory), `You don't know a place called "base". The nearest places you know: ${site}.`);
    assert.equal(lastSeenText(memory, HERE, { place: 'base' }), `The nearest places you know: ${site}.`);

    memory.places.remember('mine', { x: -50, y: 30, z: 0 });
    memory.places.tell('village', { x: 300, y: null, z: 0 }, { by: 'Steve' });
    memory.places.tell('island', { x: 900, y: null, z: 0 });
    memory.places.noteThing({ x: 0, y: 64, z: -80 });       // where a chest stood once
    assert.match(await ask(memory), new RegExp(`The nearest places you know: ${site.replace(/[()]/g, '\\$&')}; "mine" near -50, 30, 0: nothing remembered there \\(61 blocks west\\); `
        + '"village" \\(told by Steve [^,]*, not seen yet\\) at 300, \\?, 0: 300 blocks east\\. !places lists more\\.$'));
    for (const [i, name] of ['loom', 'bell', 'lectern', 'grindstone'].entries()) memory.places.noteThing(memory.things.see({ x: 24, y: 64, z: 4 + i }, name).thing);
    assert.match(await ask(memory), /: chest 2, bell 1, furnace 1, grindstone 1, lectern 1, loom 1 and 2 other kinds \(/);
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

test('a village and a cave opening are answered as such', () => {
    const { memory, now } = filled();
    const recall = what => recallText(memory, HERE, what, { now });
    assert.match(recall('village'), /^You don't remember any "village"/);
    for (const [name, x] of [['oak_door', 120], ['white_bed', 124], ['bell', 130]]) {
        memory.cells.write(x, 64, 0, name);
        memory.places.noteThing(memory.things.see({ x, y: 64, z: 0 }, name).thing);
    }
    assert.equal(recall('village'), 'VILLAGES YOU HAVE SEEN (nearest first)\n- a village near 125, 64, 0: bell 1, oak_door 1, white_bed 1 (125 blocks east)');
    assert.match(placesText(memory, HERE, { now }), /- a village near 125, 64, 0/);
    memory.places.noteOpening({ x: 0, y: 64, z: -40, down: true });
    memory.places.noteOpening({ x: 90, y: 70, z: 0 });
    now.advance(120_000);
    assert.equal(recall('caves'), 'CAVE OPENINGS YOU HAVE SEEN (nearest first)\n- at 0, 64, -40: 40 blocks north, seen 2 minutes ago, going down\n- at 90, 70, 0: 90 blocks east, seen 2 minutes ago');
    assert.equal(recall('cave'), recall('cave_openings'));
});
    assert.match(placesText(empty, HERE), /^You don't know of any places yet\./);
});

test('a place that has changed is told once to the model at work and once to the Brain', () => {
    const { memory, now } = filled();
    const agent = { bot: { entity: { position: HERE } } };
    attach(agent, ctx => ctx.register(NEWS, { name: 'memory', fresh: () => newsOf(memory) }));
    const result = { success: true, text: 'You have reached the base.', message: 'You have reached the base.' };
    assert.equal(asRead(agent, result), result, 'nothing noticed: the result is untouched');
    memory.changes.see({ x: 20, y: 64, z: 2, before: 'chest', after: 'air', place: 1, lookedBefore: true });
    now.advance(2000);
    memory.changes.settle();
    assert.equal(asRead(agent, result).text, 'You have reached the base.\nNoticed at a site near 20, 64, 2: Gone: chest 1.');
    assert.equal(asRead(agent, result), result, 'each note is passed on once');
    assert.equal(asRead(agent, 'Periodic status', 'brain'), 'Periodic status\nNoticed at a site near 20, 64, 2: Gone: chest 1.');
    assert.deepEqual(newsOf(null), [], 'with no world open there is nothing to tell');
    // Of all there is to tell it goes first.
    memory.changes.see({ x: 20, y: 64, z: 2, before: 'furnace', after: 'air', place: 1, lookedBefore: true });
    now.advance(2000);
    memory.changes.settle();
    const rarest = Math.max(...SIGHT_KINDS.flatMap(({ rarity }) => (typeof rarity === 'number' ? [rarity] : [])));
    assert.ok(newsOf(memory)[0].rarity > rarest, `over ${rarest}`);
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

test('world_memory: true turns it all on through the fair-play installer, per world, and saves it', async () => {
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
    const handle = fairPlayAsAtStart(agent, { config, memoryDir, perceptionOptions: { ...NO_BUDGETS } });
    try {
        assert.ok(storeOf(agent), 'world memory is open');
        assert.equal(storeOf(agent).scope, 'world:w1/overworld');
        recorderOf(agent).tick({ budgetMs: Infinity });
        assert.equal(storeOf(agent).cells.read(3, 1, 3), 'chest');
        assert.equal(storeOf(agent).cells.read(8, 1, 0), null, 'the sand behind the wall was not seen');

        // The model's commands answer from it.
        assert.match(getCommand('!recall', agent).perform(agent, 'chest'), /^REMEMBERED chest \(nearest first\)\n- at 3, 1, 3/);
        assert.match(getCommand('!recall', agent).perform(agent, 'sand'), /^You don't remember any "sand"/);
        assert.match(getCommand('!places', agent).perform(agent), /an unnamed site near 3, 1, 3: chest 1/);
        assert.equal(getCommand('!namePlace', agent).perform(agent, 'hut'), 'This place is now called "hut".');
        savedPlacesOf(agent).rememberPlace('door', 1, 1, 1);
        assert.equal(storeOf(agent).places.byName('door').kind, 'named', 'a saved spot inside a named site is a place of its own');
        assert.deepEqual(savedPlacesOf(agent).recallPlace('door'), [1, 1, 1]);
        assert.deepEqual(agent.memory_bank.recallPlace('door'), [1, 1, 1], 'and the agent\'s own bank holds it too');
        // A routed trip asks the same places (memory/route_memory.js).
        const routes = ask(agent, ROUTE_MEMORY);
        assert.equal(routes.enabled, true);
        assert.deepEqual(routes.placesNear(0, 0, 10).map(place => place.name), ['door', 'hut']);

        // A new dimension gets a memory of its own; the old one is saved on the way out.
        bot.game.dimension = 'the_nether';
        bot.emit('spawn');
        assert.equal(storeOf(agent).scope, 'world:w1/the_nether');
        assert.equal(storeOf(agent).cells.read(3, 1, 3), null);
        assert.equal(existsSync(path.join(scopeDir(memoryDir, 'world:w1/overworld'), 'things.json')), true);
        assert.equal(openMemory({ baseDir: memoryDir, scope: 'world:w1/overworld' }).places.byName('hut').id, 1);
    } finally {
        bot.emit('end');
    }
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
    // Mineflayer's own open, and the window it gives back.
    bot.openBlock = async () => ({ inventoryStart: 27, containerItems: () => [{ name: 'bread', count: 5 }] });
    const agent = {
        name: 'Plain', bot, task: null, openChat: () => {}, memory_bank: new MemoryBank(),
        prompter: { profile: {}, getInitModes: () => ({}) },
        actions: actionsOver(() => agent, async () => ({ success: true, text: 'done', message: 'done' })),
    };
    initModes(agent);
    const memoryDir = tempDir('plain-memory-');
    const config = { fair_play: 'off', world_memory: true, host: 'localhost', port: 1 };
    assert.equal(fairPlayAsAtStart(agent, { config, memoryDir }), null, 'fair play is off');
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
        // The page's map cut "below its head": what is right over the head is left out, what is beside the head is not.
        for (const [x, y, name] of [[0, 3, 'stone'], [1, 2, 'gravel']]) storeOf(agent).cells.write(x, y, 0, name);
        const { result: map } = await answerPage(agent, 'memory_map', { radius: 16, cut: true });
        const heights = Buffer.from(map.heights, 'base64'), heightAt = (x, z) => heights.readInt16LE(2 * ((z - map.z) * map.size + x - map.x));
        assert.deepEqual([heightAt(0, 0) < 3, heightAt(1, 0)], [true, 2]);
        assert.match(getCommand('!recall', agent).perform(agent, 'chest'), /^REMEMBERED chest \(nearest first\)/);
        // Whatever opens a container, memory hears of it and notes what is inside.
        await bot.openBlock(bot.blockAt(new Vec3(3, 1, 3)));
        assert.deepEqual(storeOf(agent).things.get(3, 1, 3).contents.items, { bread: 5 });

        // Code outside memory asks the handle's questions, and finds no store or recorder to reach into.
        assert.deepEqual(Object.keys(handle).sort(), [...HANDLE_KEYS].sort(), 'the handle holds the documented keys and no others');
        assert.equal(handle.isOpen, true);
        assert.equal(handle.dir, storeOf(agent).dir);
        assert.equal(handle.blockAt(3, 1, 3), 'chest');
        assert.equal(handle.blockAt(8, 1, 0), null);
        assert.deepEqual(handle.nearestBlocks(['chest'], { x: 0, y: 1, z: 0 }, { limit: 2 }).map(hit => hit.name), ['chest', 'chest']);
        assert.equal(handle.thingsWithin({ x: 2, y: 0, z: 2 }, { x: 4, y: 2, z: 4 }).length, 1);
        assert.equal(await handle.takeInView(), true);

        // Nothing else of fair play: world.js answers as the stock bot does, slash commands go out, and a
        // creative bot is not stopped.
        assert.equal(agent.fairPlay, undefined);
        assert.equal(worldQueries(bot).blockAt(bot, new Vec3(8, 1, 0))?.name, 'sand', 'world.js still sees the sand');
        bot.chat('/time set day');
        assert.deepEqual(said, ['/time set day']);
        assert.equal((await agent.actions.runAction('action:test', async () => {})).message, 'done');
        // What memory has to tell goes under what a model reads, and not under an action's own result, which a
        // mode's or a reflex's action would throw away.
        storeOf(agent).changes.note('The mill is gone.');
        assert.equal((await agent.actions.runAction('action:test', async () => {})).message, 'done');
        assert.equal(asRead(agent, 'done'), 'done\nThe mill is gone.');
        // What a look round answers with is not told again to the one who reads it, and to the other it is.
        const looked = run(agent, LOOK_ROUND, () => [], { since: 0 }).join('\n');
        assert.match(looked, /^Standing there: 2 chest \(the nearest 4 blocks [a-z-]+\)\.$/);
        assert.equal(asRead(agent, looked), looked);
        assert.match(asRead(agent, 'done', 'brain'), /^done\nThe mill is gone\.\nYou came across 2 chest at [-\d, ]+: 4 blocks [a-z-]+\.$/);
        assert.equal(run(agent, LOOK_ROUND, () => ['More.'], { since: Infinity }).join(), 'More.');
    } finally {
        bot.emit('end');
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

test('a profile\'s own world_memory turns memory on or off for its bot, over the settings', () => {
    const w = fixtureWorld({ min: [-8, -4, -8], max: [8, 8, 8] });
    w.fill('stone', [-8, 0, -8], [8, 0, 8]);
    const open = (profile, world_memory) => {
        const bot = stubBot(w);
        bot._client = new EventEmitter();
        bot.game = { gameMode: 'survival', dimension: 'overworld', minY: -64, height: 384 };
        bot.worldIdentity = 'w7';
        bot.chat = () => {};
        const agent = {
            name: 'OwnProfile', bot, task: null, openChat: () => {}, memory_bank: new MemoryBank(),
            prompter: { profile, getInitModes: () => ({}) },
            actions: { runAction: async () => ({ success: true, text: 'done', message: 'done' }) },
        };
        initModes(agent);
        const config = { fair_play: 'off', world_memory, host: 'localhost', port: 1 };
        const handle = installWorldMemory(agent, { config, memoryDir: tempDir('profile-memory-'), perceptionOptions: { ...NO_BUDGETS } });
        bot.emit('end');
        return handle;
    };
    assert.equal(open({ world_memory: false }, true), null, 'the profile turns it off');
    assert.ok(open({ world_memory: true }, false), 'the profile turns it on');
    assert.ok(open({}, true), 'without a word in the profile, the settings say');
});

test('memory\'s !recall stays shown with the map off, and passes the map a spot', async () => {
    const { isCommandHidden } = await import('../../src/agent/commands/index.js');
    const { topographyList } = await import('../../src/agent/commands/topography.js');
    const map = topographyList.find(command => command.name === '!mapRecall');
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
    }
});
