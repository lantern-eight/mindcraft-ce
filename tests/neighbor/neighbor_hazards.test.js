// SPDX-License-Identifier: CC0-1.0
// Good-neighbor rules: no lava, fire or TNT near what is someone's. The rule over stand-in worlds, the guard
// over a stand-in bot, and the installer over a fixture world. No server, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { createHazardRule, hazardOf } from '../../src/agent/neighbor/hazards.js';
import { guardHazards } from '../../src/agent/neighbor/enforce.js';
import { takesTheClick } from '../../src/agent/neighbor/hazards.js';
import { installGoodNeighbor } from '../../src/agent/neighbor/install.js';
import { attach } from '../helpers/attach.js';
import { fixtureWorld, stubBot } from '../helpers/fixture_world.js';

const NATURAL = new Set(['stone', 'dirt', 'grass_block']);

/** A rule over the cells given as `"x,y,z": name`: everything but natural ground is someone's. */
function ruleOver(cells, { others = () => [], hidden = () => false } = {}) {
    return createHazardRule({
        blockAt: (x, y, z) => (hidden(x, y, z) ? null : { name: cells[`${x},${y},${z}`] ?? 'air' }),
        refusalOf: block => (block.name === 'air' || NATURAL.has(block.name) ? null : { why: 'made', text: `${block.name} isn't natural ground, so someone made it` }),
        others,
    });
}
const at = (x, y, z) => ({ x, y, z });

test('lava buckets, fire starters and TNT are the hazards; a water bucket or a torch is not', () => {
    for (const name of ['lava_bucket', 'flint_and_steel', 'fire_charge', 'tnt']) assert.ok(hazardOf(name), name);
    for (const name of ['water_bucket', 'bucket', 'torch', 'oak_planks', '', null, undefined]) assert.equal(hazardOf(name), null, String(name));
});

test('lava near someone\'s build is refused, and well away from it is not', () => {
    const rule = ruleOver({ '4,64,0': 'oak_planks', '0,63,0': 'stone' });
    const refused = rule.refusal('lava_bucket', at(0, 64, 0));
    assert.equal(refused.why, 'hazard');
    assert.match(refused.text, /lava this close to oak_planks at 4, 64, 0/);
    assert.match(refused.hint, /at least \d+ blocks from anything built/);
    assert.equal(rule.refusal('lava_bucket', at(-9, 64, 0)), null);
    assert.equal(rule.refusal('water_bucket', at(0, 64, 0)), null, 'water is no hazard');
});

test('fire is refused near a build that burns, and allowed beside one that does not', () => {
    const stone = ruleOver({ '2,64,0': 'cobblestone', '1,64,1': 'obsidian' });
    assert.equal(stone.refusal('flint_and_steel', at(0, 64, 0)), null, 'a portal frame, a stone wall');
    assert.equal(stone.refusal('fire_charge', at(0, 64, 0)), null);
    for (const burns of ['oak_planks', 'spruce_log', 'white_wool', 'birch_fence', 'bookshelf', 'hay_block', 'stripped_cherry_wood', 'red_carpet']) {
        const rule = ruleOver({ '3,64,0': burns });
        assert.match(rule.refusal('flint_and_steel', at(0, 64, 0)).text, new RegExp(`fire this close to ${burns} at 3, 64, 0`), burns);
        assert.ok(rule.refusal('fire_charge', at(0, 64, 0)), burns);
    }
    assert.equal(ruleOver({ '7,64,0': 'oak_planks' }).refusal('flint_and_steel', at(0, 64, 0)), null, 'far enough');
    assert.equal(ruleOver({ '3,64,0': 'crimson_planks' }).refusal('flint_and_steel', at(0, 64, 0)), null, 'Nether wood does not burn');
});

test('TNT is refused near any build, farther out than fire', () => {
    const rule = ruleOver({ '6,64,0': 'cobblestone' });
    assert.match(rule.refusal('tnt', at(0, 64, 0)).text, /TNT this close to cobblestone at 6, 64, 0/);
    assert.equal(rule.refusal('tnt', at(-6, 64, 0)), null);
});

