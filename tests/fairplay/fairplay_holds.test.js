// SPDX-License-Identifier: CC0-1.0
// The sneak that keeps a standing bot where it is (src/agent/fairplay/holds.js): at an edge while it slides to a
// stop, and on a ladder through a turn. In the real player physics, as the numbers of a slide decide it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import registryFactory from 'prismarine-registry';
import { landedBot } from '../helpers/landed_bot.js';
import { BEDROCK_VERSION } from '../helpers/game_version.js';
import { registerEdition } from '../../src/agent/edition/index.js';
import { bedrockEdition } from '../../src/agent/bedrock/edition.js';

registerEdition('bedrock', bedrockEdition);

// A block that ends at x 6, and a landing on its last bit: 0.11 of the body on it and 0.13 of a block a tick of speed.
const LIP = [[4, 5], [5, 5]];
// What a jump from there comes down on, to the left and ahead: one that comes down nowhere is not made.
const ACROSS = [...[0, 1, 2, 3].flatMap(z => [5, 6, 7].map(x => [x, z])), ...[0, 1, 2, 3, 4, 5, 6].flatMap(z => [8, 9, 10, 11].map(x => [x, z]))];
const LANDED = { x: 6.19, speed: 0.13 };
const stays = (bot, when) => assert.equal(bot.entity.position.y, 70, `${when}: still on the block (x ${bot.entity.position.x.toFixed(2)})`);

test('a bot that lands from a sprint on the lip of a block and waits to face its jump stays on the block', async () => {
    // The landing a Bedrock bot died of: 0.12 of its box on the last block before a cliff, 0.09 of a block a
    // tick of speed left, and a jump as its next move that it does not face yet. With every key up it slid
    // 0.17 more, which is off the block.
    const { bot, walkTick } = landedBot({ floor: [...LIP, ...ACROSS], x: 6.18, speed: 0.09 });
    const seen = [];
    for (let i = 0; i < 12 && !seen.at(-1)?.includes('jump'); i++) {
        seen.push(await walkTick());
        if (!seen.at(-1).includes('jump')) assert.equal(bot.entity.position.y, 70, `tick ${i + 1}: still on the block (x ${bot.entity.position.x.toFixed(2)}; keys ${seen.join(', ')})`);
    }
    const jumpedAt = seen.findIndex(keys => keys.includes('jump'));
    assert.ok(jumpedAt >= 5, `the jump waited for the turn: ${seen.join(', ')}`);
    assert.equal(seen[0], 'sneak', 'sliding, it holds sneak, as a player stopping at an edge does, and no other key');
    for (const keys of seen.slice(0, jumpedAt)) assert.ok(keys === 'sneak' || keys === '', `no key but sneak through the wait: ${seen.join(', ')}`);
    assert.equal(seen[jumpedAt], 'forward+jump+sprint', 'and it jumps as asked');
});

test('a bot whose walk is dropped as it lands from a sprint on the lip of a block stays on the block', async () => {
    // Another Bedrock death at the same cliff, with no jump in it: the pathfinder dropped its path to plan
    // another as the bot landed, 0.11 of its box on the last block and 0.13 of a block a tick of speed left.
    // Every key was let go, and it slid off.
    const { bot, walkTick } = landedBot({ floor: [[4, 5], [5, 5]], x: 6.19, speed: 0.13 });
    bot.clearControlStates();
    const seen = [];
    for (let i = 0; i < 12; i++) {
        seen.push(await walkTick({ dropped: true }));
        assert.equal(bot.entity.position.y, 70, `tick ${i + 1}: still on the block (x ${bot.entity.position.x.toFixed(2)}; keys ${seen.join(', ')})`);
    }
    assert.equal(seen[0], 'sneak', 'sliding with no key held, it holds sneak');
    assert.equal(seen.at(-1), '', 'and lets go once it stands');
    // The walk taken up again: the key it presses is the only one held.
    bot.setControlState('back', true);
    assert.equal(await walkTick({ dropped: true }), 'back');
});

test('a slide that ends over a step down that does no harm is no edge: no sneak', async () => {
    // The same landing with ground three blocks under the lip: a hillside, where the bot may slide down a step.
    const { walkTick } = landedBot({ floor: [[4, 5], [5, 5], [6, 5, 66], [7, 5, 66]], x: 6.19, speed: 0.13 });
    const seen = [];
    for (let i = 0; i < 6; i++) seen.push(await walkTick({ dropped: true }));
    assert.deepEqual(seen, ['', '', '', '', '', ''], 'no key held');
});

