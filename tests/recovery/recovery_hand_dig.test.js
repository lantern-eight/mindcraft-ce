// SPDX-License-Identifier: CC0-1.0
// A bot with no pickaxe, shut in by stone, has no route: a walk digs only what its tools can harvest. With
// stuck recovery on, a walk whose plans found no route at all digs plain rock by hand, for that walk only.
import test from 'node:test';
import assert from 'node:assert/strict';
import minecraftData from 'minecraft-data';
import prismarineBlock from 'prismarine-block';
import { Vec3 } from 'vec3';
import settings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { initBot } from '../../src/utils/mcdata.js';
import { goToPosition } from '../../src/agent/library/skills.js';
import { wastedDigPrice, walkWith, NEVER_DUG } from '../../src/agent/library/last_resort.js';
import { createHandDig, HAND_DIG_PRICE, PLAIN_ROCK, HAND_DIG_MOST } from '../../src/agent/recovery/hand_dig.js';
import pf from 'mineflayer-pathfinder';
import { installStuckRecovery } from '../../src/agent/recovery/install.js';
import { DIG_TOOL } from '../../src/agent/library/points.js';
import { LEGS } from '../../src/agent/legs/points.js';
import { GAME_VERSION } from '../helpers/game_version.js';
import { answer } from '../helpers/slots.js';
import { pathfinderBot } from '../helpers/pathfinder_bot.js';

const version = '1.21.11';
const registry = minecraftData(version);
const Block = prismarineBlock(registry);
const blockOf = name => Object.assign(Block.fromStateId(registry.blocksByName[name].defaultState, 0), { position: new Vec3(1, 64, 0) });

// A bot with empty hands whose searches end as `status` says. Its pathfinder finds no path while a search ends
// with none and stone may not be dug; otherwise it sets off, digs stone for a while and then arrives, unless it is
// stopped or its goal is taken away.
function shutInBot(status) {
    const calls = { stopped: false, searches: 0, status };
    const bot = {
        registry,
        version,
        game: { minY: -64 },
        entity: { position: new Vec3(0, 64, 0) },
        output: '',
        heldItem: null,
        modes: { isOn: () => false },
        blockAt: () => null,
        digTime: target => target.digTime(null, false, false, false, [], {}),
        stopDigging: () => {},
        on: () => {}, off: () => {},
        pathfinder: {
            goal: null,
            *getPathFromTo() { calls.searches++; yield { result: { status: calls.status, path: [] } }; },
            setMovements(movements) { calls.movements = movements; },
            bestHarvestTool: () => null,
            stop() { calls.end?.(); },
            setGoal(goal) { bot.pathfinder.goal = goal; if (goal === null) calls.end?.(); },
            goto(goal) {
                bot.pathfinder.goal = goal;
                calls.gotos = (calls.gotos ?? 0) + 1;
                calls.priceOnTheWalk = calls.movements.exclusionBreak(blockOf('stone'));
                if (calls.status === 'noPath' && calls.priceOnTheWalk >= NEVER_DUG) {
                    bot.pathfinder.goal = null;
                    return Promise.reject(Object.assign(new Error('No path to the goal!'), { name: 'NoPath' }));
                }
                bot.targetDigBlock = blockOf('stone');
                return new Promise((resolve, reject) => {
                    const over = () => { bot.pathfinder.goal = null; bot.targetDigBlock = null; calls.end = null; };
                    const done = setTimeout(() => { over(); bot.entity.position = new Vec3(5, 64, 0); resolve(); }, 1500);
                    calls.end = () => {
                        clearTimeout(done); over();
                        calls.stopped = true;
                        reject(Object.assign(new Error('The goal was changed'), { name: 'GoalChanged' }));
                    };
                });
            },
        },
    };
    return { bot, calls };
}

function loadGameData() {
    setSettings({ ...settings, minecraft_version: version, minecraft_edition: 'java', host: '127.0.0.1', port: 1, auth: 'offline' });
    const loader = initBot('GameData');
    loader.on('error', () => {});
    loader.emit('login');
    loader.end();
}