test('natural ground all around, or cells the bot knows nothing of, hold nothing back', () => {
    const cells = {};
    for (let x = -8; x <= 8; x++) for (let z = -8; z <= 8; z++) cells[`${x},63,${z}`] = 'grass_block';
    assert.equal(ruleOver(cells).refusal('tnt', at(0, 64, 0)), null);
    const unseen = ruleOver({ '3,64,0': 'oak_planks' }, { hidden: x => x > 1 });
    assert.equal(unseen.refusal('lava_bucket', at(0, 64, 0)), null, 'the rule never knows more than the bot');
});

test('the nearest thing at risk is the one named', () => {
    const rule = ruleOver({ '5,64,0': 'oak_planks', '0,64,2': 'glass' });
    assert.match(rule.refusal('lava_bucket', at(0, 64, 0)).text, /glass at 0, 64, 2/);
});

test('lava, fire and TNT are refused near a player or an animal the bot leaves alone', () => {
    const others = () => [{ who: 'Steve', position: at(3.5, 64, 0.5) }, { who: 'the cow at 30, 64, 0', position: at(30.5, 64, 0.5) }];
    const rule = ruleOver({}, { others });
    for (const item of ['lava_bucket', 'flint_and_steel', 'tnt']) {
        const refused = rule.refusal(item, at(0, 64, 0));
        assert.match(refused.text, /this close to Steve/, item);
        assert.match(refused.hint, /away from players and their animals/);
    }
    assert.equal(rule.refusal('lava_bucket', at(15, 64, 0)), null, 'neither is near');
    assert.match(rule.refusal('lava_bucket', at(28, 64, 0)).text, /this close to the cow at 30, 64, 0/);
});

/** The hazard guard alone on a bot, until the returned function is called. */
const guard = (bot, rule) => attach(bot, ctx => { guardHazards(ctx, rule); return ctx.stop; });

/** A bot with the methods that place and use things, each recording its call; spawned unless `loaded` is false. */
function handyBot({ held = 'lava_bucket', loaded = true } = {}) {
    const bot = new EventEmitter();
    bot.calls = [];
    bot.heldItem = held ? { name: held } : null;
    const spawned = () => { bot.entity = { position: new Vec3(0.5, 64, 0.5) }; };
    bot.blockAtCursor = () => ({ name: 'stone', position: new Vec3(2, 63, 0) });
    const give = () => {
        bot.activateItem = async (...args) => { bot.calls.push(['activateItem', ...args]); };
        bot.activateBlock = async block => { bot.calls.push(['activateBlock', block.position.x]); };
        bot.placeBlock = async (ref, face) => { bot.calls.push(['placeBlock', ref.position.x + face.x]); };
        bot._placeBlockWithOptions = async (ref, face) => { bot.calls.push(['_placeBlockWithOptions', ref.position.x + face.x]); };
    };
    if (loaded) { give(); spawned(); } else bot.load = () => { give(); spawned(); bot.emit('spawn'); };
    return bot;
}
/** A stand-in rule: nothing hazardous at x of 10 or more, and it notes what it was asked. */
function lineRule() {
    const asked = [];
    return { asked, takesClick: target => takesTheClick(target?.name ?? ''), refusal(item, position) {
        asked.push([item, Math.floor(position.x), Math.floor(position.y), Math.floor(position.z)]);
        return position.x >= 10 ? { why: 'hazard', text: `lava this close to oak_planks at 12, 64, 0 would flood or burn it`, hint: 'Keep it away.' } : null;
    } };
}
const block = (x, y = 64, z = 0, name = 'stone') => ({ name, position: new Vec3(x, y, z) });
const refusedHazard = error => error.code === 'good_neighbor' && error.reason === 'hazard';

