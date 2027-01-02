// SPDX-License-Identifier: CC0-1.0
// Mindcraft's stock skills, one at a time, on a real server of either edition (no model calls, free to run).
//   node tests/live/skills_scenarios.js [--edition=java|bedrock] [--port=55964] [--only=useDoor,goToBed]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js). `--only=` runs the scenes whose names start
// with one of the words given, a dot standing for any letter, and fails where there is none.
//
// The skills were written for Java Edition and there is one copy of them. This calls each the way the
// agent does, with fair play off, and checks what it did in the world. Each skill gets its own scene,
// built from the server console, and its own inventory, so one failing does not spoil the next. The few
// skills that need another player get a second bot, which joins for them and only stands where it is put.
//
// The skills other scripts run on both editions are left to them: crafting (crafting_scenarios.js), mining
// (mining_scenarios.js), smelting and clearing a furnace (smelting_scenarios.js), tilling
// (look_first_scenarios.js), picking items up (travel_scenarios.js) and trading (villager_scenarios.js).
//
// A skill listed in GAPS is known not to work on that edition yet. It is tried anyway and never fails the
// run; when it starts working the output says so. Every other skill has to work, and all of them are tried
// before the run reports.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { createReport } from './bedrock_fixture.js';
import { editionOf } from '../../src/agent/edition/index.js';
import { NO_FOOD } from '../../src/agent/edition/foods.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const port = Number(arg('port') || 55964);
const only = arg('only')?.split(',').map(word => new RegExp(`^${word}`));
const NAME = 'Skilled';
const FRIEND = 'Friend';
const G = GROUND_Y;

// Known not to work yet, by edition and the start of each scene's name. Keep in step with docs/bedrock.md.
const GAPS = { java: [], bedrock: [] };

const report = createReport();
const stage = await openStage({ port });
const cmd = stage.cmd;

let bot, friend, skills, world, woolOf, initBot, blockToPlace;
// A scene is built round the middle of a square of the flat world, the bot starting at its middle.
const at = (dx, dy, dz) => new Vec3(dx, G + dy, dz);
const xyz = position => `${position.x} ${position.y} ${position.z}`;
const count = name => bot.inventory.items().filter(item => item.name === name).reduce((sum, item) => sum + item.count, 0);
/** How many of an item a chest holds, as the server says. */
const inChest = async (dx, dy, dz, name) => {
    const { x, y, z } = at(dx, dy, dz);
    return (await stage.contents(bot, x, y, z)).filter(item => item?.name === name).reduce((sum, item) => sum + item.count, 0);
};
const blockName = (dx, dy, dz) => bot.blockAt(at(dx, dy, dz))?.name;
const setblock = (dx, dy, dz, block) => cmd(`setblock ${xyz(at(dx, dy, dz))} ${block}`);
const said = () => bot.output.trim().split('\n').slice(-2).join(' / ');
const isOpen = block => Boolean(block?._properties?.open ?? block?._properties?.open_bit); // Bedrock's name for it is open_bit
const SNOW_BLOCK = stage.block('snow_block');

/** Hands the bot items, and waits until it holds them. */
async function give(item, n = 1) {
    const before = count(item);
    await cmd(`give ${NAME} ${item} ${n}`);
    await waitFor(() => count(item) >= before + n, 5000, () => `the bot was not given its ${n} ${item}`);
}

/** Puts a player at a spot of the square, and waits until its own bot is there. */
async function put(who, dx, dy, dz) {
    const spot = at(dx, dy, dz).offset(0.5, 0, 0.5);
    await cmd(`tp ${who.username} ${spot.x} ${spot.y} ${spot.z}`);
    await waitFor(() => who.entity.position.distanceTo(spot) < 1, 5000, () => `${who.username} was not moved to ${spot}`);
    await delay(400);
}

// Back to flat ground with air above it and nothing on it, peaceful and at noon, the bot at the middle
// with empty hands. Two layers of dirt lie under the grass, so a hole two deep has a floor.
async function reset() {
    bot.interrupt_code = false;
    if (bot.currentWindow) bot.closeWindow(bot.currentWindow);
    await cmd(`fill ${xyz(at(-8, 0, -8))} ${xyz(at(8, 24, 8))} air`);
    await cmd(`fill ${xyz(at(-8, -1, -8))} ${xyz(at(8, -1, 8))} grass_block`);
    await cmd(`fill ${xyz(at(-8, -3, -8))} ${xyz(at(8, -2, 8))} dirt`);
    // Twice: an animal that dies leaves its meat behind.
    await stage.clearEntities();
    await stage.clearEntities();
    await cmd('difficulty peaceful');
    await cmd('time set noon');
    await stage.clearEffects(NAME);
    await cmd(`clear ${NAME}`);
    await put(bot, 0, 0, 0);
    await waitFor(() => bot.inventory.items().length === 0, 5000, () => 'the bot\'s inventory was not emptied').catch(() => {});
    bot.output = '';
}

const nearest = name => Object.values(bot.entities)
    .filter(entity => entity.name === name && entity !== bot.entity)
    .sort((a, b) => a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position))[0];

/** The name of the item a dropped-item entity holds, as either edition's bot keeps it. */
const droppedName = entity => {
    try { return (entity.getDroppedItem?.() ?? entity.item)?.name ?? '?'; } catch { return '?'; }
};

// The second player, put at a spot, once the first bot has seen it there.
async function friendAt(dx, dy, dz) {
    if (!friend) {
        friend = initBot(FRIEND);
        friend.on('error', error => console.error('Second bot error:', error.message));
        await stage.join(friend);
        await cmd(`clear ${FRIEND}`);
        await delay(2000);
    }
    await put(friend, dx, dy, dz);
    const spot = at(dx, dy, dz).offset(0.5, 0, 0.5);
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
        const seen = bot.players[FRIEND]?.entity;
        if (seen && seen.position.distanceTo(spot) < 1.5) return seen;
        await delay(200);
    }
    throw new Error(`The first bot does not see ${FRIEND} where it was put`);
}

