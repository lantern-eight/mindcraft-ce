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
const LANDED = { x: 6.19, speed: 0.13 };
const stays = (bot, when) => assert.equal(bot.entity.position.y, 70, `${when}: still on the block (x ${bot.entity.position.x.toFixed(2)})`);

test('a bot that lands from a sprint on the lip of a block and waits to face its jump stays on the block', async () => {
    // The landing a Bedrock bot died of: 0.12 of its box on the last block before a cliff, 0.09 of a block a
    // tick of speed left, and a jump as its next move that it does not face yet. With every key up it slid
    // 0.17 more, which is off the block.
    const { bot, walkTick } = landedBot({ floor: [[4, 5], [5, 5]], x: 6.18, speed: 0.09 });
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

test('a key pressed between ticks lets the edge go at once: a jump off it is a whole one', async () => {
    const { bot, tick, pressed } = landedBot({ floor: LIP, ...LANDED });
    tick();
    assert.equal(pressed(), 'sneak');
    bot.setControlState('sprint', true);
    bot.setControlState('jump', true);
    assert.equal(pressed(), 'jump+sprint');
});

test('a jump from the edge comes after a move without the sneak: a Bedrock server starts no sprint on the tick it ends', async () => {
    // The turn is done before the slide is, and a new walk asks for a jump straight ahead: neither jumps sneaking.
    for (const dropped of [false, true]) {
        const { bot, walkTick, tick, pressed, move } = landedBot({ floor: LIP, ...LANDED });
        const seen = [];
        if (dropped) for (let i = 0; i < 3; i++) seen.push(await walkTick({ dropped: true }));
        else bot.entity.yaw = -40 * Math.PI / 180;
        for (let i = 0; i < 16 && !seen.at(-1)?.includes('jump'); i++) {
            if (!dropped) { seen.push(await walkTick()); continue; }
            void bot.look(bot.entity.yaw, 0);
            for (const key of ['forward', 'sprint', 'jump']) bot.setControlState(key, true);
            tick();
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
    const { bot, walkTick } = landedBot({ floor: LIP, ...LANDED, reflexes: true });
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

test('a bot whose speed is set to nothing goes on being held where the server moves the player itself', async () => {
    // The pathfinder's stop. A Bedrock server has the player sliding on all the same.
    for (const [edition, expected] of [['bedrock', 'sneak'], ['java', '']]) {
        const { bot, tick, pressed } = landedBot({ floor: LIP, ...LANDED });
        if (edition === 'bedrock') bot.registry = Object.create(bot.registry, { version: { value: { type: 'bedrock', minecraftVersion: BEDROCK_VERSION } } });
        bot.setControlState('forward', true);
        tick();
        bot.clearControlStates();
        bot.entity.velocity.x = 0;
        tick();
        assert.equal(pressed(), expected, edition);
        for (let i = 0; i < 12; i++) tick();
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
async function walkOff({ floor, health = 20, sprint = false }) {
    const { bot, tick, move, pressed } = landedBot({ floor, x: 5.2, speed: sprint ? 0.25 : 0.05 });
    bot.health = health;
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
