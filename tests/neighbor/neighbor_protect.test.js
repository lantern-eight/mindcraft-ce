// SPDX-License-Identifier: CC0-1.0
// Good-neighbor rules: the protection rule, the tree test, and where they are enforced.
//
// The rule and the tree test run on small hand-built worlds read through a stand-in reader, the way
// fair play hands them what the bot knows. The enforcement tests run the real pathfinder's route search
// for a stand-in bot, as the fair-legs tests do. No server, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import pf from 'mineflayer-pathfinder';
import Vec3 from 'vec3';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { planRoute, walkerBot } from '../helpers/walker_bot.js';
import { compileArea, createProtector } from '../../src/agent/neighbor/protect.js';
import { guardBot } from '../../src/agent/neighbor/enforce.js';
import { isNaturalTerrain, isTrunk } from '../../src/agent/library/natural_blocks.js';
import { leftAloneNote } from '../../src/agent/library/left_alone.js';
import { installGoodNeighbor } from '../../src/agent/neighbor/install.js';
import { withAction } from '../../src/agent/action_context.js';
import { javaEdition } from '../../src/agent/edition/java.js';
import { wasBuilt } from '../../src/agent/memory/kinds.js';
import { translateNamesWith } from '../../src/agent/edition/java_names.js';
import { attach } from '../helpers/attach.js';
import { handling } from '../helpers/turn.js';

/** A protector over a fixture world, reading every cell (as with fair play off), with memory's tags in `tags`. */
function protectorFor(world, { tags = new Map(), owners = new Map(), session = new Map(), action = () => null, grants = new Map(), areas = [], hidden = () => false, now = () => 0 } = {}) {
    const read = (x, y, z) => {
        if (hidden(x, y, z)) return null;
        const id = world.getStateId(x, y, z);
        if (id == null) return null;
        const name = world.registry.blocksByStateId[id].name;
        return { name, placedLeaves: name.endsWith('_leaves') ? javaEdition.leavesPersist(world.registry, id) : null };
    };
    const protector = createProtector({
        read, areas, now,
        tagOf: (x, y, z) => tags.get(`${x},${y},${z}`) ?? null,
        ownerOf: (x, y, z) => owners.get(`${x},${y},${z}`) ?? null,
        placedNow: (x, y, z) => session.get(`${x},${y},${z}`) ?? null,
        currentAction: action,
        grantsAt: (x, y, z) => (grants.has(`${x},${y},${z}`) ? [{ by: grants.get(`${x},${y},${z}`), ownOnly: false }] : []),
        leavesPersist: id => javaEdition.leavesPersist(world.registry, id),
    });
    const blockAt = (x, y, z) => {
        const id = world.getStateId(x, y, z);
        return { name: world.registry.blocksByStateId[id].name, stateId: id, position: { x, y, z } };
    };
    return { protector, refusal: (x, y, z) => protector.refusal(blockAt(x, y, z)) };
}

/** Fills a box with a block in a chosen state (the fixture's own fill takes the default state). */
function fillState(world, name, [x0, y0, z0], [x1, y1, z1], props) {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) world.set(name, x, y, z, props);
}

/** An oak tree on grass: a trunk from `y0` up `height` logs, under a blob of grown leaves. */
function oak(world, x, z, { y0 = 1, height = 5, leaves = { persistent: 'false' } } = {}) {
    world.set('grass_block', x, y0 - 1, z);
    for (let dy = -2; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
        if (dy === 1 && (Math.abs(dx) === 2 || Math.abs(dz) === 2)) continue;
        world.set('oak_leaves', x + dx, y0 + height - 1 + dy, z + dz, leaves);
    }
    for (let y = y0; y < y0 + height; y++) world.set('oak_log', x, y, z);
}