test('using a hazard is checked where it would land, and refused there with the reason', async () => {
    const bot = handyBot({ held: 'lava_bucket' });
    const rule = lineRule();
    const unguard = guard(bot, rule);
    // A bucket is emptied where the bot looks.
    await bot.activateItem();
    assert.deepEqual(rule.asked.at(-1), ['lava_bucket', 2, 63, 0]);
    bot.blockAtCursor = () => ({ name: 'stone', position: new Vec3(11, 63, 0) });
    await assert.rejects(async () => bot.activateItem(), error => refusedHazard(error)
        && /^Using lava_bucket at 11, 63, 0 refused: lava this close to oak_planks at 12, 64, 0 would flood or burn it\. Keep it away\.$/.test(error.message));
    // Looking at nothing, it lands where the bot stands.
    bot.blockAtCursor = () => null;
    await bot.activateItem();
    assert.deepEqual(rule.asked.at(-1), ['lava_bucket', 0, 64, 0]);

    bot.heldItem = { name: 'flint_and_steel' };
    await bot.activateBlock(block(3));
    await assert.rejects(async () => bot.activateBlock(block(10)), refusedHazard);
    bot.heldItem = { name: 'tnt' };
    await bot.placeBlock(block(3), new Vec3(1, 0, 0));
    assert.deepEqual(rule.asked.at(-1), ['tnt', 4, 64, 0], 'the cell the block goes in, not the one it is placed against');
    await assert.rejects(async () => bot.placeBlock(block(9), new Vec3(1, 0, 0)), refusedHazard);
    await assert.rejects(async () => bot._placeBlockWithOptions(block(9), new Vec3(1, 0, 0), {}), refusedHazard);
    assert.deepEqual(bot.calls.map(call => call[0]), ['activateItem', 'activateItem', 'activateBlock', 'placeBlock']);

    unguard();
    await bot.placeBlock(block(9), new Vec3(1, 0, 0));
    assert.equal(bot.calls.at(-1)[0], 'placeBlock', 'undone: nothing is refused');
});

test('a click a block takes (a chest, a table, a bed, a door) uses nothing in the hand, and is not asked about', async () => {
    const rule = lineRule();
    for (const held of ['lava_bucket', 'flint_and_steel', 'tnt']) {
        const bot = handyBot({ held });
        guard(bot, rule);
        for (const name of ['chest', 'crafting_table', 'furnace', 'red_bed', 'oak_door', 'spruce_trapdoor', 'oak_fence_gate', 'stone_button', 'lever', 'anvil', 'shulker_box', 'lime_shulker_box'])
            await bot.activateBlock(block(10, 64, 0, name));
        assert.equal(bot.calls.length, 12, held);
        // A door or trapdoor of iron doesn't open by hand, so the click goes to the item in it.
        assert.throws(() => bot.activateBlock(block(10, 64, 0, 'iron_door')), refusedHazard, held);
        assert.throws(() => bot.activateBlock(block(10, 64, 0, 'iron_trapdoor')), refusedHazard, held);
        // Crouching, a click goes to the item whatever the block.
        bot.getControlState = state => state === 'sneak';
        assert.throws(() => bot.activateBlock(block(10, 64, 0, 'chest')), refusedHazard, held);
    }
    assert.deepEqual(rule.asked.filter(([, x]) => x !== 10), [], 'nothing else was asked');
    // Flint and steel on a block of TNT lights it.
    const lighter = handyBot({ held: 'flint_and_steel' });
    guard(lighter, lineRule());
    assert.throws(() => lighter.activateBlock(block(10, 64, 0, 'tnt')), refusedHazard);
});

test('a refusal is thrown at once, so a caller that does not wait for the call still gets it', async () => {
    const bot = handyBot({ held: 'lava_bucket' });
    // mineflayer's activateItem is not async: it sends the packet and returns.
    bot.activateItem = (...args) => { bot.calls.push(['activateItem', ...args]); return 'sent'; };
    guard(bot, lineRule());
    assert.equal(bot.activateItem(), 'sent', 'still a plain call, not a promise');
    bot.blockAtCursor = () => ({ name: 'stone', position: new Vec3(11, 63, 0) });
    assert.throws(() => bot.activateItem(), refusedHazard);
    assert.throws(() => bot.activateBlock(block(10)), refusedHazard);
    // As mineflayer opens a block: it clicks without waiting, then waits for the window. A refused click ends
    // the opening there, with the reason, rather than leaving it waiting for a window that never opens.
    const openBlock = async target => {
        bot.activateBlock(target);
        await new Promise(resolve => bot.once('windowOpen', resolve));
        return 'window';
    };
    await assert.rejects(openBlock(block(10)), refusedHazard);
    const opened = openBlock(block(10, 64, 0, 'chest'));
    bot.emit('windowOpen');
    assert.equal(await opened, 'window', 'a chest opens as ever, with lava in the hand');
});