test('with nothing installed, a block the tools can\'t harvest is never dug and a walk is made once', async () => {
    const { bot } = shutInBot('noPath');
    assert.equal(wastedDigPrice(bot, blockOf('stone')), NEVER_DUG);
    let tries = 0;
    await assert.rejects(walkWith(bot, {}, () => {}, async () => { tries++; throw new Error('No path to the goal!'); }), /No path/);
    assert.equal(tries, 1);
});

test('the setting off installs nothing', () => {
    const agent = { bot: {} };
    assert.equal(installStuckRecovery(agent, { config: { stuck_recovery: false } }), null);
    assert.equal(installStuckRecovery(agent, { config: {} }), null, 'a config without the key gets stock behavior');
    assert.equal(wastedDigPrice(agent.bot, blockOf('stone')), NEVER_DUG);
});

test('rock is dug by hand only on the walk it was allowed for, and only plain rock', () => {
    const handDig = createHandDig();
    const goal = {}, bot = { pathfinder: { goal: null } };
    assert.equal(handDig.price(bot, blockOf('stone')), NEVER_DUG, 'not before it is allowed');

    handDig.allowFor(bot, goal);
    assert.equal(handDig.price(bot, blockOf('stone')), NEVER_DUG, 'nor until the pathfinder is after that goal');
    bot.pathfinder.goal = goal;
    assert.equal(handDig.price(bot, blockOf('stone')), HAND_DIG_PRICE);
    // Deepslate takes fifteen seconds a block, which alone costs more than a block dug by hand may.
    assert.equal(handDig.price(bot, blockOf('deepslate')), HAND_DIG_MOST - (1 + 3 * 15));
    assert.equal(handDig.price(bot, blockOf('diamond_ore')), NEVER_DUG, 'ore dug by hand is wasted');
    assert.equal(handDig.price(bot, blockOf('cobblestone')), NEVER_DUG, 'cobblestone is more likely something built');
    assert.equal(handDig.price(bot, blockOf('obsidian')), NEVER_DUG);

    bot.pathfinder.goal = {};
    assert.equal(handDig.price(bot, blockOf('stone')), NEVER_DUG, 'another walk digs only what the tools harvest');
    bot.pathfinder.goal = goal;
    handDig.stop(bot);
    assert.equal(handDig.price(bot, blockOf('stone')), NEVER_DUG, 'and it ends when told');
});

test('deep in rock, a walk digs by hand from its start, until it is out from under the rock', () => {
    // A last pickaxe breaks on the stair it digs, and that stair leads back to the whole world: no search from there ends
    // with no way, which is what it takes elsewhere to have rock dug by hand.
    let deep = false, covered = true;
    const clock = { t: 0 }, handDig = createHandDig({ isUnderRock: (_, was) => (was ? covered : deep), now: () => clock.t });
    const goal = {}, bot = { pathfinder: { goal } };
    handDig.allowUnderRock(bot, goal);
    assert.equal(handDig.price(bot, blockOf('stone')), NEVER_DUG, 'under the face of a hill it digs what its tools harvest');
    deep = true;
    clock.t += 1000;
    assert.equal(handDig.price(bot, blockOf('stone')), HAND_DIG_PRICE);
    assert.equal(handDig.price(bot, blockOf('diamond_ore')), NEVER_DUG);
    assert.equal(handDig.takesDown(bot, { own: 'kept', owner: null, x: 0, y: 0, z: 0 }), false, 'what it built stands');
    deep = false;
    clock.t += 1000;
    assert.equal(handDig.price(bot, blockOf('stone')), HAND_DIG_PRICE, 'the last steps of its way out are dug too');
    covered = false;
    clock.t += 1000;
    assert.equal(handDig.price(bot, blockOf('stone')), NEVER_DUG, 'out in the open');
    deep = true;
    clock.t += 1000;
    assert.equal(handDig.price(bot, blockOf('stone')), HAND_DIG_PRICE);
    bot.pathfinder.goal = {};
    assert.equal(handDig.price(bot, blockOf('stone')), NEVER_DUG, 'another walk');
});