test('natural ground is free and made things are not, by name', () => {
    for (const name of ['stone', 'dirt', 'grass_block', 'deepslate', 'sand', 'diamond_ore', 'deepslate_iron_ore', 'netherrack', 'end_stone', 'poppy',
        'brittle_ice', 'icicle', 'ice_crystal'])
        assert.equal(isNaturalTerrain(name), true, name);
    for (const name of ['oak_planks', 'cobblestone', 'glass', 'white_wool', 'rail', 'torch', 'stone_bricks', 'wheat', 'obsidian', 'chest'])
        assert.equal(isNaturalTerrain(name), false, name);
    // The sulfur caves are nobody's: their rock and the spikes on it are ground like any other cave's.
    for (const name of ['sulfur', 'potent_sulfur', 'cinnabar', 'sulfur_spike', 'pointed_dripstone', 'dripstone_block'])
        assert.equal(isNaturalTerrain(name), true, name);
    for (const name of ['sulfur_bricks', 'polished_cinnabar', 'chiseled_sulfur']) assert.equal(isNaturalTerrain(name), false, name);
    assert.equal(isTrunk('oak_log'), true);
    assert.equal(isTrunk('stripped_oak_log'), false, 'a stripped log is worked wood');
    assert.equal(isTrunk('oak_wood'), false, 'bark on all sides is a building block');
});

test('a block that turns up where the bot saw empty space was built, unless it got there by itself', () => {
    assert.equal(wasBuilt('air', 'oak_planks'), true, 'planks appeared');
    assert.equal(wasBuilt('air', 'dirt'), true, 'dirt does not grow into empty space: someone stacked it');
    assert.equal(wasBuilt('stone', 'cobblestone'), true, 'a remembered block replaced');
    assert.equal(wasBuilt(null, 'oak_planks'), false, 'never seen before proves nothing');
    // A spike grows from a cave's roof and falls from it, the sulfur caves' as much as pointed dripstone.
    for (const spike of ['pointed_dripstone', 'sulfur_spike']) assert.equal(wasBuilt('air', spike), false, `${spike} grew or fell there`);
    assert.equal(wasBuilt('air', 'gravel'), false, 'gravel falls');
    assert.equal(wasBuilt('air', 'oak_log'), false, 'saplings grow into trees');
    assert.equal(wasBuilt('air', 'oak_leaves'), false);
    assert.equal(wasBuilt('air', 'wheat'), false, 'crops grow');
    assert.equal(wasBuilt('grass_block', 'dirt'), false, 'grass dies back');
    assert.equal(wasBuilt('lava', 'cobblestone'), false, 'lava meeting water');
    assert.equal(wasBuilt('copper_block', 'exposed_copper'), false, 'copper weathers');
    assert.equal(wasBuilt('oak_planks', 'air'), false, 'a block gone is not a block built');
});

test('on Bedrock, a block that only changed its state under another name was not built', () => {
    // Bedrock names a burning furnace or a lit lamp as a block of its own; Java keeps one block with a property.
    translateNamesWith(name => ({ lit_furnace: { name: 'furnace' }, lit_redstone_lamp: { name: 'redstone_lamp' } })[name] ?? null);
    try {
        assert.equal(wasBuilt('furnace', 'lit_furnace'), false, 'a furnace lit');
        assert.equal(wasBuilt('lit_furnace', 'furnace'), false, 'and gone out');
        assert.equal(wasBuilt('redstone_lamp', 'lit_redstone_lamp'), false);
        assert.equal(wasBuilt('furnace', 'chest'), true, 'another block in its place still was');
    } finally { translateNamesWith(null); }
});

test('the rule: own blocks free, built and made blocks protected, natural ground free', () => {
    const world = fixtureWorld();
    world.fill('stone', [-8, 0, -8], [8, 0, 8]);
    world.set('oak_planks', 2, 1, 0);
    world.set('cobblestone', 3, 1, 0);
    world.set('dirt', 4, 1, 0);
    world.set('dirt', 5, 1, 0);
    const tags = new Map([['3,1,0', 'placed'], ['4,1,0', 'built']]);
    const { refusal } = protectorFor(world, { tags });
    assert.equal(refusal(0, 0, 0), null, 'stone');
    assert.equal(refusal(2, 1, 0)?.why, 'made', 'planks');
    assert.equal(refusal(3, 1, 0), null, 'cobblestone the bot placed itself');
    assert.equal(refusal(4, 1, 0)?.why, 'built', 'dirt the bot saw someone put there');
    assert.equal(refusal(5, 1, 0), null, 'dirt it knows nothing about');
});