test('a jump that waits for the turn on open ground holds no key: the sneak is for an edge', async () => {
    const floor = [];
    for (let bx = 2; bx <= 9; bx++) for (let bz = 3; bz <= 8; bz++) floor.push([bx, bz]);
    const { bot, walkTick } = landedBot({ floor, x: 6.18, speed: 0.09 });
    const seen = [];
    for (let i = 0; i < 12 && !seen.at(-1)?.includes('jump'); i++) seen.push(await walkTick());
    const jumpedAt = seen.findIndex(keys => keys.includes('jump'));
    assert.ok(jumpedAt >= 5, `the jump waited for the turn: ${seen.join(', ')}`);
    for (const keys of seen.slice(0, jumpedAt)) assert.equal(keys, '', 'standing, no key held');
    assert.ok(bot.entity.position.x > 6.3, `and it slid as a body does (x ${bot.entity.position.x.toFixed(2)})`);
});

test('keys let go between ticks: the very next move already holds sneak', async () => {
    const { bot, move, tick, pressed } = landedBot({ floor: LIP, ...LANDED });
    bot.setControlState('forward', true);
    bot.setControlState('sprint', true);
    tick();
    assert.equal(pressed(), 'forward+sprint+sneak', 'walking on, over a deadly drop');
    // A stopped action, a skill or a new goal lets go on its own clock, and the bot moves before anything else runs.
    bot.clearControlStates();
    assert.equal(pressed(), 'sneak');
    for (let i = 0; i < 12; i++) { await move(); stays(bot, `move ${i + 1}`); tick(); }
    assert.equal(pressed(), '', 'let go once it stands');
});

test('keys set again as they are take no look at the world, and a tick of a walk takes each block once', async () => {
    const open = []; for (let bx = 0; bx < 16; bx++) for (let bz = 0; bz < 12; bz++) open.push([bx, bz]);
    for (const [where, floor] of [['in the open', open], ['along a ledge over a deadly drop', open.filter(([, bz]) => bz >= 5)]]) {
        const { bot, tick, move, pressed } = landedBot({ floor, x: 2.5, speed: 0 });
        bot.entity.position.z = 5.4; // a part of it beside the ledge, and a push to its left away from it
        const { blockAt } = bot, seen = [];
        bot.blockAt = at => { seen.push(at.floored().toString()); return blockAt(at); };
        const walk = () => { void bot.look(-Math.PI / 2 - 0.05, 0); for (const [key, down] of [['forward', true], ['sprint', true], ['jump', false]]) bot.setControlState(key, down); };
        walk();
        for (let i = 0; i < 30; i++) {
            tick();
            await move();
            assert.equal(pressed(), 'forward+sprint', `${where}, tick ${i + 1}`);
            seen.length = 0;
            walk();
            assert.equal(seen.length, 0, `${where}, tick ${i + 1}: the keys are as they were`);
            tick();
            assert.equal(seen.length, new Set(seen).size, `${where}, tick ${i + 1}: ${seen.length} looks at ${new Set(seen).size} blocks`);
        }
    }
});

test('a key pressed between ticks lets the edge go at once: a jump off it is a whole one', async () => {
    const { bot, tick, pressed } = landedBot({ floor: [...LIP, [8, 5], [9, 5], [10, 5]], ...LANDED });
    tick();
    assert.equal(pressed(), 'sneak');
    for (const key of ['forward', 'sprint', 'jump']) bot.setControlState(key, true);
    assert.equal(pressed(), 'forward+jump+sprint');
});

test('a jump that lands nowhere is not made between ticks either, and one straight up is, by however little the bot stands', async () => {
    const { bot, move, pressed } = landedBot({ floor: LIP, ...LANDED });
    for (const key of ['forward', 'sprint', 'jump']) bot.setControlState(key, true);
    assert.equal(pressed(), 'sneak');
    await move();
    stays(bot, 'the move after');
    const up = landedBot({ floor: LIP, x: 6.25, speed: 0 });
    up.bot.setControlState('jump', true);
    assert.equal(up.pressed(), 'jump');
});