test('a walk deep in rock says once that it digs by hand, with the first rock it has no tool for', () => {
    const said = [], goal = {};
    let tool = { type: registry.itemsByName.iron_pickaxe.id };
    const bot = { pathfinder: { goal, bestHarvestTool: () => tool } };
    const handDig = createHandDig({ isUnderRock: () => true });
    handDig.allowUnderRock(bot, goal, () => said.push('by hand'));
    handDig.noteByHand(bot, blockOf('stone'));
    tool = null;
    handDig.noteByHand(bot, blockOf('dirt'));
    assert.deepEqual(said, [], 'dirt is dug by hand anyway');
    assert.equal(handDig.isByHand(bot), false);
    handDig.noteByHand(bot, blockOf('stone'));
    handDig.noteByHand(bot, blockOf('stone'));
    assert.deepEqual(said, ['by hand']);
    assert.equal(handDig.isByHand(bot), true);
    handDig.hasTool(bot);
    assert.equal(handDig.isByHand(bot), false);
    handDig.noteByHand(bot, blockOf('stone'));
    assert.deepEqual(said, ['by hand', 'by hand'], 'and again once the tool it got is gone too');
});

test('what a walk may dig is put back after another made in the middle of it', () => {
    const handDig = createHandDig({ isUnderRock: () => true });
    const goal = {}, bot = { pathfinder: { goal } };
    handDig.allowUnderRock(bot, goal);
    const held = handDig.take(bot);
    assert.equal(handDig.price(bot, blockOf('stone')), NEVER_DUG);
    handDig.stop(bot, held);
    assert.equal(handDig.price(bot, blockOf('stone')), HAND_DIG_PRICE);
});

test('a kind of rock is priced once a moment, however many blocks of it a search weighs', () => {
    let asked = 0;
    const clock = { t: 0 }, handDig = createHandDig({ now: () => clock.t });
    const goal = {}, bot = { pathfinder: { goal, bestHarvestTool: () => { asked++; return null; } } };
    handDig.allowFor(bot, goal);
    for (let i = 0; i < 50; i++) for (const name of ['stone', 'deepslate']) handDig.price(bot, blockOf(name));
    assert.equal(asked, 2);
    clock.t += 1000;
    assert.equal(handDig.price(bot, blockOf('deepslate')), HAND_DIG_MOST - (1 + 3 * 15));
    assert.equal(asked, 3, 'the bag and the bot\'s effects may have changed');
});

// An agent whose bot is on its walk to a goal, in a stair it dug: `over` names the blocks over its head from the nearest up, and its legs
// take it for deep in rock while `legs.rock` is set.
function stairBot(over, legs = { rock: 'stone' }) {
    const goal = {}, feet = new Vec3(0, 50, 0);
    const bot = {
        registry, goal, entity: { position: feet.offset(0.5, 0, 0.5) }, inventory: { items: () => [] },
        pathfinder: { goal, bestHarvestTool: () => null },
        blockAt: at => Object.assign(blockOf(at.x === 0 && at.z === 0 && at.y >= 50 ? ['air', 'air', ...over][at.y - 50] ?? 'air' : 'stone'), { position: at.clone() }),
    };
    const agent = { bot };
    answer(agent, LEGS, () => ({ underground: () => legs.rock }));
    return agent;
}

test('a stair that comes up under the soil is dug on through the last of the rock beside it', () => {
    // No rock over the bot any more and daylight near, but the next step up still goes through stone: stopped there, the walk
    // ended a few blocks short of the grass.
    loadGameData();
    const now = Date.now;
    let clock = now();
    Date.now = () => clock;
    try {
        for (const [over, digs] of [[['dirt', 'grass_block'], true], [[], false], [['oak_leaves'], false]]) {
            const legs = { rock: 'stone' }, agent = stairBot(over, legs), { bot } = agent;
            const { handDig } = installStuckRecovery(agent, { config: { stuck_recovery: true } });
            handDig.allowUnderRock(bot, bot.goal);
            assert.equal(handDig.price(bot, blockOf('stone')), HAND_DIG_PRICE);
            legs.rock = null;
            clock += 2000;
            assert.equal(handDig.price(bot, blockOf('stone')) === HAND_DIG_PRICE, digs, `under ${over[0] ?? 'the sky'}`);
        }
    } finally {
        Date.now = now;
    }
});