test('the bot\'s own blocks: one to take down again is free, one built to stay is someone\'s', () => {
    const world = fixtureWorld();
    world.fill('stone', [-8, 0, -8], [8, 0, 8]);
    for (const x of [2, 3, 4, 5, 6]) world.set('cobblestone', x, 1, 0);
    world.set('dirt', 7, 1, 0);
    const tags = new Map([['2,1,0', 'placed'], ['3,1,0', 'kept'], ['4,1,0', 'kept'], ['7,1,0', 'kept']]);
    const owners = new Map([['4,1,0', 'Steve']]);
    // Placed since the bot started: a pillar block, and a wall block (world memory may be off, or behind).
    const session = new Map([['5,1,0', { kind: 'temporary' }], ['6,1,0', { kind: 'kept' }]]);
    const { refusal } = protectorFor(world, { tags, owners, session });
    assert.equal(refusal(2, 1, 0), null, 'a pillar block it placed');
    assert.equal(refusal(3, 1, 0)?.why, 'kept', 'a wall block it built on its own idea');
    assert.match(refusal(3, 1, 0).text, /I built it to keep/);
    assert.equal(refusal(4, 1, 0)?.owner, 'Steve', 'one built for a player is theirs');
    assert.match(refusal(4, 1, 0).text, /I built it for Steve/);
    assert.equal(refusal(5, 1, 0), null, 'a pillar block placed this session');
    assert.equal(refusal(6, 1, 0)?.why, 'kept', 'a wall block placed this session');
    assert.equal(refusal(7, 1, 0)?.why, 'kept', 'kept dirt too: what it is made of doesn\'t matter');
});

test('the action that built a block may rework it while it runs; nothing else may', () => {
    const world = fixtureWorld();
    world.fill('stone', [-8, 0, -8], [8, 0, 8]);
    world.set('oak_planks', 2, 1, 0);
    world.set('crafting_table', 3, 1, 0);
    const session = new Map([['2,1,0', { kind: 'kept', action: 7 }], ['3,1,0', { kind: 'kept', action: 7 }]]);
    let running = 7;
    const { refusal } = protectorFor(world, { session, action: () => running });
    assert.equal(refusal(2, 1, 0), null, 'the build fixes its own misplaced plank');
    assert.equal(refusal(3, 1, 0), null, 'crafting takes back the table it put down');
    running = 8;
    assert.equal(refusal(2, 1, 0)?.why, 'kept', 'the next action leaves it alone');
    running = null;
    assert.equal(refusal(3, 1, 0)?.why, 'kept', 'and so does the pathfinder, outside every action');
});

test('a block built for a player is let go only by that player; the bot\'s own by any player', () => {
    const world = fixtureWorld();
    world.fill('stone', [-8, 0, -8], [8, 0, 8]);
    world.set('oak_planks', 2, 1, 0);
    world.set('oak_planks', 3, 1, 0);
    const tags = new Map([['2,1,0', 'kept'], ['3,1,0', 'kept']]);
    const owners = new Map([['2,1,0', 'Steve']]);
    const grants = new Map([['2,1,0', 'Alex'], ['3,1,0', 'Alex']]);
    const { refusal } = protectorFor(world, { tags, owners, grants });
    assert.equal(refusal(2, 1, 0)?.why, 'kept', 'Alex can\'t give away Steve\'s wall');
    assert.equal(refusal(3, 1, 0), null, 'the bot\'s own wall, Alex may');
    grants.set('2,1,0', 'Steve');
    assert.equal(refusal(2, 1, 0), null, 'Steve may');
});