test('a jump refused for the keys held so far is made once those are pressed that carry it over', async () => {
    const { bot, pressed } = landedBot({ floor: [...LIP, [9, 5], [10, 5], [11, 5]], ...LANDED }); // as far as a sprint carries it
    for (const [key, keys] of [['jump', 'sneak'], ['forward', 'sneak'], ['sprint', 'forward+jump+sprint']]) {
        bot.setControlState(key, true);
        assert.equal(pressed(), keys);
    }
});

test('a jump from the edge comes after a move without the sneak: a Bedrock server starts no sprint on the tick it ends', async () => {
    // The turn is done before the slide is, and a new walk asks for a jump straight ahead: neither jumps sneaking.
    for (const dropped of [false, true]) {
        const { bot, walkTick, tick, pressed, move } = landedBot({ floor: [...LIP, ...ACROSS], ...LANDED });
        const seen = [];
        if (dropped) for (let i = 0; i < 3; i++) seen.push(await walkTick({ dropped: true }));
        else bot.entity.yaw = -40 * Math.PI / 180;
        for (let i = 0; i < 16 && !seen.at(-1)?.includes('jump'); i++) {
            if (!dropped) { seen.push(await walkTick()); continue; }
            tick(() => {
                void bot.look(bot.entity.yaw, 0);
                for (const key of ['forward', 'sprint', 'jump']) bot.setControlState(key, true);
            });
            seen.push(pressed());
            await move();
        }
        assert.equal(seen.at(-1), 'forward+jump+sprint', seen.join(', '));
        assert.equal(seen.at(-2), '', `a move with no key held before it: ${seen.join(', ')}`);
        assert.equal(seen[0], 'sneak');
    }
});

for (const [what, blocks] of [
    ['a pool of lava one block deep', [[6, 5, 69, 'lava'], [6, 5, 68], [7, 5, 69, 'lava'], [7, 5, 68]]],
    ['a pool of lava three blocks deep', [[6, 5, 69, 'lava'], [6, 5, 68, 'lava'], [6, 5, 67, 'lava'], [6, 5, 66]]],
    ['a fire on the ground a block down', [[6, 5, 68, 'fire'], [6, 5, 67]]],
    ['powder snow', [[6, 5, 69, 'powder_snow'], [6, 5, 68, 'powder_snow'], [6, 5, 67]]],
    ['a spike', [[6, 5, 66, 'pointed_dripstone', { vertical_direction: 'up', thickness: 'tip', waterlogged: false }], [6, 5, 65]]],
    ['a magma block two down', [[6, 5, 67, 'magma_block']]],
    ['a cactus', [[6, 5, 67, 'cactus'], [6, 5, 66, 'sand']]],
    ['a campfire', [[6, 5, 67, 'campfire'], [6, 5, 66]]],
    ['an open trapdoor over a shaft', [[6, 5, 68, 'oak_trapdoor', { facing: 'west', half: 'top', open: true, powered: false, waterlogged: false }]]],
]) {
    test(`a slide that would end over ${what} is held at the edge`, async () => {
        const { bot, walkTick } = landedBot({ floor: [...LIP, ...blocks], ...LANDED });
        const seen = [];
        for (let i = 0; i < 12; i++) {
            seen.push(await walkTick({ dropped: true }));
            stays(bot, `tick ${i + 1}, keys ${seen.join(', ')}`);
        }
        assert.equal(seen[0], 'sneak');
        assert.equal(seen.at(-1), '');
    });
}

test('with the reflexes running too, a sneak let go at the edge stays let go: the next jump goes its whole way', async () => {
    // Both watched for a bot at an edge: the reflex took the sneak let go here for one somebody dropped by mistake,
    // and pressed it again as if a walk had asked for it, which no walk ever lets go of.
    const { bot, walkTick } = landedBot({ floor: [...LIP, ...ACROSS], ...LANDED, reflexes: true });
    for (let i = 0; i < 12; i++) await walkTick({ dropped: true });
    stays(bot, 'after the slide');
    const seen = [];
    for (let i = 0; i < 14 && !seen.at(-1)?.includes('jump'); i++) seen.push(await walkTick());
    assert.equal(seen.at(-1), 'forward+jump+sprint', seen.join(', '));
});

