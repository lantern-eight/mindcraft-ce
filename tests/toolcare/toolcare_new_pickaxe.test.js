// SPDX-License-Identifier: CC0-1.0
// A pickaxe for digging rock (src/agent/toolcare/new_pickaxe.js): a new stone one is made when the last is nearly worn out,
// the iron one is kept for the ore that needs it, and a way through rock ends where there is none to spare. With real items
// and blocks from the game's data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import blockFactory from 'prismarine-block';
import registryFactory from 'prismarine-registry';
import Vec3 from 'vec3';
import { installToolCare } from '../../src/agent/toolcare/install.js';
import { pickaxeKeeper } from '../../src/agent/toolcare/new_pickaxe.js';
import { run } from '../../src/agent/framework/index.js';
import { ACTION } from '../../src/agent/action/points.js';
import { digDown, goToPosition } from '../../src/agent/library/skills.js';
import { readyToDig } from '../../src/agent/library/dig_tool.js';
import { DIG_DOWN_STAIRS, LAST_SEEN } from '../../src/agent/library/points.js';
import { GAME_VERSION } from '../helpers/game_version.js';
import { diggingBot, loadGameData } from '../helpers/digging_bot.js';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { underFairPlay } from '../helpers/under_fair_play.js';
import { answer } from '../helpers/slots.js';
import { asRead } from '../helpers/news.js';
import { giveBag, thing } from '../helpers/tool_bag.js';

const registry = registryFactory(GAME_VERSION);
const Block = blockFactory(registry);
const block = name => Block.fromStateId(registry.blocksByName[name].defaultState, 0);
const STONE = block('stone');

/** A bot with these things in its bag, and what answers it before it digs. */
function keeperWith(things, { table = true, goBack = () => Promise.resolve(true), craft = null, ...env } = {}) {
    const bot = Object.assign(new EventEmitter(), { output: '', interrupt_code: false, entity: { position: new Vec3(0.5, 64, 0.5) } });
    const bag = giveBag(bot, things);
    const ready = pickaxeKeeper(bot, { tableNear: () => table, goBack, craft: craft ?? bag.craft, ...env });
    return { bot, bag, ready: (rock = STONE, wanted = false) => ready([rock], { wanted }) };
}
const WORN = () => thing('stone_pickaxe', { left: 8 }), IRON = () => thing('iron_pickaxe', { left: 240 });
const STONES = () => thing('cobblestone', { count: 20 });

test('a pickaxe that is nearly worn out is followed by a new one, made from the bag', async () => {
    const { bot, bag, ready } = keeperWith([WORN(), IRON(), STONES(), thing('oak_planks', { count: 2 })]);
    assert.deepEqual(await ready(), { stop: null, made: true });
    assert.deepEqual(bag.crafted, ['stick', 'stone_pickaxe']);
    assert.equal(bot.output, 'Your stone_pickaxe was nearly worn out, so you made a new stone_pickaxe.\n', 'of the crafting only what came of it is told');
    assert.deepEqual(await ready(), { stop: null, made: false }, 'and with that one it digs on');
});

test('with nothing to make one from, the dig ends before the iron one is used, and says what is short', async () => {
    const { ready } = keeperWith([WORN(), IRON(), STONES()]);
    assert.deepEqual(await ready(), { made: false, stop: 'your stone_pickaxe (8 uses left) is nearly worn out and your iron_pickaxe (240 uses left) is '
        + 'kept for the ore that needs it. A new stone_pickaxe takes 2 planks (or logs); you carry 20 cobblestone. Asked for again, the dig goes on with your iron_pickaxe' });
    const noTable = keeperWith([IRON()], { table: false });
    assert.match((await noTable.ready()).stop, /^your iron_pickaxe \(240 uses left\) is kept .* takes 3 cobblestone and 6 planks \(or logs\); you carry nothing it is made of\. Asked/);
});

test('the stones a new one is short of are dug with what there is, when they are all it is short of', async () => {
    const { ready } = keeperWith([IRON(), thing('stick', { count: 2 })]);
    assert.deepEqual(await ready(), { stop: null, made: false });
    assert.match((await ready(block('granite'))).stop, /takes 3 cobblestone;/, 'granite gives none');
    // Stones that never reach the bag are not dug for without end.
    for (let n = 0; n < 10; n++) await ready();
    assert.match((await ready()).stop, /takes 3 cobblestone;/);
});