test('an order that names the block takes down one the bot built on its own idea, and no other', () => {
    const world = fixtureWorld();
    world.fill('stone', [-8, 0, -8], [8, 0, 8]);
    for (const x of [2, 3, 4, 5]) world.set('oak_planks', x, 1, 0);
    const tags = new Map([['2,1,0', 'kept'], ['3,1,0', 'kept'], ['4,1,0', 'kept']]);
    const area = compileArea({ name: 'Garden', min: { x: 4, y: 0, z: 0 }, max: { x: 4, y: 4, z: 0 } });
    const { protector } = protectorFor(world, { tags, owners: new Map([['3,1,0', 'Steve']]), areas: [area] });
    const plank = x => ({ name: 'oak_planks', position: { x, y: 1, z: 0 } }), named = x => protector.refusal(plank(x), { named: true });
    assert.equal(named(2), null);
    assert.equal(protector.refusal(plank(2))?.why, 'kept', 'without an order it stands');
    assert.equal(named(3)?.owner, 'Steve', 'built for a player');
    assert.equal(named(4)?.why, 'area');
    assert.equal(named(5)?.why, 'made', 'someone else\'s');
});

test('another module\'s say hears whose a block of the bot\'s own is, and frees only what no area protects', () => {
    const world = fixtureWorld();
    world.fill('stone', [-8, 0, -8], [8, 0, 8]);
    for (const x of [2, 3, 4, 5]) world.set('dirt', x, 1, 0);
    const tags = new Map([['2,1,0', 'kept'], ['3,1,0', 'kept'], ['4,1,0', 'kept']]);
    const owners = new Map([['3,1,0', 'Steve']]);
    // Without world memory, whom a block of this session was built for is kept with it.
    const session = new Map([['5,1,0', { kind: 'kept', owner: 'Alex' }]]);
    const area = compileArea({ name: 'Garden', min: { x: 4, y: 0, z: 0 }, max: { x: 4, y: 4, z: 0 } });
    const { protector, refusal } = protectorFor(world, { tags, owners, session, areas: [area] });
    const asked = [];
    const take = protector.permit(cell => { asked.push([cell.x, cell.own, cell.owner]); return cell.own === 'kept' && !cell.owner ? { ok: true } : null; });
    assert.equal(refusal(2, 1, 0), null, 'its own, built on its own idea');
    assert.equal(refusal(3, 1, 0)?.owner, 'Steve');
    assert.equal(refusal(4, 1, 0)?.why, 'area');
    assert.equal(refusal(5, 1, 0)?.owner, 'Alex');
    assert.deepEqual(asked, [[2, 'kept', null], [3, 'kept', 'Steve'], [5, 'kept', 'Alex']]);
    take();
    assert.equal(refusal(2, 1, 0)?.why, 'kept');
});

test('logs the bot built to keep are no tree; its own block beside a tree doesn\'t make the tree a cabin', () => {
    const world = fixtureWorld();
    world.fill('stone', [-8, -1, -8], [8, -1, 8]);
    oak(world, 0, 0);
    world.set('crafting_table', 1, 1, 0);             // the bot's, put down beside the trunk
    oak(world, 5, 5);                                 // and a tree's shape whose logs the bot set itself
    const tags = new Map([['1,1,0', 'kept']]);
    for (let y = 1; y <= 5; y++) tags.set(`5,${y},5`, 'kept');
    const { refusal } = protectorFor(world, { tags });
    assert.equal(refusal(0, 1, 0), null, 'the tree beside its table is still a tree');
    assert.equal(refusal(5, 1, 5)?.why, 'kept', 'its own logs stay, however much like a tree they look');
});