test('with the reflexes running, a bridging sneak dropped with the bot over the edge is held here, and let go of again', async () => {
    // The pathfinder backs out over the edge sneaking, and a placement that fails lets go of every key.
    const { bot, walkTick } = landedBot({ floor: LIP, x: 6.2, speed: 0.06, reflexes: true });
    bot.setControlState('sneak', true);
    bot.setControlState('back', true);
    bot.entity.yaw = Math.PI / 2; // facing back over the block
    await walkTick({ dropped: true });
    bot.clearControlStates();
    for (let i = 0; i < 12; i++) { await walkTick({ dropped: true }); stays(bot, `tick ${i + 1}`); }
    assert.equal(bot.controlState.sneak, false, 'no sneak left held for the walk after it');
});

test('the end of a slide still counts where the server moves the player itself: there no speed is too slow to move', () => {
    for (const [edition, expected] of [['bedrock', 'sneak'], ['java', '']]) {
        const { bot, tick, pressed } = landedBot({ floor: LIP, x: 6.295, speed: 0.002 });
        if (edition === 'bedrock') bot.registry = Object.create(bot.registry, { version: { value: { type: 'bedrock', minecraftVersion: BEDROCK_VERSION } } });
        tick();
        assert.equal(pressed(), expected, edition);
        bot.entity.velocity.x = 0.0003;
        tick();
        assert.equal(pressed(), '', `${edition}: let go when the slide is over`);
    }
});

// A bot with the clicks of one: each records the keys held as it goes out.
function clicker() {
    const clicks = [];
    const click = name => async () => { clicks.push(`${name}: ${made.pressed()}`); };
    const methods = { activateBlock: click('use'), _genericPlace: click('place') };
    methods.placeBlock = async () => { await methods.waitsFirst; await made.bot._genericPlace(); };
    const made = landedBot({ floor: LIP, ...LANDED, methods });
    return { ...made, clicks, methods };
}

test('a click that uses a block waits for the slide to end, and goes out with no sneak held', async () => {
    const { bot, walkTick, clicks } = clicker();
    bot.setControlState('forward', true);
    bot.clearControlStates();
    let used = false;
    const using = bot.activateBlock({ position: new Vec3(4, 70, 5) }).then(() => { used = true; });
    let ticks = 0;
    for (; ticks < 20 && !used; ticks++) { await walkTick({ dropped: true }); stays(bot, `tick ${ticks + 1}`); }
    await using;
    assert.deepEqual(clicks, ['use: ']);
    assert.ok(ticks <= 10, `within the slide's few ticks (${ticks})`);
    // Standing, or sneaking because someone asked for it, there is nothing to wait for.
    await bot.activateBlock({ position: new Vec3(4, 70, 5) });
    bot.setControlState('sneak', true);
    await bot.activateBlock({ position: new Vec3(4, 70, 5) });
    assert.deepEqual(clicks, ['use: ', 'use: ', 'use: sneak']);
});

test('a placement begun while the edge is held goes out sneaking, however long it takes to be sent', async () => {
    // `placeBlock` reads the bot's sneak, finds it held and presses none of its own for a chest it builds against.
    const { bot, walkTick, clicks, methods } = clicker();
    let look;
    methods.waitsFirst = new Promise(resolve => { look = resolve; });
    bot.setControlState('forward', true);
    bot.clearControlStates();
    assert.equal(bot.getControlState('sneak'), true);
    const placing = bot.placeBlock();
    for (let i = 0; i < 12; i++) await walkTick({ dropped: true });
    look();
    await placing;
    assert.deepEqual(clicks, ['place: sneak']);
    await walkTick({ dropped: true });
    assert.equal(bot.getControlState('sneak'), false, 'and let go after it');
});

// A bot hanging on what its feet are in, with a turn up to a hatch overhead under way.
async function hanging(name, { registry } = {}) {
    const made = landedBot({ floor: [], x: 5.5, speed: 0 });
    made.bot.entity.onGround = false;
    made.bot.blockAt = () => ({ name });
    if (registry) made.bot.registry = registry;
    const turned = made.bot.look(made.bot.entity.yaw, Math.PI / 2 - 0.01);
    await new Promise(r => setImmediate(r));
    return { ...made, turned };
}

test('every key let go in the middle of a turn on a ladder leaves the bot holding on', async () => {
    const { bot, move, turned } = await hanging('ladder');
    assert.equal(bot.controlState.sneak, true);
    bot.clearControlStates(); // a path reset, or a stopped action
    assert.equal(bot.controlState.sneak, true, 'the turn is still under way');
    for (let i = 0; i < 20; i++) await move();
    await turned;
    assert.equal(bot.controlState.sneak, false, 'and lets go when it is over');
});