test('a pickaxe to spare digs on: a cheap one that is not worn, or a dear one with plenty of uses', async () => {
    for (const spare of [thing('wooden_pickaxe'), thing('diamond_pickaxe', { left: 1500 })]) {
        const { bag, ready } = keeperWith([spare, WORN(), IRON(), STONES(), thing('stick', { count: 2 })]);
        assert.deepEqual(await ready(), { stop: null, made: false }, spare.name);
        assert.deepEqual(bag.crafted, []);
    }
});

test('what takes no pickaxe, and ore, never ends a way', async () => {
    const { ready } = keeperWith([WORN(), IRON()]);
    for (const name of ['dirt', 'coal_ore', 'diamond_ore', 'oak_log']) assert.deepEqual(await ready(block(name)), { stop: null, made: false }, name);
});

test('a job after the very blocks uses the iron one, and stops before it breaks', async () => {
    const able = keeperWith([WORN(), IRON(), STONES()]);
    assert.deepEqual(await able.ready(STONE, true), { stop: null, made: false });
    const last = keeperWith([thing('iron_pickaxe', { left: 12 })]);
    assert.match((await last.ready(STONE, true)).stop, /^your iron_pickaxe \(12 uses left\) is nearly worn out\. A new stone_pickaxe takes /);
    const stone = keeperWith([WORN()]);
    assert.deepEqual(await stone.ready(STONE, true), { stop: null, made: false }, 'a stone one is no loss');
    const ore = keeperWith([WORN(), IRON(), STONES(), thing('stick', { count: 2 })]);
    assert.deepEqual(await ore.ready(block('iron_ore'), true), { stop: null, made: true }, 'ore a stone one gets is worth a new one');
});

test('a job after the very blocks with a good iron one makes a cheap one only when the wood can be spared', async () => {
    const made = async (...things) => (await keeperWith([...things, STONES()]).ready(STONE, true)).made;
    const planks = count => thing('oak_planks', { count }), logs = count => thing('spruce_log', { count });
    assert.equal(await made(IRON(), planks(8)), false, 'what is there may be for something else');
    assert.equal(await made(IRON(), planks(17)), false);
    assert.equal(await made(IRON(), planks(2), logs(4)), true, 'plenty is left over');
    assert.equal(await made(IRON(), thing('stick', { count: 2 })), true, 'it takes no more wood');
    assert.equal(await made(IRON(), WORN(), planks(8)), true, 'the one it worked with is worn out');
    assert.equal(await made(thing('iron_pickaxe', { left: 12 }), planks(8)), true, 'and so is the iron one');
    assert.equal((await keeperWith([IRON(), planks(8), STONES()]).ready()).made, true, 'a way through rock takes a cheap one');
    const noTable = keeperWith([IRON(), thing('stick', { count: 2 }), planks(8), STONES()], { table: false });
    assert.deepEqual(await noTable.ready(STONE, true), { stop: null, made: false }, 'a table takes wood too');
});

test('with no pickaxe at all one is made, and without the makings it is left to the dig to say so', async () => {
    const able = keeperWith([STONES(), thing('stick', { count: 2 })]);
    assert.deepEqual(await able.ready(), { stop: null, made: true });
    assert.equal(able.bot.output, 'You made a stone_pickaxe for it.\n');
    assert.deepEqual(await keeperWith([STONES()]).ready(), { stop: null, made: false });
});

test('in a full bag the worn one is used up first, which leaves its slot for the new one', async () => {
    const full = things => {
        const { bot, ready } = keeperWith([...things, STONES(), thing('stick', { count: 2 })]);
        bot.inventory.emptySlotCount = () => 0;
        return ready();
    };
    assert.deepEqual(await full([WORN(), IRON()]), { stop: null, made: false });
    assert.match((await full([IRON()])).stop, /\. To make a new stone_pickaxe you need a free slot in your bag\. Asked/);
});