test('a protected area from the settings covers everything in it, natural or not', () => {
    const world = fixtureWorld();
    world.fill('stone', [-8, 0, -8], [8, 0, 8]);
    const box = compileArea({ name: 'Base', min: { x: 2, y: -5, z: 2 }, max: { x: 6, y: 5, z: 6 } });
    const ring = compileArea({ name: 'Farm', x: -5, z: -5, radius: 2 });
    assert.equal(compileArea({ name: 'broken' }), null, 'an area with no shape is refused');
    const { refusal } = protectorFor(world, { areas: [box, ring] });
    assert.equal(refusal(3, 0, 3)?.why, 'area');
    assert.match(refusal(3, 0, 3).text, /"Base"/);
    assert.equal(refusal(-5, 0, -5)?.why, 'area');
    assert.equal(refusal(0, 0, 0), null);
});

test('a tree is free to fell, and stays a tree while it is felled', () => {
    const world = fixtureWorld();
    world.fill('stone', [-8, -1, -8], [8, -1, 8]);
    oak(world, 0, 0);
    const now = { t: 0 };
    const { refusal } = protectorFor(world, { now: () => now.t });
    assert.equal(refusal(0, 1, 0), null, 'the lowest log of a tree');
    // The bottom two logs are cut and the leaves fall: what is left is still the tree it was.
    world.set('air', 0, 1, 0);
    world.set('air', 0, 2, 0);
    world.fill('air', [-2, 3, -2], [2, 6, 2]);
    world.set('oak_log', 0, 3, 0); world.set('oak_log', 0, 4, 0); world.set('oak_log', 0, 5, 0);
    assert.equal(refusal(0, 3, 0), null, 'a half-felled trunk');
});

test('a piece of a felled tree\'s trunk the bot had not seen before is still that tree\'s', () => {
    const world = fixtureWorld();
    oak(world, 0, 0, { height: 6 });
    let below = true;
    const { refusal } = protectorFor(world, { hidden: (x, y) => below && y <= 2 });
    assert.equal(refusal(0, 3, 0), null, 'up in the tree, with its foot out of sight');
    // The trunk over the hidden piece is cut, and the bot stands on what is left of it, the leaves out of its reach.
    world.fill('air', [0, 3, 0], [0, 6, 0]);
    world.fill('air', [-1, 3, -1], [1, 5, 1]);
    below = false;
    assert.equal(refusal(0, 2, 0), null);
    world.set('oak_log', 9, 1, 0);
    assert.equal(refusal(9, 1, 0)?.why, 'not a tree', 'a log where no tree stood');
    world.set('glass', 1, 2, 0);
    world.fill('oak_log', [3, 1, 0], [3, 2, 0]);
    assert.equal(refusal(3, 2, 0)?.why, 'not a tree');
});

test('a log cabin is not a tree, even under a tree\'s leaves', () => {
    const world = fixtureWorld();
    world.fill('stone', [-8, -1, -8], [8, -1, 8]);
    // A wall of logs with a plank door frame, under a canopy of grown leaves.
    world.fill('oak_log', [0, 0, 0], [4, 3, 0]);
    world.set('oak_planks', 2, 0, 0); world.set('oak_planks', 2, 1, 0);
    world.fill('oak_leaves', [-1, 4, -1], [5, 4, 1]); // grown leaves: the default state
    const { refusal } = protectorFor(world);
    assert.equal(refusal(0, 0, 0)?.why, 'not a tree');
    assert.equal(refusal(4, 3, 0)?.why, 'not a tree');
});

test('a pillar of logs with no canopy, or under placed leaves, is not a tree', () => {
    const world = fixtureWorld();
    world.fill('stone', [-8, -1, -8], [8, -1, 8]);
    world.fill('oak_log', [0, 0, 0], [0, 4, 0]);
    world.fill('birch_log', [4, 0, 0], [4, 4, 0]);
    fillState(world, 'birch_leaves', [3, 5, -1], [5, 5, 1], { persistent: 'true' });
    const { refusal } = protectorFor(world);
    assert.equal(refusal(0, 0, 0)?.why, 'not a tree', 'bare pillar');
    assert.equal(refusal(4, 0, 0)?.why, 'not a tree', 'leaves a player placed are no canopy');
    assert.equal(refusal(4, 5, 0)?.why, 'made', 'and the placed leaves themselves are protected');
});