test('a bot hangs on through a turn on every vine, by either edition\'s name for it', async () => {
    const registry = registryFactory(`bedrock_${BEDROCK_VERSION}`);
    const vines = Object.keys(registry.blocksByName).filter(name => name.includes('vine'));
    assert.ok(vines.includes('cave_vines_head_with_berries'));
    for (const name of vines) assert.equal((await hanging(name, { registry })).bot.controlState.sneak, true, name);
    for (const name of ['vine', 'cave_vines', 'cave_vines_plant', 'twisting_vines_plant', 'weeping_vines'])
        assert.equal((await hanging(name)).bot.controlState.sneak, true, name);
    assert.equal((await hanging('scaffolding')).bot.controlState.sneak, false);
});

test('the pacer stopped in the middle of a slide lets go of the sneak it held, and keeps one that was asked for', async () => {
    const at = { floor: [[4, 5], [5, 5]], x: 6.19, speed: 0.13 };
    const { bot, walkTick, pacer } = landedBot(at);
    assert.equal(await walkTick({ dropped: true }), 'sneak');
    pacer.stop();
    assert.equal(bot.controlState.sneak, false);
    const asking = landedBot(at);
    await asking.walkTick({ dropped: true });
    asking.bot.setControlState('sneak', true);
    asking.pacer.stop();
    assert.equal(asking.bot.controlState.sneak, true, 'asked for meanwhile: still held');
});

// ---- Walking at a deadly edge ----

/** Walks east off the end of a block, the keys held, for a while: where the bot is, and what was pressed. */
async function walkOff({ floor, health = 20, sprint = false, pathfinder }) {
    const { bot, tick, move, pressed } = landedBot({ floor, x: 5.2, speed: sprint ? 0.25 : 0.05 });
    bot.health = health;
    if (pathfinder) bot.pathfinder = pathfinder;
    const seen = [];
    for (let i = 0; i < 40; i++) {
        bot.setControlState('forward', true);
        bot.setControlState('sprint', sprint);
        bot.entity.yaw = -Math.PI / 2;
        tick();
        seen.push(pressed());
        await move();
    }
    return { bot, seen };
}

test('with the keys held it walks to the edge of a deadly drop and no farther', async () => {
    const { bot, seen } = await walkOff({ floor: LIP });
    stays(bot, 'forty ticks on');
    assert.ok(bot.entity.position.x > 5.9, `it is at the edge: x ${bot.entity.position.x}`);
    assert.equal(seen[0], 'forward', 'away from the edge it walks');
    assert.equal(seen.at(-1), 'forward+sneak');
});

test('it walks off a drop it can take, and not at the health it would die of it', async () => {
    const floor = [...LIP, ...[6, 7, 8, 9, 10].map(x => [x, 5, 65])]; // four and a bit down: one health
    assert.ok((await walkOff({ floor })).bot.entity.position.y < 70);
    stays((await walkOff({ floor, health: 1 })).bot, 'with one health left');
});

test('a walk with no other way out steps off as high as it may drop, and only while it is on its way', async () => {
    const floor = [...LIP, ...[6, 7, 8, 9, 10].map(x => [x, 5, 60])]; // nine down
    const walk = { goal: {}, movements: { maxDropDown: 10 } };
    stays((await walkOff({ floor })).bot, 'on any other walk');
    assert.ok((await walkOff({ floor, pathfinder: walk })).bot.entity.position.y < 69);
    stays((await walkOff({ floor, pathfinder: { ...walk, goal: null } })).bot, 'with no walk under way');
    stays((await walkOff({ floor, pathfinder: walk, health: 6 })).bot, 'at the health it would die of it');
});

test('a drop into water is no deadly one', async () => {
    const floor = [...LIP, ...[6, 7].flatMap(x => [[x, 5, 50, 'water'], [x, 5, 49]])];
    assert.ok((await walkOff({ floor })).bot.entity.position.y < 70);
});

test('a ledge beside a deadly drop is walked without the sneak while the body is on it', async () => {
    const ledge = [];
    for (let x = 4; x <= 20; x++) ledge.push([x, 5]);
    const { bot, seen } = await walkOff({ floor: ledge });
    assert.ok(seen.every(keys => keys === 'forward'), seen.join(', '));
    assert.ok(bot.entity.position.x > 8);
});