test('asked for again, a dig goes on with the iron one, and ends before that breaks', async () => {
    let actions = 0, clock = 0;
    const at = things => keeperWith(things, { actions: () => actions, now: () => clock });
    const goesOn = { stop: null, made: false };
    const { bot, ready } = at([WORN(), IRON()]);
    const { stop } = await ready();
    assert.equal((await ready()).stop, stop, 'the same action asks a second time: nobody has read it yet');
    actions++;
    assert.deepEqual(await ready(), goesOn);
    // A long dig takes minutes, and ends far from where it began.
    for (let n = 0; n < 5; n++) { clock += 200000; bot.entity.position.y -= 10; assert.deepEqual(await ready(), goesOn); }
    bot.inventory.items().find(item => item.name === 'iron_pickaxe').durabilityUsed = 238;
    assert.match((await ready()).stop, /your stone_pickaxe \(8 uses left\) and iron_pickaxe \(12 uses left\) are nearly worn out\. [^.]*$/);

    // Somewhere else, or much later, it is another dig.
    for (const change of [b => { b.entity.position.x += 20; }, () => { clock += 400000; }]) {
        const other = at([IRON()]), before = (await other.ready()).stop;
        actions++;
        change(other.bot);
        assert.equal((await other.ready()).stop, before);
        actions++;
        assert.deepEqual(await other.ready(), goesOn);
    }
});

test('a craft that fails is told, and not tried again at every step', async () => {
    let tries = 0, clock = 0;
    const craft = bot => { tries++; bot.output += 'Could not find a free space to place a crafting table for stone_pickaxe.\n'; return Promise.resolve(false); };
    const { ready } = keeperWith([WORN(), STONES(), thing('stick', { count: 2 })], { craft, now: () => clock });
    const { stop } = await ready();
    assert.match(stop, /nearly worn out\. Making a new stone_pickaxe failed: Could not craft stone_pickaxe: Could not find a free space to place a crafting table/);
    assert.equal((await ready()).stop, stop);
    assert.equal(tries, 1);
    clock += 61000;
    await ready();
    assert.equal(tries, 2);
});

test('the bot goes back to where it dug, and says when there is no way', async () => {
    const asked = [];
    const goBack = (_bot, spot) => { asked.push(`${spot}`); return Promise.resolve(false); };
    const makings = [WORN(), STONES(), thing('stick', { count: 2 })];
    assert.deepEqual(await keeperWith(makings, { goBack }).ready(), { stop: 'there was no way back from the crafting table to where you were digging', made: true });
    assert.deepEqual(asked, ['(0.5, 64, 0.5)']);
    await keeperWith(makings.slice(0, 1).concat(STONES(), thing('stick', { count: 2 })), { goBack }).ready(STONE, true);
    assert.equal(asked.length, 1, 'a gathering job walks to its next block itself');
});

/** A bot with tool care, in rock thirty deep, whose tools wear as it digs. `fair`: it knows only of the rock it has seen. */
function minerWith(t, things, { table = true, fair = false } = {}) {
    loadGameData();
    const world = fixtureWorld({ min: [-6, -16, -6], max: [34, 30, 6] });
    world.fill('stone', [-6, -16, -6], [34, 20, 6]);
    const bot = diggingBot(world, { position: [0.5, 21, 0.5] });
    const bag = giveBag(bot, things), dig = bot.dig;
    bot.dig = async target => { await dig(target); bot.emit('diggingCompleted', target); bot.wear(); };
    bot.digTime = () => 600;
    bot.output = '';
    const agent = { bot };
    installToolCare(agent, { config: { tool_care: true }, deps: { craft: bag.craft, tableNear: () => table, goBack: () => Promise.resolve(true) } });
    if (fair) underFairPlay(t, bot, world);
    answer(bot, DIG_DOWN_STAIRS, true);
    t.after(() => answer(bot, DIG_DOWN_STAIRS, null));
    return { agent, bot, bag, world, y: () => bot.entity.position.y };
}

test('stairs down wear out one stone pickaxe after another, and the iron one is as it was', async t => {
    const { agent, bot, bag, y } = minerWith(t, [thing('stone_pickaxe', { left: 20 }), IRON(), STONES(), thing('stick', { count: 2 })]);
    await digDown(bot, 20);
    assert.equal(y(), 1, bot.output);
    assert.deepEqual(bag.uses('iron_pickaxe'), [240]);
    assert.equal(bag.uses('stone_pickaxe').length, 1, 'the old one is used up, not carried about');
    assert.match(bot.output, /^Your stone_pickaxe was nearly worn out, so you made a new stone_pickaxe\.\nDug down 20 blocks/);
    // What broke is told under what the model reads next, once.
    assert.equal(asRead(agent, 'Dug.'), 'Dug.\nYour stone_pickaxe wore out and broke. You still have: iron_pickaxe, stone_pickaxe.');
    assert.equal(asRead(agent, 'Dug.'), 'Dug.');
});