test('a bare trunk running up out of sight is taken for a tree, until its top is seen bare', () => {
    const world = fixtureWorld();
    world.fill('stone', [-8, -1, -8], [8, -1, 8]);
    world.fill('oak_log', [0, 0, 0], [0, 4, 0]);       // a pillar with nothing on top
    let looked = false, t = 0;
    const { refusal } = protectorFor(world, { hidden: (x, y) => !looked && y >= 3, now: () => t });
    assert.equal(refusal(0, 0, 0), null, 'its top out of sight: a tree, as a player at its foot would take it');
    looked = true;
    t += 10_000;
    assert.equal(refusal(0, 0, 0)?.why, 'not a tree', 'seen whole, with no leaves on it');
});

test('a wall of logs whose top is out of sight is still not a tree: it is wider than a trunk', () => {
    const world = fixtureWorld();
    world.fill('stone', [-8, -1, -8], [8, -1, 8]);
    world.fill('oak_log', [0, 0, 0], [4, 4, 0]);
    const { refusal } = protectorFor(world, { hidden: (x, y) => y >= 3 });
    assert.equal(refusal(0, 0, 0)?.why, 'not a tree');
});

test('a 2x2 spruce is a tree', () => {
    const world = fixtureWorld();
    world.fill('podzol', [-8, 0, -8], [8, 0, 8]);
    world.fill('spruce_log', [0, 1, 0], [1, 20, 1]);
    for (let y = 8; y <= 22; y += 2) world.fill('spruce_leaves', [-2, y, -2], [3, y, 3]);
    world.fill('spruce_log', [0, 8, 0], [1, 20, 1]); // the trunk runs through its own leaves
    const { refusal } = protectorFor(world);
    assert.equal(refusal(0, 1, 0), null);
    assert.equal(refusal(1, 1, 1), null);
});

// ---- Enforcement ----

function plankWallWorld() {
    const world = fixtureWorld({ min: [-32, -4, -32], max: [32, 16, 32] });
    world.fill('stone', [-32, 0, -32], [32, 0, 32]);
    // A sealed room of planks around the target, and a stone hill beside the way.
    world.fill('oak_planks', [8, 1, -2], [12, 4, 2]);
    world.fill('air', [9, 1, -1], [11, 3, 1]);
    return world;
}

test('the pathfinder digs through stone but never plans through a player\'s planks', () => {
    const world = plankWallWorld();
    const bot = walkerBot(world);
    const { protector } = protectorFor(world);
    const unguard = attach(bot, ctx => { guardBot(ctx, protector); return ctx.stop; });
    try {
        const movements = new pf.Movements(bot);
        const into = planRoute(bot, movements, new pf.goals.GoalBlock(10, 1, 0));
        assert.notEqual(into.status, 'success', 'no way into the sealed plank room');
        assert.equal(into.path.some(step => step.toBreak?.some(b => world.registry.blocksByStateId[world.getStateId(b.x, b.y, b.z)]?.name === 'oak_planks')), false);
        world.fill('stone', [3, 1, 4], [5, 3, 8]);
        const through = planRoute(bot, new pf.Movements(bot), new pf.goals.GoalBlock(4, 1, 6));
        assert.equal(through.status, 'success', 'stone is dug through as before');
        // And a block the pathfinder may break is still the library's call first.
        const noDig = new pf.Movements(bot);
        noDig.canDig = false;
        assert.equal(noDig.safeToBreak(bot.blockAt(new Vec3(4, 1, 6))), false);
    } finally { unguard(); }
    const unguarded = planRoute(bot, new pf.Movements(bot), new pf.goals.GoalBlock(10, 1, 0));
    assert.equal(unguarded.status, 'success', 'without the rule the pathfinder digs in, as stock Mindcraft does');
});