test('from a stand with a hair of the body on the rim, keys pressed for a moment do not carry it off', async () => {
    for (const keys of [['forward', 'sprint'], ['forward', 'left', 'sprint']]) {
        const { bot, tick, move } = landedBot({ floor: LIP, x: 6.26, speed: 0 });
        bot.entity.velocity.x = 0;
        for (let i = 0; i < 20; i++) {
            for (const key of keys) bot.setControlState(key, i % 6 < 3);
            tick();
            await move();
        }
        stays(bot, keys.join('+'));
    }
});

test('a step down to a ledge over a deadly drop is taken slowly enough to stand on it, and at a run where there is room', async () => {
    const step = [...LIP, [6, 5, 68]]; // one down, one wide, nothing beyond
    const { bot, seen } = await walkOff({ floor: step, sprint: true });
    assert.equal(bot.entity.position.y, 69, `on the ledge: ${bot.entity.position} (${seen.join(', ')})`);
    const wide = [...LIP, ...[6, 7, 8, 9, 10, 11, 12, 13, 14].map(x => [x, 5, 68])];
    assert.ok((await walkOff({ floor: wide, sprint: true })).seen.slice(0, 12).every(keys => !keys.includes('sneak')));
});

test('a bot that slides down a vine holds on where it ends over a deadly drop, and lets go over a low one', async () => {
    const slide = async ground => {
        const vines = [66, 67, 68, 69, 70, 71].map(y => [5, 5, y, 'vine']);
        const { bot, tick, move } = landedBot({ floor: [...vines, [5, 5, ground]], x: 5.5, speed: 0 });
        bot.entity.onGround = false;
        for (let i = 0; i < 120; i++) { tick(); await move(); }
        return bot.entity.position.y;
    };
    const held = await slide(40);
    assert.ok(held >= 66 && held < 67, `in the last of the vine: ${held}`);
    assert.equal(await slide(63), 64);
});

// ---- Jumps over a deadly drop ----

/** A bot at x that asks for a sprinting jump east until it is down again: with which keys it moved, and where it is then. */
async function leapEast({ floor, x, speed = 0, ticks = 30 }) {
    const { bot, tick, move, pressed } = landedBot({ floor, x, speed });
    const seen = [];
    let landed = false;
    for (let i = 0; i < ticks; i++) {
        void bot.look(-Math.PI / 2, 0);
        landed ||= i > 3 && bot.entity.onGround;
        for (const key of ['forward', 'sprint', 'jump']) bot.setControlState(key, !landed);
        tick();
        seen.push(pressed());
        await move();
    }
    return { bot, seen, on: bot.entity.position };
}

test('a jump up onto a ledge one block wide over a deadly drop is short enough to land on it', async () => {
    const up = [...LIP, [6, 5, 70]];
    for (const [x, speed] of [[4.8, 0.1], [4.6, 0.2], [4.8, 0.2], [4.1, 0.28]]) {
        const { on, seen } = await leapEast({ floor: up, x, speed });
        assert.equal(on.y, 71, `on the ledge from ${x}: ${on} (${seen.join(', ')})`);
    }
    const wide = [...LIP, ...[6, 7, 8, 9, 10, 11, 12].map(x => [x, 5, 70])];
    const run = await leapEast({ floor: wide, x: 5.4, ticks: 10 });
    assert.ok(run.seen.every(keys => !keys.includes('sneak')), `where there is room it jumps as asked: ${run.seen.join(', ')}`);
});

test('a jump that comes down nowhere is not made', async () => {
    for (const [x, speed] of [[5.6, 0], [5, 0.1], [4.8, 0.2]]) {
        const { on } = await leapEast({ floor: LIP, x, speed });
        assert.equal(on.y, 70, `still on the block, from ${x}: ${on}`);
    }
    // Nor once the bot has turned to face it, with every key up meanwhile.
    const { bot, tick, move } = landedBot({ floor: LIP, x: 5.6, speed: 0 });
    for (const key of ['forward', 'sprint', 'jump']) bot.setControlState(key, true);
    for (let i = 0; i < 40; i++) {
        void bot.look(0, 0);
        tick();
        await move();
    }
    stays(bot, 'forty ticks on');
});