// A skill that never comes back must not hold up the rest: it is told to stop, as the agent would.
async function withinTime(promise, ms, what) {
    let timer;
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} did not finish in ${ms / 1000} s`)), ms); });
    try {
        return await Promise.race([promise, late]);
    } catch (error) {
        bot.interrupt_code = true;
        bot.pathfinder?.stop();
        bot.clearControlStates?.();
        await delay(1200);
        throw error;
    } finally {
        clearTimeout(timer);
    }
}

// Each: the scene, the call, and what must be true afterwards.
const walk = [
    { name: 'getBiomeName: the biome the bot stands in', run() {
        // Both test worlds are flat worlds, which are all plains. Each edition's chunks carry the biome as its
        // own number; the bot reads it from the chunk and names it from the game data.
        assert.equal(world.getBiomeName(bot), 'plains');
    } },
    { name: 'placeBlock: put a block where it is told', async run() {
        await give('cobblestone', 4);
        const ok = await withinTime(skills.placeBlock(bot, 'cobblestone', at(2, 0, -2).x, at(2, 0, -2).y, at(2, 0, -2).z), 30000, 'placeBlock');
        assert.ok(ok, said());
        assert.equal(blockName(2, 0, -2), 'cobblestone', said());
    } },
    { name: 'placeBlock: a thin layer of snow is no block in the way; a block of snow is', async run() {
        // Mindcraft's list of what may be built over names Java's thin layer "snow". On Bedrock that is
        // "snow_layer", and "snow" is the whole block Java calls "snow_block".
        await give('cobblestone', 4);
        await setblock(2, 0, -2, stage.block('snow', { layers: 1 }));
        await delay(400);
        assert.ok(await withinTime(skills.placeBlock(bot, 'cobblestone', at(2, 0, -2).x, at(2, 0, -2).y, at(2, 0, -2).z), 30000, 'placeBlock'), said());
        assert.equal(blockName(2, 0, -2), 'cobblestone', said());
        assert.doesNotMatch(bot.output, /in the way/, `the layer was taken for a block: ${said()}`);
        bot.output = '';
        await give('iron_shovel', 1); // a block of snow is only broken with a shovel in hand
        await setblock(2, 0, -2, SNOW_BLOCK);
        await delay(400);
        assert.ok(await withinTime(skills.placeBlock(bot, 'cobblestone', at(2, 0, -2).x, at(2, 0, -2).y, at(2, 0, -2).z), 30000, 'placeBlock'), said());
        assert.equal(blockName(2, 0, -2), 'cobblestone', said());
        assert.ok(bot.output.includes(`${SNOW_BLOCK} in the way`), `the snow block was built over: ${said()}`);
    } },
    { name: 'placeBlock turned: a block comes out the way it was asked for, by the way it is placed', async run() {
        // A block of every kind turned_blocks.js has a rule for. `off` is the neighbor put there to build off, besides
        // the ground, or to stand on: on Bedrock a barrel faces up only when placed from higher up. What the server made
        // of each is what counts.
        const edition = editionOf(bot.registry);
        const [S, N, E, W, UP] = [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0]];
        const round = ['north', 'south', 'east', 'west'];
        const cases = [
            ...round.map(facing => ['oak_stairs', { facing, half: 'bottom' }]),
            ['oak_stairs', { facing: 'north', half: 'top' }, E], ['oak_stairs', { facing: 'west', half: 'top' }, N],
            ['oak_slab', { type: 'top' }, S], ['oak_slab', { type: 'bottom' }],
            ['oak_trapdoor', { facing: 'north', half: 'top' }, S], ['oak_trapdoor', { facing: 'east', half: 'bottom' }],
            ...round.map(facing => ['oak_door', { facing }]), ...round.map(facing => ['red_bed', { facing }]),
            ...round.map(facing => ['oak_fence_gate', { facing }]), ...round.map(facing => ['chest', { facing }]),
            ['campfire', { facing: 'east' }], ['furnace', { facing: 'west' }], ['loom', { facing: 'north' }], ['stonecutter', { facing: 'east' }],
            ['lectern', { facing: 'south' }], ['carved_pumpkin', { facing: 'east' }], ['white_glazed_terracotta', { facing: 'north' }], ['repeater', { facing: 'south' }],
            ['comparator', { facing: 'west' }],
            ['barrel', { facing: 'up' }, N], ['barrel', { facing: 'north' }], ['dispenser', { facing: 'east' }], ['piston', { facing: 'up' }, N], ['piston', { facing: 'south' }],
            ['observer', { facing: 'west' }],
            ['oak_log', { axis: 'x' }, E], ['oak_log', { axis: 'z' }, N], ['oak_log', { axis: 'y' }], ['hay_block', { axis: 'x' }, W], ['iron_chain', { axis: 'y' }, UP],
            ['ladder', { facing: 'north' }, S], ['ladder', { facing: 'east' }, W],
            ['end_rod', { facing: 'up' }], ['end_rod', { facing: 'south' }, N], ['hopper', { facing: 'down' }], ['hopper', { facing: 'east' }, E],
        ];
        const wrong = [];
        for (const [name, wanted, off] of cases) {
            const { item } = blockToPlace(bot.registry, name); // the console knows only the game's own names
            await cmd(`fill ${xyz(at(-1, 0, -5))} ${xyz(at(5, 3, 1))} air`);
            await cmd(`clear ${NAME}`);
            await stage.clearEntities();
            if (off) await setblock(2 + off[0], off[1], -2 + off[2], 'cobblestone');
            await put(bot, 0, 0, 0);
            const spot = at(2, 0, -2), what = `${name} ${JSON.stringify(wanted)}`;
            bot.output = '';
            let ok = false;
            try {
                await give(item, 1);
                ok = await withinTime(skills.placeBlock(bot, name, spot.x, spot.y, spot.z, 'bottom', false, wanted), 30000, 'placeBlock');
            } catch (error) { bot.output += ` ${error.message}`; }
            bot.interrupt_code = false;
            const placed = bot.blockAt(spot), states = edition.builderProps(placed);
            if (!ok || Object.entries(wanted).some(([key, value]) => String(states[key]) !== value))
                wrong.push(`${what}: ${placed.name} ${JSON.stringify(states)}, asked from ${bot.entity.position.minus(at(0, 0, 0)).toString()}; ${said()}`);
        }
        assert.deepEqual(wrong, []);
    } },
    // Mindcraft-CE's !fillBlocks: block by block from what the bot holds, or with cheat mode on, one /fill.
    { name: 'fillBlocks: a box filled by hand, from what the bot holds', async run() {
        await give('cobblestone', 8);
        const [a, b] = [at(2, 0, -1), at(3, 0, 0)];
        const ok = await withinTime(skills.fillBlocks(bot, 'cobblestone', a.x, a.y, a.z, b.x, b.y + 1, b.z), 90000, 'fillBlocks');
        assert.ok(ok, said());
        for (const [dx, dy, dz] of [[2, 0, -1], [3, 0, -1], [2, 0, 0], [3, 0, 0], [2, 1, -1], [3, 1, -1], [2, 1, 0], [3, 1, 0]])
            assert.equal(blockName(dx, dy, dz), 'cobblestone', `${dx},${dy},${dz}: ${said()}`);
        assert.equal(count('cobblestone'), 0, 'every block came from the bot\'s own');
    } },
    { name: 'fillBlocks turned: a row of top slabs and a lying log, by hand', async run() {
        const edition = editionOf(bot.registry);
        for (const [name, states, off] of [['oak_slab', { type: 'top' }, 5], ['oak_log', { axis: 'x' }, 5]]) {
            await cmd(`fill ${xyz(at(1, 0, -4))} ${xyz(at(6, 2, 0))} air`);
            await setblock(off, 0, -2, 'cobblestone');
            await give(name, 3);
            const [a, b] = [at(2, 0, -2), at(4, 0, -2)], [[key, value]] = Object.entries(states);
            assert.ok(await withinTime(skills.fillBlocks(bot, `${name}[${key}=${value}]`, a.x, a.y, a.z, b.x, b.y, b.z), 90000, 'fillBlocks'), `${bot.output} The block to build off is ${blockName(off, 0, -2)}.`);
            for (const dx of [2, 3, 4]) {
                const placed = bot.blockAt(at(dx, 0, -2));
                assert.equal(placed.name, name, said());
                assert.equal(String(edition.builderProps(placed)[key]), value, `${dx}: ${said()}`);
            }
        }
    } },
    { name: 'fillBlocks: with cheat mode on, one /fill from the console, nothing held', async run() {
        const modes = bot.modes;
        bot.modes = { ...modes, isOn: name => name === 'cheat' };
        await cmd(`op ${NAME}`);
        try {
            const [a, b] = [at(2, 0, -1), at(4, 2, 1)];
            const ok = await withinTime(skills.fillBlocks(bot, 'cobblestone', a.x, a.y, a.z, b.x, b.y, b.z), 30000, 'fillBlocks');
            assert.ok(ok, said());
            assert.match(bot.output, /Filled \(/, said());
            // The server's word on the command can come before the blocks do.
            for (const [dx, dy, dz] of [[2, 0, -1], [4, 2, 1], [3, 1, 0]]) await waitFor(() => blockName(dx, dy, dz) === 'cobblestone', 5000, () => `${dx},${dy},${dz} is ${blockName(dx, dy, dz)}: ${said()}`);
        } finally {
            bot.modes = modes;
            await cmd(`deop ${NAME}`);
        }
    } },
    { name: 'breakBlockAt: break the block at a spot', async run() {
        await setblock(2, 0, -2, 'cobblestone'); await give('iron_pickaxe', 1);
        const ok = await withinTime(skills.breakBlockAt(bot, at(2, 0, -2).x, at(2, 0, -2).y, at(2, 0, -2).z), 30000, 'breakBlockAt');
        assert.ok(ok, said());
        assert.equal(blockName(2, 0, -2), 'air', said());
    } },
    { name: 'equip: hold a tool', async run() {
        await give('iron_pickaxe', 1); await give('cobblestone', 1);
        const ok = await withinTime(skills.equip(bot, 'iron_pickaxe'), 15000, 'equip');
        assert.ok(ok, said());
        assert.equal(bot.heldItem?.name, 'iron_pickaxe', said());
    } },
    { name: 'equip: put on armor', async run() {
        await give('iron_helmet', 1);
        const ok = await withinTime(skills.equip(bot, 'iron_helmet'), 15000, 'equip');
        assert.ok(ok, said());
        await delay(500);
        const head = bot.inventory.slots[bot.getEquipmentDestSlot('head')];
        assert.equal(head?.name, 'iron_helmet', `the bot wears ${head?.name} on its head; ${said()}`);
    } },
    { name: 'armor the bot picks up goes on by itself', async run() {
        await give('iron_helmet', 1);
        await delay(1000);
        const worn = () => bot.inventory.slots[bot.getEquipmentDestSlot('head')]?.name ?? null;
        assert.ok(await withinTime(skills.discard(bot, 'iron_helmet'), 30000, 'discard'), said());
        assert.equal(worn(), null, 'thrown away');
        await delay(2500); // the game keeps what was just thrown from being picked up
        const lies = Object.values(bot.entities).find(entity => droppedName(entity) === 'iron_helmet')?.position;
        // None lies there when it fell at the bot's feet: the bot has it again already.
        if (lies) await withinTime(skills.goToPosition(bot, lies.x, lies.y, lies.z, 0), 30000, 'goToPosition');
        await waitFor(() => worn() === 'iron_helmet', 8000, () => `the bot wears ${worn()}, and holds ${count('iron_helmet')} helmets; ${said()}`);
    } },
    { name: 'putInChest, viewChest, takeFromChest', async run() {
        await setblock(3, 0, -2, 'chest'); await give('cobblestone', 8);
        assert.ok(await withinTime(skills.putInChest(bot, 'cobblestone', 5), 30000, 'putInChest'), said());
        await delay(500);
        assert.equal(count('cobblestone'), 3, `the bot holds ${count('cobblestone')} after putting 5 of 8 in; ${said()}`);
        bot.output = '';
        assert.ok(await withinTime(skills.viewChest(bot), 30000, 'viewChest'), said());
        assert.match(bot.output, /5 cobblestone/, 'the chest was read');
        assert.ok(await withinTime(skills.takeFromChest(bot, 'cobblestone', 2), 30000, 'takeFromChest'), said());
        await delay(500);
        assert.equal(count('cobblestone'), 5, `the bot holds ${count('cobblestone')} after taking 2 back; ${said()}`);
    } },
    { name: 'putInChest, takeFromChest: three stacks at once', async run() {
        await setblock(3, 0, -2, 'chest');
        await give('cobblestone', 192);
        assert.ok(await withinTime(skills.putInChest(bot, 'cobblestone'), 30000, 'putInChest'), said());
        await delay(700);
        assert.deepEqual([count('cobblestone'), await inChest(3, 0, -2, 'cobblestone')], [0, 192], said());
        assert.ok(await withinTime(skills.takeFromChest(bot, 'cobblestone', 150), 30000, 'takeFromChest'), said());
        await delay(700);
        assert.deepEqual([count('cobblestone'), await inChest(3, 0, -2, 'cobblestone')], [150, 42], said());
    } },
    { name: 'putInChest: a chest that fills up takes what fits, and the rest is told', async run() {
        await setblock(3, 0, -2, 'chest');
        const spot = at(3, 0, -2);
        for (let slot = 0; slot < 26; slot++) await stage.putInSlot(spot.x, spot.y, spot.z, slot, 'dirt', 64);
        await stage.putInSlot(spot.x, spot.y, spot.z, 26, 'cobblestone', 20);
        await give('cobblestone', 100);
        assert.ok(await withinTime(skills.putInChest(bot, 'cobblestone', 100), 30000, 'putInChest'), said());
        assert.match(bot.output, /Put 44 of 100 cobblestone in the chest: it is full now\. You still have 56\./);
        await delay(700);
        assert.deepEqual([count('cobblestone'), await inChest(3, 0, -2, 'cobblestone')], [56, 64], said());
        assert.equal(await withinTime(skills.putInChest(bot, 'cobblestone', 10), 30000, 'putInChest'), false, 'nothing more goes in');
        assert.match(bot.output, /Could not put any cobblestone in the chest: it is full\./);
    } },
    { name: 'takeFromChest: a full bag takes what its stack has room for', async run() {
        await setblock(3, 0, -2, 'chest');
        const spot = at(3, 0, -2);
        for (const slot of [0, 1]) await stage.putInSlot(spot.x, spot.y, spot.z, slot, 'cobblestone', 64);
        await give('dirt', 35 * 64); await give('cobblestone', 50);
        assert.ok(await withinTime(skills.takeFromChest(bot, 'cobblestone'), 30000, 'takeFromChest'), said());
        assert.match(bot.output, /Took 14 of 128 cobblestone from the chest: your inventory is full now\. 114 are left in it\./);
        await delay(700);
        assert.deepEqual([count('cobblestone'), await inChest(3, 0, -2, 'cobblestone')], [64, 114], said());
    } },
    { name: 'putInChest: a chest out of reach stays shut, and the result says so', async run() {
        // On a pillar the bot can neither climb nor dig.
        await cmd(`fill ${xyz(at(5, 0, 5))} ${xyz(at(5, 11, 5))} bedrock`);
        await setblock(5, 12, 5, 'chest'); await give('iron_ingot', 2);
        await waitFor(() => blockName(5, 12, 5) === 'chest', 5000, () => 'no chest there');
        assert.equal(await withinTime(skills.putInChest(bot, 'iron_ingot'), 120000, 'putInChest'), false, said());
        assert.match(bot.output, /Could not get to the chest at \(5, -?\d+, 5\)\./);
        assert.equal(count('iron_ingot'), 2, said());
    } },
    { name: 'tool care: plain stone is dug with the stone pickaxe, and the iron one keeps for gold', async run() {
        const { installToolCare } = await import('../../src/agent/toolcare/install.js');
        const { usesLeft } = await import('../../src/agent/toolcare/choose.js');
        // On this bot for the rest of the scenes, none of which asks for the fastest tool.
        installToolCare({ name: NAME, bot }, { config: { tool_care: true } });
        await give('iron_pickaxe'); await give('stone_pickaxe');
        const left = name => usesLeft(bot.inventory.items().find(item => item.name === name));
        const whole = { iron: left('iron_pickaxe'), stone: left('stone_pickaxe') };
        const dig = async block => {
            await setblock(2, 0, 0, block);
            await waitFor(() => blockName(2, 0, 0) === block, 5000, () => `no ${block} there`);
            const { x, y, z } = at(2, 0, 0);
            assert.ok(await withinTime(skills.breakBlockAt(bot, x, y, z), 20000, 'breakBlockAt'), said());
            await delay(700);
        };
        await dig('stone');
        assert.deepEqual([left('iron_pickaxe'), left('stone_pickaxe')], [whole.iron, whole.stone - 1], 'after stone');
        await dig('gold_ore');
        assert.deepEqual([left('iron_pickaxe'), left('stone_pickaxe')], [whole.iron - 1, whole.stone - 1], 'after gold ore');
    } },
    { name: 'discard: throw items away', async run() {
        await give('cobblestone', 3);
        const ok = await withinTime(skills.discard(bot, 'cobblestone', 3), 30000, 'discard');
        assert.ok(ok, said());
        assert.equal(count('cobblestone'), 0, said());
    } },
    { name: 'discard: what was thrown away stays there when the bot picks up what else lies about', async run() {
        await give('cobblestone', 3);
        assert.ok(await withinTime(skills.discard(bot, 'cobblestone', 3), 30000, 'discard'), said());
        await delay(1500);
        // On the bot's other side, so that it doesn't walk over what it threw.
        const thrown = Object.values(bot.entities).find(entity => droppedName(entity) === 'cobblestone').position.minus(at(0, 0, 0));
        const other = [thrown.x > 0.5 ? -4 : 4, thrown.z > 0.5 ? -4 : 4];
        await setblock(other[0], 0, other[1], 'oak_planks');
        await cmd(`setblock ${xyz(at(other[0], 0, other[1]))} air destroy`);
        await waitFor(() => nearest('item') && Object.values(bot.entities).some(entity => droppedName(entity) === 'oak_planks'), 5000, () => 'no planks dropped');
        await delay(2500); // what it threw can be picked up by then
        const before = count('cobblestone'), lies = Object.values(bot.entities).filter(entity => entity.name === 'item').map(entity => `${droppedName(entity)} at ${entity.position.minus(bot.entity.position).toString()}`).join('; ');
        await withinTime(skills.pickupNearbyItems(bot), 40000, 'pickupNearbyItems');
        assert.equal(count('oak_planks'), 1, said());
        assert.equal(count('cobblestone'), 0, `it took back what it threw away (${before} of it before; around it lay ${lies}): ${said()}`);
        assert.ok(Object.values(bot.entities).some(entity => droppedName(entity) === 'cobblestone'), 'no cobblestone lies on the ground');
    } },
    { name: 'pickupNearbyItems: what dropped straight into the bag a moment before counts as picked up', async run() {
        // A drop flies a little way off in a direction of its own: one that comes to lie out of reach is taken away.
        for (let tries = 0; tries < 8 && !count('oak_planks'); tries++) {
            await stage.clearEntities();
            await setblock(1, 0, 0, 'oak_planks');
            await cmd(`setblock ${xyz(at(1, 0, 0))} air destroy`);
            await waitFor(() => count('oak_planks') === 1, 2500).catch(() => {});
        }
        assert.equal(count('oak_planks'), 1, 'the planks at its feet never came into the bag');
        bot.output = '';
        assert.ok(await withinTime(skills.pickupNearbyItems(bot), 20000, 'pickupNearbyItems'), said());
        assert.match(bot.output, /[Pp]icked up 1/, said());
    } },
    { name: 'discard: throw away the helmet the bot wears', async run() {
        await give('iron_helmet', 1); await give('cobblestone', 2);
        assert.ok(await withinTime(skills.equip(bot, 'iron_helmet'), 15000, 'equip'), said());
        await delay(500);
        const worn = () => bot.inventory.slots[bot.getEquipmentDestSlot('head')]?.name;
        assert.equal(worn(), 'iron_helmet', `the bot wears ${worn()}; ${said()}`);
        const ok = await withinTime(skills.discard(bot, 'iron_helmet'), 30000, 'discard');
        assert.ok(ok, said());
        await delay(500);
        assert.equal(worn(), undefined, `the bot still wears ${worn()}; ${said()}`);
        assert.deepEqual([count('iron_helmet'), count('cobblestone')], [0, 2], said());
        // Thrown away, and seen lying there: it is not only gone from the bot's own books.
        assert.ok(Object.values(bot.entities).some(entity => droppedName(entity) === 'iron_helmet'), 'no helmet lies on the ground');
    } },
    { name: 'escapeSpawnWater: a bot that joins under water comes up', async run() {
        const { escapeSpawnWater, isUnderwaterSpawn } = await import('../../src/utils/spawn_safety.js');
        await cmd(`fill ${xyz(at(-2, -1, -2))} ${xyz(at(2, 5, 2))} stone`);
        await cmd(`fill ${xyz(at(-1, 0, -1))} ${xyz(at(1, 4, 1))} water`);
        await cmd(`fill ${xyz(at(-1, 5, -1))} ${xyz(at(1, 5, 1))} air`);
        await put(bot, 0, 0, 0);
        assert.equal(isUnderwaterSpawn(bot), true, 'the bot starts under water');
        const { recovered } = await withinTime(escapeSpawnWater(bot), 12000, 'escapeSpawnWater');
        assert.equal(recovered, true);
        assert.ok(bot.entity.position.y > at(0, 3, 0).y, `the bot is at y ${bot.entity.position.y.toFixed(1)}, the water's top at ${at(0, 5, 0).y}`);
    } },
    { name: 'consume: eat', async run() {
        await give('golden_apple', 1); // the one food that can be eaten on a full stomach
        const ok = await withinTime(skills.consume(bot, 'golden_apple'), 20000, 'consume');
        assert.ok(ok, said());
        await delay(800);
        assert.equal(count('golden_apple'), 0, said());
    } },
    { name: 'consume: what is refused before it is tried, and what a meal gave', async run() {
        const eat = name => withinTime(skills.consume(bot, name), 20000, `consume ${name}`);
        await give('egg', 1); await give('beef', 2);
        assert.equal(await eat('egg'), false, said());
        assert.match(bot.output, /egg can't be eaten/);
        assert.equal(await eat('beef'), false, said());
        assert.match(bot.output, /You are full/);
        assert.deepEqual([count('egg'), count('beef')], [1, 2], 'nothing was used');
        await cmd('difficulty normal'); // hunger only falls outside peaceful, and comes back by itself in it
        try {
            await stage.giveEffect(NAME, 'hunger', 30, 255);
            await waitFor(() => bot.food <= 15, 40000, () => `the bot is at ${bot.food} of 20 hunger`);
            await stage.clearEffects(NAME);
            await delay(1500);
            assert.equal(await eat('beef'), true, said());
            assert.match(bot.output, /Consumed beef\. Your hunger is at \d+ of 20, up from \d+\. Cooked it gives 8, raw 3\./);
            // The server tells of the hunger first, and of the bag a moment later.
            await waitFor(() => count('beef') === 1, 3000, () => `${count('beef')} beef left; ${said()}`);
        } finally {
            await stage.clearEffects(NAME);
            await cmd('difficulty peaceful');
            await delay(1000);
        }
    } },
    { name: 'consume: what a full bot can have all the same', async run() {
        // The game lets a full player have all of these, and on Java mineflayer refuses all but the milk. Chorus fruit takes
        // who eats it somewhere else, so it is last.
        const had = [], refused = [];
        for (const name of ['milk_bucket', 'honey_bottle', 'suspicious_stew', 'ominous_bottle', 'chorus_fruit']) {
            await give(name, 1);
            assert.equal(bot.food, 20);
            bot.output = '';
            const ok = await withinTime(skills.consume(bot, name), 20000, `consume ${name}`);
            await delay(800);
            assert.equal(count(name), ok ? 0 : 1, `${name}: ${ok} ${said()}`);
            if (!ok) assert.match(bot.output, new RegExp(`You are full: .* so you can't have ${name} now`));
            (ok ? had : refused).push(name);
        }
        assert.deepEqual(refused, stage.edition === 'java' ? ['honey_bottle', 'suspicious_stew', 'ominous_bottle', 'chorus_fruit'] : []);
        return { had, refused };
    } },
    { name: 'consume: a bucket with a fish in it is no food, and a hungry bot leaves it alone too', async run() {
        await give('salmon_bucket', 1);
        assert.equal(await withinTime(skills.consume(bot, 'salmon_bucket'), 20000, 'consume'), false, said());
        assert.match(bot.output, /salmon_bucket can't be eaten/);
        bot.autoEat.setOpts({ minHunger: 14, bannedFood: NO_FOOD });
        bot.autoEat.enableAuto();
        await cmd('difficulty normal');
        try {
            await stage.giveEffect(NAME, 'hunger', 30, 255);
            await waitFor(() => bot.food <= 10, 40000, () => `the bot is at ${bot.food} of 20 hunger`);
            await stage.clearEffects(NAME);
            await bot.lookAt(at(1, 0, 1), true); // at the ground, where a bucket that is used is emptied
            await delay(4000);
            assert.equal(count('salmon_bucket'), 1, 'it has its fish');
            assert.ok(!nearest('salmon'), 'and no fish lies about');
        } finally {
            bot.autoEat.disableAuto();
            await stage.clearEffects(NAME);
            await cmd('difficulty peaceful');
            await delay(1000);
        }
    } },
    { name: 'attackNearest: kill an animal', async run() {
        await give('iron_sword', 1);
        await cmd(`summon pig ${xyz(at(4, 0, 3))}`);
        const pigs = () => Object.values(bot.entities).filter(entity => entity.name === 'pig');
        await waitFor(() => pigs().length === 1, 5000, () => `the bot sees ${pigs().length} pigs`);
        const ok = await withinTime(skills.attackNearest(bot, 'pig', true), 60000, 'attackNearest');
        assert.ok(ok, said());
        await waitFor(() => pigs().length === 0, 5000, () => `the pig is still there; ${said()}`);
    } },
    { name: 'goToPosition and goToNearestBlock', async run() {
        await setblock(6, 0, 5, 'chest');
        assert.ok(await withinTime(skills.goToPosition(bot, at(-5, 0, -5).x, at(-5, 0, -5).y, at(-5, 0, -5).z, 1), 40000, 'goToPosition'), said());
        assert.ok(bot.entity.position.distanceTo(at(-5, 0, -5)) < 2.5, `ended ${bot.entity.position.distanceTo(at(-5, 0, -5)).toFixed(1)} blocks away`);
        assert.ok(await withinTime(skills.goToNearestBlock(bot, 'chest', 2), 40000, 'goToNearestBlock'), said());
        assert.ok(bot.entity.position.distanceTo(at(6, 0, 5)) < 3.5, `ended ${bot.entity.position.distanceTo(at(6, 0, 5)).toFixed(1)} blocks from the chest`);
    } },
    { name: 'goToBed: sleep in a bed at night', async run() {
        await stage.bed(3, G, 3);
        await cmd('time set night');
        await delay(1500);
        let slept = false;
        const watch = setInterval(() => { slept = slept || Boolean(bot.isSleeping); }, 100);
        try {
            // The skill returns once the bot is awake again. With everyone in bed a server brings the morning on
            // after a few seconds; it is brought on from here too, in case this one doesn't.
            const sleeping = skills.goToBed(bot);
            await withinTime(Promise.race([sleeping, waitFor(() => slept, 15000).catch(() => {})]), 20000, 'goToBed');
            assert.ok(slept, `the bot never lay down; ${said()}`);
            await delay(1000);
            await cmd('time set noon');
            assert.ok(await withinTime(sleeping, 15000, 'waking up'), said());
            assert.equal(bot.isSleeping, false, 'the bot is up again');
        } finally {
            clearInterval(watch);
        }
    } },
    { name: 'useDoor: walk through a door', async run() {
        await doorInWall();
        const ok = await withinTime(skills.useDoor(bot, at(3, 0, 0)), 30000, 'useDoor');
        assert.ok(ok, said());
        // The skill opens the door and walks forward for a fixed 0.6 s, so where it ends depends on where
        // it started from. In the doorway or beyond means the door opened and the bot went in.
        assert.ok(bot.entity.position.x > at(3, 0, 0).x + 0.2, `the bot is at x ${bot.entity.position.x.toFixed(1)}, still in front of the door at x ${at(3, 0, 0).x}`);
    } },
    { name: 'useDoor: find a door by itself, and pass one already open', async run() {
        await doorInWall();
        await bot.activateBlock(bot.blockAt(at(3, 0, 0)));
        await waitFor(() => isOpen(bot.blockAt(at(3, 0, 0))), 3000, () => 'the door did not open for the scene');
        // No position: the skill looks for the nearest door by name. It mustn't shut this one first.
        const ok = await withinTime(skills.useDoor(bot), 30000, 'useDoor');
        assert.ok(ok, said());
        assert.ok(bot.entity.position.x > at(3, 0, 0).x + 0.2, `the bot is at x ${bot.entity.position.x.toFixed(1)}, still in front of the door at x ${at(3, 0, 0).x}`);
    } },
    { name: 'digDown: dig straight down', async run() {
        await give('iron_shovel', 1);
        const before = bot.entity.position.y;
        const ok = await withinTime(skills.digDown(bot, 2), 40000, 'digDown');
        assert.ok(ok, said());
        await delay(800);
        assert.ok(before - bot.entity.position.y >= 1.5, `went down ${(before - bot.entity.position.y).toFixed(1)} blocks; ${said()}`);
    } },
    { name: 'digDown after a walk: the bot goes down the hole it digs', async run() {
        // digDown digs the column under the bot's feet. A bot standing off the middle of its block stands
        // partly on the next one, and doesn't drop into the hole. On Java the pathfinder puts the bot in the
        // middle of its block when it stops; on Bedrock it can't (the server refuses that shift), and the bot
        // steps to the middle before it digs.
        await give('iron_shovel', 1);
        const offsets = [];
        for (const [dx, dz] of [[4, 3], [-3, 4], [3, -4]]) {
            const there = at(dx, 0, dz);
            assert.ok(await withinTime(skills.goToPosition(bot, there.x, there.y, there.z, 0), 30000, 'goToPosition'), said());
            await delay(600);
            const p = bot.entity.position;
            offsets.push(Math.max(Math.abs(p.x - Math.floor(p.x) - 0.5), Math.abs(p.z - Math.floor(p.z) - 0.5)));
            const before = p.y;
            const ok = await withinTime(skills.digDown(bot, 2), 40000, 'digDown');
            assert.ok(ok, said());
            await delay(800);
            assert.ok(before - bot.entity.position.y >= 1.5,
                `went down ${(before - bot.entity.position.y).toFixed(1)} blocks, standing ${offsets.at(-1).toFixed(2)} off the middle; ${said()}`);
            await reset();
            await give('iron_shovel', 1);
        }
        return { offMiddle: offsets.map(o => Number(o.toFixed(2))) };
    } },
    { name: 'wait and stay: stand still', async run() {
        const before = bot.entity.position.clone();
        assert.ok(await withinTime(skills.wait(bot, 300), 5000, 'wait'), said());
        assert.ok(await withinTime(skills.stay(bot, 1), 5000, 'stay'), said());
        assert.ok(bot.entity.position.distanceTo(before) < 0.5, 'the bot moved');
    } },
    { name: 'moveAway: walk off', async run() {
        const before = bot.entity.position.clone();
        assert.ok(await withinTime(skills.moveAway(bot, 6), 30000, 'moveAway'), said());
        const went = bot.entity.position.distanceTo(before);
        assert.ok(went >= 5, `went ${went.toFixed(1)} blocks; ${said()}`);
    } },
    { name: 'activateNearestBlock: open a gate', async run() {
        await setblock(3, 0, 1, 'birch_fence_gate');
        await waitFor(() => blockName(3, 0, 1) === 'birch_fence_gate', 3000, () => `the gate is ${blockName(3, 0, 1)}`);
        const before = bot.blockAt(at(3, 0, 1));
        assert.equal(isOpen(before), false, 'the gate starts shut');
        assert.ok(await withinTime(skills.activateNearestBlock(bot, 'birch_fence_gate'), 20000, 'activateNearestBlock'), said());
        await waitFor(() => isOpen(bot.blockAt(at(3, 0, 1))), 3000, () => `the gate is as it was; ${said()}`);
    } },
    { name: 'goToNearestEntity: walk up to an animal', async run() {
        await cmd(`summon cow ${xyz(at(6, 0, 5))}`);
        await waitFor(() => nearest('cow'), 5000, () => 'the bot sees no cow');
        assert.ok(await withinTime(skills.goToNearestEntity(bot, 'cow', 2), 40000, 'goToNearestEntity'), said());
        const apart = nearest('cow')?.position.distanceTo(bot.entity.position);
        assert.ok(apart < 5, `ended ${apart?.toFixed(1)} blocks from the cow; ${said()}`);
    } },
    { name: 'useToolOn: shear a sheep', async run() {
        await give('shears', 1);
        await stage.summonGrown('sheep', ...at(4, 0, 3).toArray()); // a lamb can't be sheared
        await waitFor(() => nearest('sheep'), 5000, () => 'the bot sees no sheep');
        const color = woolOf(bot, nearest('sheep'));
        assert.ok(await withinTime(skills.useToolOn(bot, 'shears', 'sheep'), 40000, 'useToolOn'), said());
        // The wool is carried or lying about: the bot often picks it up at once.
        const lying = () => Object.values(bot.entities).filter(entity => entity.name === 'item').map(droppedName);
        const wool = () => [...lying(), ...bot.inventory.items().map(item => item.name)].filter(name => /wool/.test(name));
        await waitFor(() => wool().length, 4000, () => `no wool came off the sheep (lying about: ${lying().join(', ') || 'nothing'}); ${said()}`);
        assert.deepEqual([...new Set(wool())], [`${color}_wool`], 'the color it was seen to have');
        assert.equal(woolOf(bot, nearest('sheep')), 'shorn');
    } },
    { name: 'attackNearest: a sheep of one color, among others', async run() {
        for (const x of [3, -3]) await stage.summonGrown('sheep', ...at(x, 0, 3).toArray());
        const flock = () => world.getNearbyEntities(bot, 16).filter(entity => entity.name === 'sheep');
        await waitFor(() => flock().length === 2, 5000, () => 'the bot doesn\'t see two sheep');
        // One is dyed, by hand: the server tells of its new color.
        const [dyed, other] = flock();
        await give('red_dye', 1);
        await bot.equip(bot.inventory.items().find(item => item.name === 'red_dye'), 'hand');
        await skills.goToPosition(bot, dyed.position.x, dyed.position.y, dyed.position.z, 2);
        await bot.activateEntity(bot.entities[dyed.id]);
        await waitFor(() => woolOf(bot, bot.entities[dyed.id]) === 'red', 5000, () => `it is ${woolOf(bot, bot.entities[dyed.id])} after the dye`);
        assert.equal(await skills.attackNearest(bot, 'blue sheep'), false);
        assert.match(said(), /Could not find any blue sheep to attack\. Other sheep in view: [^.]*red/);
        assert.ok(await withinTime(skills.attackNearest(bot, 'red sheep'), 60000, 'attackNearest'), said());
        assert.ok(!bot.entities[dyed.id] || bot.entities[dyed.id].isValid === false, 'the red one is dead');
        assert.ok(bot.entities[other.id], 'and the other is not');
    } },
    { name: 'useToolOn: fill a bucket with water', async run() {
        await give('bucket', 1);
        await setblock(3, -1, 2, 'water');
        await delay(500);
        assert.ok(await withinTime(skills.useToolOn(bot, 'bucket', 'water'), 40000, 'useToolOn'), said());
        await waitFor(() => count('water_bucket') === 1, 3000, () => `the bot holds ${JSON.stringify(bot.inventory.items().map(item => item.name))}; ${said()}`);
    } },
    { name: 'goToSurface: out from under what is overhead, to open sky', async run() {
        // One block over the bot's head, and open sky all round it. Mindcraft-CE's goToSurface goes to the nearest
        // open ground under the sky: here the ground beside, at the level around, not the top of the block.
        await setblock(0, 2, 0, 'cobblestone');
        await delay(500);
        assert.ok(await withinTime(skills.goToSurface(bot), 40000, 'goToSurface'), said());
        const feet = bot.entity.position.floored();
        const over = [1, 2, 3, 4, 5].map(up => bot.blockAt(feet.offset(0, up, 0))?.name);
        assert.ok(over.every(name => name === 'air'), `over the bot's head: ${over}; ${said()}`);
        assert.ok(Math.abs(bot.entity.position.y - G) < 0.5, `the bot is ${(bot.entity.position.y - G).toFixed(1)} blocks up, on the ground; ${said()}`);
    } },
    { name: 'defendSelf: fight off a zombie', async run() {
        // The test world is peaceful, so monsters are let in for this scene only. Going back to peaceful
        // also takes away any that came by themselves in the meantime.
        await give('iron_sword', 1);
        await cmd('time set midnight');
        await cmd('difficulty normal');
        try {
            await stage.summonGrown('zombie', ...at(4, 0, 3).toArray());
            await waitFor(() => nearest('zombie'), 5000, () => 'the bot sees no zombie');
            assert.ok(await withinTime(skills.defendSelf(bot, 12), 60000, 'defendSelf'), said());
            await delay(800);
            assert.ok(!nearest('zombie') || nearest('zombie').position.distanceTo(bot.entity.position) > 12, 'the zombie is still there');
        } finally {
            await cmd('difficulty peaceful');
            await delay(1000);
        }
    } },
    { name: 'eating by itself: a hungry bot eats what it holds', async run() {
        // Not a skill: the agent switches this on when it starts, and from then on nobody calls it. Hunger
        // only falls outside peaceful, and falls fast under the hunger effect.
        await give('bread', 1);
        bot.autoEat.setOpts({ minHunger: 14 });
        bot.autoEat.enableAuto();
        await cmd('difficulty normal');
        try {
            await stage.giveEffect(NAME, 'hunger', 30, 255);
            await waitFor(() => count('bread') === 0, 40000, () => `the bot is at ${bot.food} of 20 hunger and still holds its bread`);
            await delay(500);
            // Told to eat it now, it says that it has.
            bot.output = '';
            assert.ok(await withinTime(skills.consume(bot, 'bread'), 15000, 'consume'), said());
            assert.match(bot.output, /ate bread by yourself a moment ago/);
        } finally {
            bot.autoEat.disableAuto();
            await stage.clearEffects(NAME);
            await cmd('difficulty peaceful');
            await delay(1000);
        }
    } },

    // The scenes with a second player come last. Joining makes the second bot the one the game data is read
    // from (there is one bot to a process when the agent runs), which is harmless for these scenes.
    { name: 'goToPlayer: walk up to another player', async run() {
        const player = await friendAt(6, 0, -6);
        await withinTime(skills.goToPlayer(bot, FRIEND, 3), 40000, 'goToPlayer');
        const apart = player.position.distanceTo(bot.entity.position);
        assert.ok(apart < 4.5, `ended ${apart.toFixed(1)} blocks from the player; ${said()}`);
    } },
    { name: 'giveToPlayer: hand items to another player', async run() {
        // The player stands still, so the stack has to land within its reach: once off to one side of the
        // bot's way to it, once straight ahead, and once at the far corner of its block, where a walk counted in
        // whole blocks ends too far off.
        const got = () => friend.inventory.items().filter(item => item.name === 'cobblestone').reduce((sum, item) => sum + item.count, 0);
        const flat = (a, b) => Number(Math.hypot(a.x - b.x, a.z - b.z).toFixed(2));
        const stood = [];
        for (const [dx, dz] of [[5, 4], [6, 0], [6.45, 1.45]]) {
            await put(bot, 0, 0, 0);
            await friendAt(dx, 0, dz);
            await cmd(`clear ${FRIEND}`);
            await waitFor(() => got() === 0, 3000, () => 'the other player\'s inventory was not emptied');
            await give('cobblestone', 2);
            const given = await withinTime(skills.giveToPlayer(bot, 'cobblestone', FRIEND, 2), 60000, 'giveToPlayer');
            stood.push(flat(bot.entity.position, friend.entity.position));
            const lying = Object.values(bot.entities).filter(entity => entity.name === 'item').map(entity => flat(entity.position, friend.entity.position));
            assert.ok(given, `${said()}; the bot stood ${stood.at(-1)} blocks from the player, and what it threw lies ${lying.join(', ') || 'nowhere'} blocks from them`);
            await waitFor(() => got() === 2, 3000, () => `the other player holds ${got()} of the 2; ${said()}`);
            assert.equal(count('cobblestone'), 0, said());
        }
        return { stood };
    } },
    { name: 'giveToPlayer: hand items to another player down in a hole', async run() {
        // Thrown from as far off as on level ground, some throws come down short of the hole and stay out there. Two blocks
        // off and looking up, the bot throws from where it stands, and its head has a long way to go down first.
        const got = () => friend.inventory.items().filter(item => item.name === 'cobblestone').reduce((sum, item) => sum + item.count, 0);
        for (const [deep, dx, dz] of [[2, 0, -7], [2, 4, -5], [2, 5, -3], [2, 6, -1], [3, 4, 1], [3, 5, 3], [3, 6, 5], [3, 0, 7]]) {
            await put(bot, -2, 0, dz);
            await cmd(`fill ${xyz(at(dx, -deep, dz))} ${xyz(at(dx, -1, dz))} air`);
            await friendAt(dx, -deep, dz);
            await cmd(`clear ${FRIEND}`);
            await waitFor(() => got() === 0, 3000, () => 'the other player\'s inventory was not emptied');
            await give('cobblestone', 2);
            await bot.look(-Math.PI / 2, 1.4, true);
            const given = await withinTime(skills.giveToPlayer(bot, 'cobblestone', FRIEND, 2), 60000, 'giveToPlayer');
            const stood = Math.hypot(bot.entity.position.x - friend.entity.position.x, bot.entity.position.z - friend.entity.position.z).toFixed(2);
            assert.ok(given, `${deep} deep, ${dx + 2} blocks off: ${said()}; the bot stood ${stood} blocks from them`);
            await waitFor(() => got() === 2, 3000, () => `the other player holds ${got()} of the 2; ${said()}`);
        }
    } },
    { name: 'followPlayer: keep up with another player', async run() {
        const player = await friendAt(4, 0, 0);
        const following = skills.followPlayer(bot, FRIEND, 3);
        try {
            await delay(1500);
            await put(friend, -7, 0, 6);
            const deadline = Date.now() + 15000;
            while (Date.now() < deadline && player.position.distanceTo(bot.entity.position) > 5) await delay(300);
            const apart = player.position.distanceTo(bot.entity.position);
            assert.ok(apart <= 5, `the player went 12 blocks off and the bot is still ${apart.toFixed(1)} blocks behind; ${said()}`);
        } finally {
            // The skill follows until it is told to stop, as the agent would tell it.
            bot.interrupt_code = true;
            await withinTime(following, 5000, 'stopping followPlayer').catch(() => {});
            bot.pathfinder.stop();
        }
    } },
];

// A cobblestone wall across the bot's way east, with a wooden door in it.
async function doorInWall() {
    await cmd(`fill ${xyz(at(3, 0, -3))} ${xyz(at(3, 1, 3))} cobblestone`);
    await cmd(`fill ${xyz(at(3, 0, 0))} ${xyz(at(3, 1, 0))} air`);
    await stage.door(3, G, 0);
    await delay(500);
}

try {
    setSettings({ ...rootSettings, ...stage.settings, fair_play: 'off', world_memory: false, chest_sorting: false });
    ({ initBot, blockToPlace } = await import('../../src/utils/mcdata.js'));
    skills = await import('../../src/agent/library/skills.js');
    world = await import('../../src/agent/library/world.js');
    ({ woolOf } = await import('../../src/agent/library/sheep.js'));

    await report.step('the bot joins and spawns', async () => {
        bot = initBot(NAME);
        bot.on('error', error => console.error('Bot error:', error.message));
        await stage.join(bot);
        // What the agent gives a bot before any skill runs.
        bot.modes = { pause() {}, unpause() {}, isOn: () => false };
        bot.output = '';
        return { version: bot.version };
    });
    // Animals and monsters that turn up by themselves would walk into the scenes. The ones a scene needs
    // are summoned.
    await stage.noSpawning();

    const scenes = walk.filter(({ name }) => !only || only.some(start => start.test(name)));
    assert.ok(scenes.length, `no scene is named ${arg('only')}`);
    for (const scene of scenes) {
        await reset();
        if (GAPS[stage.edition].some(start => scene.name.startsWith(start))) await report.knownGap(scene.name, scene.run);
        else await report.attempt(scene.name, scene.run);
    }
    console.log(JSON.stringify(report.summary()));
    if (report.failed()) process.exitCode = 1;
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: report.passed() }));
    process.exitCode = 1;
} finally {
    try { bot?.quit?.(); } catch { /* the connection may be gone already */ }
    try { friend?.quit?.(); } catch { /* the connection may be gone already */ }
    await stage.stop();
    // A Bedrock client keeps timers alive after it closes; nothing here is left to wait for.
    process.exit(process.exitCode ?? 0);
}