test('digging a protected block is refused with words the model can act on', async () => {
    const world = plankWallWorld();
    const bot = walkerBot(world);
    let dug = null;
    bot.dig = async block => { dug = block.name; };
    const { protector } = protectorFor(world);
    const unguard = attach(bot, ctx => { guardBot(ctx, protector); return ctx.stop; });
    try {
        await assert.rejects(bot.dig(bot.blockAt(new Vec3(8, 1, 0))), error => error.code === 'good_neighbor'
            && /Breaking oak_planks at 8, 1, 0 refused: oak_planks isn't natural ground/.test(error.message));
        assert.equal(dug, null);
        await bot.dig(bot.blockAt(new Vec3(0, 0, 0)));
        assert.equal(dug, 'stone');
    } finally { unguard(); }
});

test('a refused dig of a block built for a player says whose it is, and who can let it go', async () => {
    const world = plankWallWorld();
    const bot = walkerBot(world);
    bot.dig = async () => {};
    const { protector } = protectorFor(world, { tags: new Map([['8,1,0', 'kept']]), owners: new Map([['8,1,0', 'Steve']]) });
    const unguard = attach(bot, ctx => { guardBot(ctx, protector); return ctx.stop; });
    try {
        await assert.rejects(bot.dig(bot.blockAt(new Vec3(8, 1, 0))), error => error.reason === 'kept'
            && /refused: I built it for Steve\. It is Steve's: leave it standing, or ask them \(they can let you break it by typing !allowBreak 8, 1, 0\)/.test(error.message));
    } finally { unguard(); }
});

test('the install reads the settings, and judges what the bot placed this session while it stands', async () => {
    const world = plankWallWorld();
    const bot = walkerBot(world);
    bot.dig = async () => {};
    // One agent for the bot: a kernel is one agent's.
    const agent = { bot };
    const off = installGoodNeighbor(agent, { config: { fair_play: 'off', good_neighbor: { protect_builds: false, protect_chests: false, protect_animals: false, protect_players: false, close_gates: false } } });
    assert.equal(off, null, 'every rule off: nothing is installed');
    // The chest rule alone: the bot's hands at a chest are held, and nothing else.
    const dig = bot.dig;
    const chestsOnly = installGoodNeighbor(agent, { config: { fair_play: 'off', good_neighbor: { protect_builds: false, protect_animals: false, protect_players: false, close_gates: false } } });
    assert.deepEqual([chestsOnly.protector, chestsOnly.grants, chestsOnly.mobRule], [null, null, null]);
    assert.equal(bot.dig, dig);
    chestsOnly.stop();
    const on = installGoodNeighbor(agent, { config: { fair_play: 'off', good_neighbor: { protect_builds: true, protected_areas: [{ name: 'x' }] } } });
    try {
        await assert.rejects(bot.dig(bot.blockAt(new Vec3(8, 1, 0))));
        // The pathfinder puts the plank down to get somewhere: the bot may take it down again.
        bot.pathfinder.isBuilding = () => true;
        bot.emit('blockPlaced', null, { position: new Vec3(8, 1, 0), name: 'oak_planks' });
        bot.pathfinder.isBuilding = () => false;
        await bot.dig(bot.blockAt(new Vec3(8, 1, 0)));
        // Someone else puts their own block where the bot's was: that one is theirs.
        bot.emit('blockUpdate', null, { position: new Vec3(8, 1, 0), name: 'air' });
        bot.emit('blockUpdate', null, { position: new Vec3(8, 1, 0), name: 'oak_planks' });
        await assert.rejects(bot.dig(bot.blockAt(new Vec3(8, 1, 0))));
        // A plank the bot builds to stay is left alone once the action that built it is over.
        bot.emit('diggingCompleted', bot.blockAt(new Vec3(8, 1, 0)));
        const build = { id: 'build', bot, signal: new AbortController().signal, cleanups: new Set() };
        await withAction(build, async () => {
            bot.emit('blockPlaced', null, { position: new Vec3(8, 1, 0), name: 'oak_planks' });
            await bot.dig(bot.blockAt(new Vec3(8, 1, 0)));
            bot.emit('blockPlaced', null, { position: new Vec3(8, 1, 0), name: 'oak_planks' });
        });
        await assert.rejects(bot.dig(bot.blockAt(new Vec3(8, 1, 0))),
            /refused: I built it to keep\. You built it yourself: to take down that one block, use !breakBlockAt\. Otherwise leave it standing/);
        // Collecting, which passes over the block, says it in the same words (library/left_alone.js).
        assert.match(leftAloneNote(bot, bot.blockAt(new Vec3(8, 1, 0))),
            /^The oak_planks found may not be broken\. Breaking oak_planks at 8, 1, 0 refused: I built it to keep\./);
    } finally { on.stop(); }
});

test('installed, a walk the building action sent the bot on may dig through what that action built, while it runs', () => {
    const world = plankWallWorld();
    world.set('air', 8, 1, 0);
    const bot = walkerBot(world);
    const build = { id: 'hut', bot, signal: new AbortController().signal, cleanups: new Set() };
    const agent = { bot, name: 'Bot', actions: { owner: build } };
    const on = installGoodNeighbor(agent, { config: { fair_play: 'off', good_neighbor: { protect_builds: true } } });
    const plank = { name: 'oak_planks', position: new Vec3(8, 1, 0) };
    try {
        withAction(build, () => {
            world.set('oak_planks', 8, 1, 0);
            bot.emit('blockPlaced', null, { position: new Vec3(8, 1, 0), name: 'oak_planks' });
        });
        // The pathfinder asks from its own loop, outside the action: the hut's wall is free to the walk out of it.
        assert.equal(on.protector.refusal(plank)?.why, 'kept', 'with no walk under way');
        withAction(build, () => bot.pathfinder.setGoal(new pf.goals.GoalBlock(20, 1, 0)));
        assert.equal(on.protector.refusal(plank), null, 'the walk the hut\'s own action set');
        // Not once that action is over, nor for a walk another action set.
        agent.actions.owner = null;
        assert.equal(on.protector.refusal(plank)?.why, 'kept', 'the action is over');
        const other = { id: 'other', bot, signal: new AbortController().signal, cleanups: new Set() };
        agent.actions.owner = other;
        withAction(other, () => bot.pathfinder.setGoal(new pf.goals.GoalBlock(20, 1, 0)));
        assert.equal(on.protector.refusal(plank)?.why, 'kept', 'another action\'s walk');
        agent.actions.owner = build;
        bot.pathfinder.setGoal(new pf.goals.GoalBlock(20, 1, 0));
        assert.equal(on.protector.refusal(plank)?.why, 'kept', 'a walk set outside any action');
    } finally { bot.pathfinder.setGoal(null); on.stop(); }
});

test('installed, a player\'s grant in chat lets the bot break that block, once', async () => {
    const world = plankWallWorld();
    const bot = walkerBot(world);
    bot.dig = async () => {};
    const said = [];
    const agent = { bot, name: 'Bot', handleMessage: handling(async () => false), openChat: text => said.push(text) };
    const on = installGoodNeighbor(agent, { config: { fair_play: 'off', good_neighbor: { protect_builds: true } } });
    try {
        await assert.rejects(bot.dig(bot.blockAt(new Vec3(8, 1, 0))), /a player can let you break it by typing !allowBreak 8, 1, 0/);
        await agent.handleMessage('Steve', '!allowBreak 8 1 0');
        assert.match(said[0], /^Okay, Steve: I may break the block at 8, 1, 0/);
        await bot.dig(bot.blockAt(new Vec3(8, 1, 0)));
        bot.emit('diggingCompleted', bot.blockAt(new Vec3(8, 1, 0)));
        await assert.rejects(bot.dig(bot.blockAt(new Vec3(8, 1, 0))), 'used up once broken');
    } finally { on.stop(); }
});