test('a jump over a gap that takes a run-up is made on the first tick the bot is fast enough for it', () => {
    const { bot, tick, pressed } = landedBot({ floor: [...LIP, [9, 5], [10, 5], [11, 5]], x: 5.9, speed: 0 });
    const jump = () => { void bot.look(-Math.PI / 2, 0); for (const key of ['forward', 'sprint', 'jump']) bot.setControlState(key, true); };
    tick(jump);
    assert.equal(pressed(), '', 'from a stand it would fall short');
    bot.entity.velocity.x = 0.2;
    tick(jump);
    assert.equal(pressed(), 'forward+jump+sprint');
});

test('a jump refused at the rim leaves the bot held there: with every key up it would slide off', async () => {
    const { bot, tick, move, pressed } = landedBot({ floor: LIP, ...LANDED });
    const seen = [];
    for (let i = 0; i < 12; i++) {
        tick(() => { for (const key of ['forward', 'sprint', 'jump']) bot.setControlState(key, true); });
        seen.push(pressed());
        await move();
        stays(bot, `tick ${i + 1}, keys ${seen.join(', ')}`);
    }
    assert.equal(seen[0], 'sneak');
});

test('from a stand a jump gets no push from its sprint on Bedrock: a gap it would need one for is not jumped', () => {
    for (const [edition, physics, keys] of [['Java', {}, 'forward+jump+sprint'], ['Bedrock', { sprintStartSpeed: 3e-5 }, 'forward+jump+sprint+sneak']]) {
        const { bot, tick, pressed } = landedBot({ floor: [...LIP, [8, 5], [9, 5], [10, 5]], x: 5.5, speed: 0 });
        bot.physics = physics;
        for (const key of ['forward', 'sprint', 'jump']) bot.setControlState(key, true);
        tick();
        assert.equal(pressed(), keys, edition);
    }
});

test('a bot that comes down at a run on the last of a ledge lands sneaking, and stays on it', async () => {
    const { bot, tick, move, pressed } = landedBot({ floor: LIP, x: 5.5, speed: 0.2 });
    bot.entity.position.y = 70.6;
    bot.entity.onGround = false;
    bot.entity.velocity.y = -0.15;
    const seen = [];
    for (let i = 0; i < 20; i++) {
        tick();
        seen.push(pressed());
        await move();
    }
    stays(bot, `twenty ticks on (${seen.join(', ')})`);
    assert.ok(seen.slice(0, 3).includes('sneak'), 'the sneak is there before the ground is');
});

test('a jump nobody is walking for is not made either when it comes down nowhere', async () => {
    const { bot, tick, move } = landedBot({ floor: LIP, x: 5.6, speed: 0 });
    for (const key of ['forward', 'sprint', 'jump']) bot.setControlState(key, true);
    for (let i = 0; i < 40; i++) {
        tick();
        await move();
    }
    stays(bot, 'forty ticks on');
});

test('a jump whose keys are let go in the air is steered to where it was going, or back', async () => {
    const across = [...LIP, ...[8, 9, 10].map(x => [x, 5])]; // two blocks of nothing in between
    for (const [x, speed, after] of [[5.6, 0, 1], [5.6, 0, 4], [5.4, 0.1, 2], [5.2, 0.15, 1], [5, 0, 2]]) {
        const { bot, tick, move, pressed } = landedBot({ floor: across, x, speed });
        const seen = [];
        for (let i = 0; i < 24; i++) {
            void bot.look(-Math.PI / 2, 0);
            for (const key of ['forward', 'sprint', 'jump']) bot.setControlState(key, i < after);
            tick();
            seen.push(pressed());
            await move();
        }
        assert.equal(bot.entity.position.y, 70, `from ${x}, let go after ${after}: ${bot.entity.position} (${seen.join(', ')})`);
        assert.ok(!/forward|back|left|right|sprint/.test(seen.at(-1)), 'and no key is left held');
    }
    // And with its side against a rock face, on the one side as on the other.
    for (const [side, z] of [[4, 5.3], [6, 5.7]]) {
        const face = [5, 6, 7, 8, 9, 10].flatMap(x => [60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72].map(y => [x, side, y]));
        const { bot, tick, move } = landedBot({ floor: [...across, ...face], x: 5.6, speed: 0 });
        bot.entity.position.z = z;
        for (let i = 0; i < 24; i++) {
            void bot.look(-Math.PI / 2, 0);
            for (const key of ['forward', 'sprint', 'jump']) bot.setControlState(key, i < 1);
            tick();
            await move();
        }
        assert.equal(bot.entity.position.y, 70, `along the face at z ${side}: ${bot.entity.position}`);
    }
});