test('anything else in the hand is used as before, without a question asked', async () => {
    const rule = lineRule();
    for (const held of ['water_bucket', 'oak_planks', 'bread', null]) {
        const bot = handyBot({ held });
        guard(bot, rule);
        bot.blockAtCursor = () => ({ name: 'stone', position: new Vec3(11, 63, 0) });
        await bot.activateItem();
        await bot.activateBlock(block(10));
        await bot.placeBlock(block(10), new Vec3(1, 0, 0));
        assert.equal(bot.calls.length, 3, String(held));
    }
    assert.deepEqual(rule.asked, []);
});

test('a bot guarded before it spawns is guarded once it has', async () => {
    const bot = handyBot({ held: 'tnt', loaded: false });
    guard(bot, lineRule());
    bot.load();
    await assert.rejects(async () => bot.placeBlock(block(9), new Vec3(1, 0, 0)), refusedHazard);
});

/** A bot on a grass field beside a plank hut at x 4..6, as the installer reads the world with fair play off. */
function hutBot() {
    const world = fixtureWorld({ min: [-20, -4, -20], max: [20, 16, 20] });
    world.fill('grass_block', [-20, 0, -20], [20, 0, 20]);
    world.fill('oak_planks', [4, 1, 4], [6, 3, 6]);
    const bot = stubBot(world, { position: [0.5, 1, 0.5] });
    bot.calls = [];
    bot.dig = async () => {};
    bot.attack = () => {};
    bot.activateItem = async () => { bot.calls.push('activateItem'); };
    bot.activateBlock = async () => { bot.calls.push('activateBlock'); };
    bot.placeBlock = async () => { bot.calls.push('placeBlock'); };
    return bot;
}
const OFF = { protect_builds: false, protect_animals: false, protect_players: false };

test('installed, the bot lights no fire and pours no lava beside a build, and may out in the field', async () => {
    const bot = hutBot();
    const on = installGoodNeighbor({ bot, name: 'Fairy' }, { config: { fair_play: 'off', good_neighbor: { ...OFF, protect_builds: true } } });
    try {
        bot.heldItem = { name: 'flint_and_steel' };
        await assert.rejects(async () => bot.activateBlock(bot.blockAt(new Vec3(2, 0, 4))),
            error => refusedHazard(error) && /fire this close to oak_planks at 4, 1, 4 could set it alight/.test(error.message));
        await bot.activateBlock(bot.blockAt(new Vec3(-12, 0, -12)));
        bot.heldItem = { name: 'lava_bucket' };
        bot.blockAtCursor = () => bot.blockAt(new Vec3(1, 0, 4));
        await assert.rejects(async () => bot.activateItem(), refusedHazard);
        bot.heldItem = { name: 'tnt' };
        await assert.rejects(async () => bot.placeBlock(bot.blockAt(new Vec3(-2, 0, 4)), new Vec3(0, 1, 0)), refusedHazard);
        assert.deepEqual(bot.calls, ['activateBlock']);
    } finally { on.stop(); }
    await bot.placeBlock(bot.blockAt(new Vec3(-2, 0, 4)), new Vec3(0, 1, 0));
    assert.deepEqual(bot.calls, ['activateBlock', 'placeBlock'], 'stopped, nothing is refused');
});

test('with only players protected, lava is kept from players and builds are not looked at', async () => {
    const bot = hutBot();
    const steve = { id: 7, type: 'player', name: 'player', username: 'Steve', position: new Vec3(-10.5, 1, -10.5) };
    bot.entities[7] = steve;
    const on = installGoodNeighbor({ bot, name: 'Fairy' }, { config: { fair_play: 'off', good_neighbor: { ...OFF, protect_players: true } } });
    try {
        bot.heldItem = { name: 'lava_bucket' };
        bot.blockAtCursor = () => bot.blockAt(new Vec3(-8, 0, -10));
        await assert.rejects(async () => bot.activateItem(), error => refusedHazard(error) && /this close to Steve/.test(error.message));
        bot.blockAtCursor = () => bot.blockAt(new Vec3(2, 0, 4));
        await bot.activateItem();
        assert.deepEqual(bot.calls, ['activateItem'], 'beside the hut: the build rule is off');
    } finally { on.stop(); }
});