test('a walk deep in rock asks for a pickaxe only with none that it may use, and not in water', async () => {
    loadGameData();
    for (const [what, tool, isInWater, asks] of [['empty hands', null, false, 1], ['a good iron pickaxe', 'iron_pickaxe', false, 0], ['in water', null, true, 0]]) {
        const agent = stairBot(['stone']), bot = Object.assign(agent.bot, { on() {}, off() {} });
        bot.entity.isInWater = isInWater;
        bot.pathfinder.bestHarvestTool = () => (tool ? { type: registry.itemsByName[tool].id } : null);
        bot.pathfinder.setGoal = () => {};
        let asked = 0;
        answer(agent, DIG_TOOL, async () => { asked++; return { stop: null, made: false }; });
        installStuckRecovery(agent, { config: { stuck_recovery: true } });
        await walkWith(bot, bot.goal, () => {}, async () => {});
        assert.equal(asked, asks, what);
    }
});

test('a walk that is to dig stone by hand from its start doesn\'t say that no path goes through it', async () => {
    loadGameData();
    for (const rock of ['stone', null]) {
        const { bot } = shutInBot('timeout'), agent = { bot };
        answer(agent, LEGS, () => ({ underground: () => rock, lookAhead: async () => {} }));
        bot.pathfinder.getPathFromTo = function* (movements) { movements.exclusionBreak(blockOf('stone')); yield { result: { status: 'timeout', path: [] } }; };
        assert.ok(installStuckRecovery(agent, { config: { stuck_recovery: true } }));
        await goToPosition(bot, 5, 64, 0, 1);
        assert.match(bot.output, /Path not found/);
        (rock ? assert.doesNotMatch : assert.match)(bot.output, /no tool that can mine stone/);
    }
});

test('a bot shut in by solid rock digs its way up by hand, a stair of whole blocks', () => {
    // Rock on every side and overhead, to y 69: each step up digs three blocks of it.
    // On a walk that puts ten times the price on digging, too, as one does that found a way round when it set out.
    for (const [rock, digCost] of [['stone', 1], ['deepslate', 1], ['stone', 10], ['deepslate', 10]]) {
        const bot = pathfinderBot({ blocks: (x, y, z) => (y >= 70 || (x === 0 && z === 0 && (y === 64 || y === 65)) ? 'air' : rock), position: new Vec3(0.5, 64, 0.5) });
        const handDig = createHandDig(), goal = new pf.goals.GoalY(70);
        // On its way to the goal already, as a walk that is planned again is.
        const movements = Object.assign(new pf.Movements(bot), { digCost });
        const walker = { entity: bot.entity, pathfinder: { goal, movements, bestHarvestTool: bot.pathfinder.bestHarvestTool } };
        handDig.allowFor(walker, goal);
        movements.exclusionAreasBreak.push(block => (block.canHarvest(null) ? 0 : handDig.price(walker, block)));
        let result;
        for ({ result } of bot.pathfinder.getPathFromTo(movements, bot.entity.position, goal, { timeout: 20000, tickTimeout: 1000 })) if (result.status !== 'partial') break;
        bot.end();
        assert.equal(result.status, 'success', `out through ${rock}, digging at ${digCost} times the price`);
        assert.equal(result.path.at(-1).y, 70);
        assert.ok(result.path.some(step => step.toBreak.length === 3), 'by steps that dig three blocks');
    }
});

test('every plain rock is a block of the game that a hand can\'t harvest', () => {
    // The game as the bots play it, which has the newest rock.
    const latest = minecraftData(GAME_VERSION);
    const LatestBlock = prismarineBlock(latest);
    for (const name of PLAIN_ROCK) {
        assert.ok(latest.blocksByName[name], `${name} is a block`);
        assert.ok(!LatestBlock.fromStateId(latest.blocksByName[name].defaultState, 0).canHarvest(null), `${name} drops nothing by hand`);
    }
    for (const name of ['sulfur', 'potent_sulfur', 'cinnabar']) assert.ok(PLAIN_ROCK.has(name), `the sulfur caves' ${name}`);
});

