// SPDX-License-Identifier: CC0-1.0
// Good-neighbor rules: protected areas a player marks in game. What a player types is read here before any
// model sees it, the areas are kept per world, nothing is broken inside one, and routes go round one when the
// way round is short. Stand-in bots and hand-built worlds. No server, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import pf from 'mineflayer-pathfinder';
import Vec3 from 'vec3';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { planRoute, walkerBot } from '../helpers/walker_bot.js';
import { AREA_PRICE, areaPrices, loadAreaBook, parseAreaWord } from '../../src/agent/neighbor/areas.js';
import { compileArea, createProtector } from '../../src/agent/neighbor/protect.js';
import { installGoodNeighbor } from '../../src/agent/neighbor/install.js';
import { placeCostAt } from '../../src/agent/library/route_search.js';
import { tempDir } from '../helpers/temp_dir.js';
import { handling } from '../helpers/turn.js';

const freshDir = () => tempDir('neighbor-areas-');

test('what a player types: a box by two corners, a circle by its middle, or a circle round where the bot stands', () => {
    assert.deepEqual(parseAreaWord('!protectArea Base 40 90 40 0 60 0'),
        { add: { name: 'Base', min: { x: 0, y: 60, z: 0 }, max: { x: 40, y: 90, z: 40 } } });
    assert.deepEqual(parseAreaWord('!protectArea "My Garden" 100 -20 16'), { add: { name: 'My Garden', x: 100, z: -20, radius: 16 } });
    assert.deepEqual(parseAreaWord('  !protectarea Camp 12 '), { add: { name: 'Camp', radius: 12, here: true } });
    assert.deepEqual(parseAreaWord('!unprotectArea "My Garden"'), { remove: 'My Garden' });
    assert.deepEqual(parseAreaWord('!unprotectArea Base'), { remove: 'Base' });
    // Brackets, as a command is written for the model, are no part of the name.
    assert.deepEqual(parseAreaWord('!unprotectArea(garden)'), { remove: 'garden' });
    assert.deepEqual(parseAreaWord('!unprotectArea("My Garden")'), { remove: 'My Garden' });
    assert.deepEqual(parseAreaWord('!unprotectArea [Base],'), { remove: 'Base' });
    assert.deepEqual(parseAreaWord('!protectedAreas'), { list: true });
    // Anything else is not for this listener.
    for (const other of ['protect my base please', '!protectAreaNow Base 5', '!allowBreak 1 2 3', '', null]) assert.equal(parseAreaWord(other), null);
});

test('a word that can\'t be used is answered with how to say it', () => {
    for (const bad of ['!protectArea', '!protectArea 12', '!protectArea Base', '!protectArea Base 1 2', '!protectArea Base 1 2 3 4', '!protectArea Base 1 2 3 4 5 6 7']) {
        assert.match(parseAreaWord(bad).error, /^Say it as !protectArea <name> <radius>/, bad);
    }
    // A name that ends in a number goes in quotes, and the answer to one that wasn't says so.
    assert.match(parseAreaWord('!protectArea house 2 5').error, /in quotes: !protectArea "Plot 1" 12/);
    assert.deepEqual(parseAreaWord('!protectArea "house 2" 5'), { add: { name: 'house 2', radius: 5, here: true } });
    assert.deepEqual(parseAreaWord('!protectArea "Plot 1" 50 60 10'), { add: { name: 'Plot 1', x: 50, z: 60, radius: 10 } });
    assert.deepEqual(parseAreaWord('!protectArea("Plot 1", 50, 60, 10)'), { add: { name: 'Plot 1', x: 50, z: 60, radius: 10 } });
    assert.deepEqual(parseAreaWord('!unprotectArea "Plot 1"'), { remove: 'Plot 1' });
    assert.match(parseAreaWord('!protectArea Base 0').error, /radius of 1 to 256/);
    assert.match(parseAreaWord('!protectArea Base 10 10 900').error, /radius of 1 to 256/);
    assert.match(parseAreaWord('!protectArea Base 0 0 0 2000 10 10').error, /at most 512 blocks a side/);
    assert.match(parseAreaWord('!unprotectArea').error, /^Say which: !unprotectArea <name>/);
});