test('a jump stopped short by a block over the gap is steered back to the ledge, as long as that can be reached at all', async () => {
    // The body stands still in the air, and the walk, planned again, asks for its keys every other tick or not at all.
    for (const asks of [() => false, i => i % 2 === 0]) for (const x of [6.7, 6.72, 6.74, 6.76]) {
        const { bot, tick, move, pressed } = landedBot({ floor: LIP, x, speed: 0 });
        Object.assign(bot.entity, { onGround: false, yaw: -Math.PI / 2 + 0.68 });
        bot.entity.position.y = 71;
        bot.entity.velocity.y = 0.165;
        const seen = [];
        for (let i = 0; i < 24; i++) {
            void bot.look(Math.PI / 2, 0);
            for (const key of ['forward', 'sprint']) bot.setControlState(key, asks(i));
            tick();
            seen.push(pressed());
            await move();
        }
        assert.equal(bot.entity.position.y, 70, `from ${x}: ${bot.entity.position} (${seen.join(', ')})`);
    }
});

test('beside a wall the rim is held all the same: the wall is no footing', async () => {
    // Along a rock face to its end, the ledge ending with it. Sneaking is not enough there: the game takes the face for footing.
    const wall = [4, 5, 6, 7, 8].flatMap(x => [66, 67, 68, 69, 70, 71].map(y => [x, 6, y]));
    const { bot, tick, move } = landedBot({ floor: [...LIP, ...wall], x: 5.6, speed: 0 });
    bot.entity.position.z = 5.7;
    for (let i = 0; i < 40; i++) {
        bot.entity.yaw = -Math.PI / 2 - 0.4;
        for (const key of ['forward', 'sprint']) bot.setControlState(key, i % 8 < 5);
        tick();
        await move();
    }
    stays(bot, 'forty ticks on');
});

test('ground it only touches is no footing: a hole one block wide is held at, pressed against the wall beside it', async () => {
    // A wall along its side, and past the hole the ground beside it, level with the ledge: the body slides by that, touching.
    const beside = [[4, 6, 70], [5, 6, 70], [6, 6], [7, 6], [7, 5]];
    const { bot, tick, move } = landedBot({ floor: [...LIP, ...beside], x: 6.28, speed: 0 });
    Object.assign(bot.entity.position, { z: 5.7 });
    for (let i = 0; i < 20; i++) {
        bot.entity.yaw = -Math.PI / 2;
        for (const key of ['forward', 'sprint']) bot.setControlState(key, i % 8 > 4);
        tick();
        await move();
    }
    stays(bot, 'twenty ticks on');
});

test('across the corner of a hole the next move counts, not only where the one after it ends', async () => {
    // Ground to the north-west and to the south-east, and the corner between them: a body across it with no speed is over the
    // holes after one move to the south-east, and would be on the ground again after two.
    const { bot, tick, move } = landedBot({ floor: [[3, 5], [4, 6]], x: 4.29, speed: 0 });
    Object.assign(bot.entity.position, { z: 5.525 });
    bot.entity.yaw = -3 * Math.PI / 4;
    for (let i = 0; i < 12; i++) {
        bot.setControlState('forward', i % 4 === 0);
        await move();
        tick();
    }
    stays(bot, 'three presses on');
});

test('a hair of the body on the rim is no footing to walk on: a turn of the head partway through the move takes it off', async () => {
    const { bot, tick, move } = landedBot({ floor: LIP, x: 6.298, speed: 0 });
    bot.entity.yaw = Math.PI; // along the rim
    tick();
    bot.setControlState('forward', true);
    bot.entity.yaw += 0.05;
    await move();
    await move();
    stays(bot, 'a step on');
});

test('a jump under a low roof is cut short, and not made over a deadly gap it would clear in the open', async () => {
    const gap = [...LIP, ...[8, 9, 10].map(x => [x, 5])], roof = [4, 5, 6, 7, 8, 9].map(x => [x, 5, 72]);
    for (const [floor, crosses] of [[gap, true], [[...gap, ...roof], false]]) {
        const { on } = await leapEast({ floor, x: 5.6, speed: 0.15 });
        assert.equal(on.y, 70, `${crosses ? 'across' : 'still here'}: ${on}`);
        assert.equal(on.x > 7, crosses);
    }
});