test('what the bot built by itself is taken down only on a walk that may, and nothing of anyone else\'s ever', () => {
    const handDig = createHandDig();
    const goal = {}, bot = { pathfinder: { goal } };
    const cell = more => ({ x: 0, y: 66, z: 0, name: 'dirt', own: 'kept', owner: null, ...more });
    assert.equal(handDig.takesDown(bot, cell()), false, 'not before it is allowed');
    handDig.allowFor(bot, goal);
    assert.equal(handDig.takesDown(bot, cell()), false, 'nor on a walk that may only dig rock');
    handDig.allowFor(bot, goal, { ownBlocks: true });
    assert.equal(handDig.takesDown(bot, cell()), true);
    assert.equal(handDig.takesDown(bot, cell({ owner: 'Steve' })), false, 'what it built for a player stays');
    assert.equal(handDig.takesDown(bot, cell({ own: null })), false, 'and what it didn\'t build');
    bot.pathfinder.goal = {};
    assert.equal(handDig.takesDown(bot, cell()), false, 'another walk');
    bot.pathfinder.goal = goal;
    handDig.stop(bot);
    assert.equal(handDig.takesDown(bot, cell()), false, 'once the walk is over');
});

test('a block the bot set down itself goes by hand on a walk that may take its own down, whatever it is made of', () => {
    const mine = new Vec3(0, 66, 0);
    const handDig = createHandDig({ whose: (bot, at) => (at.equals(mine) ? { own: 'temporary', owner: null } : { own: null, owner: null }) });
    const goal = {}, bot = { pathfinder: { goal } };
    const cobble = at => ({ name: 'cobblestone', position: at });
    handDig.allowFor(bot, goal);
    assert.equal(handDig.price(bot, cobble(mine)), NEVER_DUG);
    handDig.allowFor(bot, goal, { ownBlocks: true });
    assert.equal(handDig.price(bot, cobble(mine)), HAND_DIG_PRICE);
    assert.equal(handDig.price(bot, cobble(new Vec3(1, 66, 0))), NEVER_DUG, 'not cobblestone it didn\'t place');
});

test('the other edition\'s names are read as Java\'s', () => {
    const handDig = createHandDig({ javaNameOf: name => (name === 'hardened_clay' ? 'terracotta' : name) });
    const goal = {}, bot = { pathfinder: { goal } };
    handDig.allowFor(bot, goal);
    assert.equal(handDig.price(bot, { name: 'hardened_clay' }), HAND_DIG_PRICE);
});

test('a walk that finds no path at all digs stone by hand, and the next walk does not', async () => {
    loadGameData();
    {
        const shut = shutInBot('noPath');
        assert.ok(installStuckRecovery({ bot: shut.bot }, { config: { stuck_recovery: true } }));
        assert.equal(await goToPosition(shut.bot, 5, 64, 0, 1), true);
        assert.equal(shut.calls.gotos, 2, 'once finding no path, and once more digging');
        assert.equal(shut.calls.stopped, false, 'the walk is not stopped for digging stone by hand');
        assert.equal(shut.calls.priceOnTheWalk, HAND_DIG_PRICE, 'and its routes may dig stone, at a price');
        assert.match(shut.bot.output, /digging rock by hand/);
        assert.equal(shut.calls.movements.exclusionBreak(blockOf('stone')), NEVER_DUG, 'once the walk is over, no more');

        // A search that ran out of time is no sign of being shut in: stone stays out of the route.
        const slow = shutInBot('timeout');
        assert.ok(installStuckRecovery({ bot: slow.bot }, { config: { stuck_recovery: true } }));
        slow.bot.entity.position = new Vec3(40, 64, 0);
        assert.equal(await goToPosition(slow.bot, 5, 64, 0, 1), false);
        assert.equal(slow.calls.stopped, true);
        assert.equal(slow.calls.priceOnTheWalk, NEVER_DUG);
        assert.doesNotMatch(slow.bot.output, /digging rock by hand/);

        // The same bot, walking again from where a route exists, digs only what its tools harvest.
        shut.calls.status = 'success';
        shut.bot.entity.position = new Vec3(0, 64, 0);
        shut.calls.stopped = false;
        assert.equal(await goToPosition(shut.bot, 5, 64, 0, 1), false);
        assert.equal(shut.calls.priceOnTheWalk, NEVER_DUG);
        assert.equal(shut.calls.stopped, true, 'stone by hand stops this walk, as ever');
    }
});