test('the areas are kept per world, by name, and are there after a restart', () => {
    const dir = freshDir();
    const book = loadAreaBook(dir, { scope: 'world:test/overworld' });
    assert.deepEqual(book.list(), []);
    assert.deepEqual(book.add({ name: 'Base', min: { x: 0, y: 60, z: 0 }, max: { x: 40, y: 90, z: 40 } }, { by: 'Alice' }), { replaced: false });
    assert.deepEqual(book.add({ name: 'Garden', x: 100, z: -20, radius: 16 }, { by: 'Bob' }), { replaced: false });
    // Said again under the same name, whatever the capitals: it moves.
    assert.deepEqual(book.add({ name: 'garden', x: 110, z: -20, radius: 8 }, { by: 'Alice' }), { replaced: true });
    assert.deepEqual(book.list().map(area => [area.name, area.by]), [['Base', 'Alice'], ['garden', 'Alice']]);
    assert.equal(book.compiled().length, 2);
    assert.equal(book.compiled()[1].contains({ x: 110, y: 5, z: -20 }), true);
    assert.equal(book.compiled()[1].contains({ x: 100, y: 5, z: -20 }), false, 'where it was before');
    book.save();

    const again = loadAreaBook(dir, { scope: 'world:test/overworld' });
    assert.deepEqual(again.list().map(area => area.name), ['Base', 'garden']);
    assert.equal(again.remove('BASE'), true);
    assert.equal(again.remove('Base'), false, 'already gone');
    again.save();
    assert.deepEqual(loadAreaBook(dir, { scope: 'world:test/overworld' }).list().map(area => area.name), ['garden']);
    // Another world, or the Nether of this one, has its own.
    assert.deepEqual(loadAreaBook(dir, { scope: 'world:test/the_nether' }).list(), []);
});

test('no more than a handful are kept', () => {
    const book = loadAreaBook(freshDir(), { scope: 's' });
    for (let i = 0; i < 32; i++) assert.equal(book.add({ name: `a${i}`, x: i * 100, z: 0, radius: 4 }).error, undefined);
    assert.match(book.add({ name: 'one more', x: 0, z: 0, radius: 4 }).error, /32 protected areas/);
    assert.deepEqual(book.add({ name: 'a3', x: 5, z: 5, radius: 4 }), { replaced: true }, 'one of them can still be moved');
});

test('the rule reads the areas as they are now: one marked later protects from then on', () => {
    const world = fixtureWorld({ min: [-8, -4, -8], max: [8, 8, 8] });
    world.fill('stone', [-8, 0, -8], [8, 0, 8]);
    const areas = [];
    const read = (x, y, z) => { const id = world.getStateId(x, y, z); return id == null ? null : { name: world.registry.blocksByStateId[id].name, placedLeaves: null }; };
    const protector = createProtector({ read, areas: () => areas });
    const stone = { name: 'stone', position: { x: 2, y: 0, z: 2 } };
    assert.equal(protector.refusal(stone), null);
    areas.push(compileArea({ name: 'Garden', x: 2, z: 2, radius: 3 }));
    assert.deepEqual(protector.refusal(stone), { why: 'area', text: 'it is inside the protected area "Garden"' });
    areas.length = 0;
    assert.equal(protector.refusal(stone), null);
});

test('a route pays once to go into a protected area, in the bot\'s dimension only', () => {
    const areas = [compileArea({ name: 'Garden', min: { x: 4, y: 0, z: -2 }, max: { x: 8, y: 10, z: 2 } }), compileArea({ name: 'Hall', x: 50, z: 50, radius: 4, dimension: 'the_nether' })];
    let dimension = 'minecraft:overworld';
    const prices = areaPrices(() => areas, () => dimension);
    assert.equal(prices.priceAt(6, 1, 0), AREA_PRICE);
    assert.equal(prices.priceAt(7, 1, 1), AREA_PRICE, 'level inside: a step from one cell of it to another pays nothing');
    assert.equal(prices.priceAt(3, 1, 0), 0);
    assert.equal(prices.priceAt(50, 1, 50), 0, 'the Nether\'s area is not here');
    dimension = 'the_nether';
    assert.equal(prices.priceAt(50, 1, 50), AREA_PRICE);
    assert.equal(prices.priceAt(6, 1, 0), AREA_PRICE, 'an area with no dimension given holds in each');
});

/** An agent over a walker bot, as the installer needs it, with what it says in chat kept. */
function agentOn(world, { at = [0, 1, 0] } = {}) {
    const bot = walkerBot(world, { at });
    bot.dig = async () => {};
    bot.game = { dimension: 'overworld' };
    const said = [];
    return { agent: { bot, name: 'Bot', handleMessage: handling(async () => false), openChat: text => said.push(text) }, bot, said };
}
const openField = () => {
    const world = fixtureWorld({ min: [-32, -4, -32], max: [32, 16, 32] });
    world.fill('stone', [-32, 0, -32], [32, 0, 32]);
    return world;
};
const CONFIG = { fair_play: 'off', host: 'localhost', port: 25565, world_id: 'areas-test',
    good_neighbor: { protect_builds: true, protect_chests: false, protect_animals: false, protect_players: false, protected_areas: [{ name: 'Spawn', x: -20, z: -20, radius: 4 }] } };