test('stairs down end where there is no pickaxe to spare, with uses left to get out by', async t => {
    for (const go of [bot => digDown(bot, 20), bot => goToPosition(bot, 20, 0, 0, 1)]) {
        const { bot, bag, y } = minerWith(t, [thing('stone_pickaxe', { left: 20 }), IRON(), STONES()]);
        assert.ok(!await go(bot));
        assert.ok(y() >= 16 && y() < 20, `at ${y()}: ${bot.output}`);
        assert.deepEqual(bag.uses('iron_pickaxe'), [240]);
        assert.ok(bag.uses('stone_pickaxe')[0] > 4);
        assert.equal(bot.output.match(/A new stone_pickaxe takes 2 planks/g)?.length, 1, `said once: ${bot.output}`);
    }
});

test('where a stair ends for want of a pickaxe, it is said which chest holds one, whatever of the rock ahead is unseen', async t => {
    for (const fair of [true, false]) for (const [things, dug] of [[[IRON()], 0], [[thing('stone_pickaxe', { left: 24 }), IRON()], 5]]) {
        const { bot, world, y } = minerWith(t, things, { fair });
        // Shut in by rock, so that what is under the next step is out of sight from the first.
        world.fill('stone', [-6, 21, -6], [34, 26, 6]);
        world.fill('air', [0, 21, 0], [0, 22, 0]);
        answer(bot, LAST_SEEN, ({ item }) => (item.includes('stone_pickaxe') ? 'You remember 1 stone_pickaxe in the chest at 9, 64, 9.' : null));
        t.after(() => answer(bot, LAST_SEEN, null));
        assert.equal(await digDown(bot, 20), false);
        const told = `fair ${fair}, at ${y()}: ${bot.output}`;
        assert.ok(dug ? y() < 21 : y() === 21, told);
        assert.match(bot.output, /is kept for the ore that needs it\. A new stone_pickaxe takes .*\)\. You remember 1 stone_pickaxe in the chest at 9, 64, 9\.\n/, told);
    }
});

test('asked to dig down again, it goes on with the iron pickaxe, and keeps its last uses', async t => {
    const { agent, bot, bag, y } = minerWith(t, [thing('iron_pickaxe', { left: 40 })]);
    const asked = async () => { bot.output = ''; await run(agent, ACTION, (_label, dig) => dig(), 'action:digDown', () => digDown(bot, 20)); return bot.output; };
    assert.match(await asked(), /^Dug down 0 blocks.*Asked for again, the dig goes on with your iron_pickaxe\)/);
    const second = await asked();
    assert.ok(y() < 14, `at ${y()}: ${second}`);
    assert.match(second, /your iron_pickaxe \(1[012] uses left\) is nearly worn out\. A new stone_pickaxe takes /);
    assert.doesNotMatch(second, /Asked for again/);
    assert.match(await asked(), /^Dug down 0 blocks/);
    assert.ok(bag.uses('iron_pickaxe')[0] >= 10);
});

test('a shaft straight down ends the same way', async t => {
    const { bot, bag, y } = minerWith(t, [WORN(), IRON(), STONES()]);
    answer(bot, DIG_DOWN_STAIRS, null);
    assert.equal(await digDown(bot, 20), false);
    assert.equal(y(), 21);
    assert.deepEqual([bag.uses('iron_pickaxe'), bag.uses('stone_pickaxe')], [[240], [8]]);
    assert.match(bot.output, /^Dug down 0 blocks, then stopped: your stone_pickaxe \(8 uses left\)/);
});

test('with no open cell about, one is dug out for the table first', async t => {
    for (const isShutIn of [false, true]) {
        const { bot, bag, world } = minerWith(t, [WORN(), STONES(), thing('stick', { count: 2 }), thing('crafting_table')], { table: false });
        if (isShutIn) {
            world.fill('stone', [-6, 21, -6], [34, 26, 6]);
            world.fill('air', [0, 21, 0], [0, 22, 0]);
        }
        assert.deepEqual(await readyToDig(bot, [STONE]), { stop: null, made: true });
        assert.deepEqual(bag.crafted, ['stone_pickaxe']);
        assert.deepEqual(bot.dug, isShutIn ? ['stone@1,21,0'] : []);
    }
});