test('a player marks an area in chat: nothing is broken in it, routes go round it, and it is there after a restart', async () => {
    const world = openField();
    const areasDir = freshDir();
    const { agent, bot, said } = agentOn(world);
    const on = installGoodNeighbor(agent, { config: CONFIG, areasDir });
    try {
        const stone = () => bot.blockAt(new Vec3(6, 0, 0));
        await bot.dig(stone());
        assert.equal(await agent.handleMessage('Alice', '!protectArea Garden 4 0 -3 8 10 3'), true, 'the model never sees it');
        assert.equal(said.at(-1), 'Okay, Alice: "Garden" is protected from 4, 0, -3 to 8, 10, 3. I break nothing there, and walk round it when the way round is short.');
        await assert.rejects(bot.dig(stone()), /Breaking stone at 6, 0, 0 refused: it is inside the protected area "Garden"/);
        assert.equal(placeCostAt(bot, 6, 1, 0), AREA_PRICE);
        assert.equal(placeCostAt(bot, 2, 1, 0), 0);
        // Straight through is 12 steps; round the garden is a few more, and cheaper than going in.
        const route = planRoute(bot, new pf.Movements(bot), new pf.goals.GoalBlock(12, 1, 0));
        assert.equal(route.status, 'success');
        assert.equal(route.path.some(step => step.x >= 4 && step.x <= 8 && step.z >= -3 && step.z <= 3), false, 'the route goes round');
        // A goal inside it is still reached.
        const into = planRoute(bot, new pf.Movements(bot), new pf.goals.GoalBlock(6, 1, 0));
        assert.equal(into.status, 'success');

        await agent.handleMessage('Alice', '!protectArea Camp 3');
        assert.match(said.at(-1), /^Okay, Alice: "Camp" is protected, 3 blocks round 0, 0 \(where I stand\)\./);
        await agent.handleMessage('Bob', '!protectedAreas');
        assert.equal(said.at(-1), 'Protected areas: "Spawn" (from my settings), "Garden" (Alice), "Camp" (Alice).');
        // Only the player who marked an area changes it.
        await agent.handleMessage('Bob', '!unprotectArea camp');
        assert.equal(said.at(-1), '"Camp" was marked by Alice: only Alice can change it.');
        await agent.handleMessage('Bob', '!protectArea Garden 1');
        assert.equal(said.at(-1), '"Garden" was marked by Alice: only Alice can change it.');
        await agent.handleMessage('Alice', '!unprotectArea camp');
        assert.equal(said.at(-1), 'Okay, Alice: "Camp" is no longer protected.');
        await agent.handleMessage('Bob', '!protectArea spawn 5');
        assert.match(said.at(-1), /^"Spawn" is set in my settings/);
        await agent.handleMessage('Bob', '!unprotectArea Spawn');
        assert.match(said.at(-1), /^"Spawn" is set in my settings/);
        await agent.handleMessage('Bob', '!unprotectArea Nowhere');
        assert.match(said.at(-1), /^I know no protected area called "Nowhere"/);
        // The MindServer page's user, with no name given there, can list them; whose an area is turns on a name.
        await agent.handleMessage('ADMIN', '!protectedAreas');
        assert.match(said.at(-1), /^Protected areas: "Spawn"/);
        for (const word of ['!protectArea Lawn 3', '!unprotectArea Garden']) {
            await agent.handleMessage('ADMIN', word);
            assert.match(said.at(-1), /^Only who marked an area can change it, and I can't tell who you are: put your name/);
        }
        // The bot can't say these words for a player: its own messages and the system's pass through.
        assert.equal(await agent.handleMessage('system', '!unprotectArea Garden'), false);
        assert.equal(await agent.handleMessage('Bot', '!unprotectArea Garden'), false);
        await assert.rejects(bot.dig(stone()), /protected area "Garden"/);
    } finally { on.stop(); }
    assert.equal(placeCostAt(bot, 6, 1, 0), 0, 'stopped: nothing is priced');

    const restarted = agentOn(world);
    const again = installGoodNeighbor(restarted.agent, { config: CONFIG, areasDir });
    try {
        await assert.rejects(restarted.bot.dig(restarted.bot.blockAt(new Vec3(6, 0, 0))), /protected area "Garden"/);
        await restarted.agent.handleMessage('Bob', '!protectedAreas');
        assert.equal(restarted.said.at(-1), 'Protected areas: "Spawn" (from my settings), "Garden" (Alice).');
    } finally { again.stop(); }
});
