// SPDX-License-Identifier: CC0-1.0
// Live smoke test against a real server, on either edition (no model calls, free to run).
//   node tests/live/smoke_scenarios.js [--edition=java|bedrock] [--port=55963]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// The unit tests check that the bot is started the right way. This checks what only a server can: that the
// bot gets in at all, and that the first things any skill leans on work there. It goes through the repo's
// own start-up (initBot), not a bare mineflayer bot, so the edition setting and its hooks are part of what
// is tested. Fair play is not involved: this is the layer under it.
//
// It is the first script of each suite and takes about half a minute. Each step leans on the ones before it,
// so the first that fails ends the run, and its line says what is broken:
//   joining; game data; seeing blocks; chat out and back; walking ten blocks; digging by hand; picking up;
//   placing; a block put back where one was dug; a chest, and one that can't open; crafting, and crafting with what was
//   crafted; a shield put in the off-hand and taken out again; standing on scaffolding.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import pathfinderPlugin from 'mineflayer-pathfinder';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, GROUND_Y } from './stage.js';
import { createReport } from './bedrock_fixture.js';

const { Movements, goals } = pathfinderPlugin;
const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const port = Number(arg('port') || 55963);
const NAME = 'Smoke';

// What the bot's game data calls its edition: Java's is the PC game.
const DATA_KIND = { java: 'pc', bedrock: 'bedrock' };

// Each step is printed as a line of JSON; one that fails is recorded and then ends the run.
const { step, summary, passed } = createReport();

const stage = await openStage({ port });
const cmd = stage.cmd;
let bot;
// The scene is a strip of the flat world running east from where the bot is put.
const at = (dx, dy, dz) => new Vec3(dx, GROUND_Y + dy, dz);
const xyz = position => `${position.x} ${position.y} ${position.z}`;
const names = () => bot.inventory.items().map(item => `${item.name} x${item.count}`);
const count = name => bot.inventory.items().filter(item => item.name === name).reduce((sum, item) => sum + item.count, 0);

try {
    setSettings({ ...rootSettings, ...stage.settings });
    const mcdata = await import('../../src/utils/mcdata.js');

    await step('the bot joins and spawns', async () => {
        bot = mcdata.initBot(NAME);
        bot.on('error', error => console.error('Bot error:', error.message));
        await stage.join(bot);
        assert.equal(bot.registry.version.type, DATA_KIND[stage.edition]);
        assert.equal(bot.game.gameMode, 'survival', 'the test world should be in survival');
        return { version: bot.version, gameMode: bot.game.gameMode, dimension: bot.game.dimension };
    });

    // The strip: flat grass with air above it and dirt under it, so the hole the bot digs has a floor, and
    // nothing on it but the bot.
    await cmd(`tp ${NAME} 0.5 ${GROUND_Y} 0.5 -90 0`);
    await delay(2500); // the chunks round the bot arrive after the teleport
    await cmd(`fill ${xyz(at(-2, 0, -3))} ${xyz(at(14, 5, 3))} air`);
    await cmd(`fill ${xyz(at(-2, -1, -3))} ${xyz(at(14, -1, 3))} grass_block`);
    await cmd(`fill ${xyz(at(-2, -3, -3))} ${xyz(at(14, -2, 3))} dirt`);
    await stage.clearEntities();
    await cmd(`clear ${NAME}`);
    await delay(800);

    await step('game data is the bot\'s own: a name gives the number this server uses', () => {
        // The rest of the code looks names up through mcdata. That has to agree with the bot's own registry:
        // a Bedrock server hands out its numbers as the bot joins, and a copy of the game data loaded by
        // version name could number things differently.
        assert.equal(mcdata.getItemId('stone'), bot.registry.itemsByName.stone.id);
        assert.equal(mcdata.getBlockId('stone'), bot.registry.blocksByName.stone.id);
        assert.equal(mcdata.makeItem('stone', 1).name, 'stone');
    });

    await step('the bot sees the blocks around it', () => {
        const ground = bot.blockAt(at(0, -1, 0));
        const feet = bot.blockAt(at(0, 0, 0));
        assert.equal(ground?.name, 'grass_block', `stands on ${ground?.name}`);
        assert.equal(feet?.name, 'air');
        // Shapes are what walking and sight are computed from; a block with none would be walked into.
        assert.ok(ground.shapes.length > 0, 'the ground has a shape');
        return { ground: ground.name };
    });

    await step('chat goes out and comes back', async () => {
        const heard = new Promise(resolve => bot.on('chat', (username, message) => { if (message.includes('smoke check')) resolve(username); }));
        bot.chat('smoke check');
        const from = await Promise.race([heard, delay(5000).then(() => { throw new Error('The chat line did not come back'); })]);
        return { from };
    });

    await step('the bot walks ten blocks, at a speed the server accepts', async () => {
        bot.pathfinder.setMovements(new Movements(bot));
        const from = bot.entity.position.clone();
        const started = Date.now();
        await bot.pathfinder.goto(new goals.GoalNear(at(10, 0, 0).x, at(10, 0, 0).y, at(10, 0, 0).z, 0));
        const seconds = (Date.now() - started) / 1000;
        const speed = bot.entity.position.distanceTo(from) / seconds;
        // A server that thinks the bot moved too fast, or through something, pulls it back. Standing still
        // afterwards shows it: the position would jump. A jump of under half a block is something else and is
        // expected on Bedrock: when the pathfinder stops the bot it sets its speed to nothing at once, which a
        // Bedrock server doesn't do. The server lets the player slow down by its own reckoning, and up to a
        // second later says where it stopped, and the bot takes the server's word for it.
        const stopped = bot.entity.position.clone();
        await delay(1500);
        const pulledBack = bot.entity.position.distanceTo(stopped);
        const settled = bot.entity.position.distanceTo(from);
        assert.ok(settled > 9, `walked ${settled.toFixed(2)} blocks`);
        assert.ok(speed > 3 && speed < 7, `speed ${speed.toFixed(2)} blocks a second`);
        assert.ok(pulledBack < 0.6, `the server moved the bot ${pulledBack.toFixed(2)} blocks after it stopped`);
        return { blocks: Number(settled.toFixed(2)), blocksPerSecond: Number(speed.toFixed(2)), pulledBack: Number(pulledBack.toFixed(3)) };
    });

    const hole = at(12, -1, 0);
    await step('the bot digs a block by hand', async () => {
        const block = bot.blockAt(hole);
        assert.equal(block?.name, 'grass_block', `nothing to dig: ${block?.name}`);
        await bot.dig(block);
        await delay(800);
        assert.equal(bot.blockAt(hole)?.name, 'air');
        return { dug: block.name };
    });

    let carried;
    await step('the bot picks up what dropped', async () => {
        // The drop lands in the hole or beside it, and is picked up a moment after the bot touches it. So
        // the bot walks to wherever the drop is, as often as it takes, for a few seconds.
        const deadline = Date.now() + 10000;
        const lying = () => Object.values(bot.entities).find(entity => entity.name === 'item' && entity.position.distanceTo(hole) < 4);
        const where = position => (position ? `${position.x.toFixed(1)} ${position.y.toFixed(1)} ${position.z.toFixed(1)}` : 'nowhere to be seen');
        // A whole block, to place next.
        const block = () => bot.inventory.items().find(item => bot.registry.blocksByName[item.name]?.boundingBox === 'block');
        while (!block() && Date.now() < deadline) {
            const target = lying()?.position.floored() ?? hole;
            await bot.pathfinder.goto(new goals.GoalNear(target.x, target.y, target.z, 0)).catch(() => {});
            await delay(700);
        }
        assert.ok(block(), `no block was picked up (${names().join(', ') || 'nothing'}): the bot is at ${where(bot.entity.position)}, the drop is ${where(lying()?.position)}, and the bot takes the hole to hold ${bot.blockAt(hole)?.name}`);
        carried = block().name;
        return { inventory: names() };
    });

    await step('the bot places a block', async () => {
        await bot.pathfinder.goto(new goals.GoalNear(at(10, 0, 0).x, at(10, 0, 0).y, at(10, 0, 0).z, 0));
        await bot.equip(bot.inventory.items().find(item => item.name === carried), 'hand');
        await bot.placeBlock(bot.blockAt(at(11, -1, 1)), new Vec3(0, 1, 0));
        await delay(800);
        assert.equal(bot.blockAt(at(11, 0, 1))?.name, carried);
        return { placed: carried };
    });

    await step('a block put back where the bot dug stays there', async () => {
        // The server has to hear that the bot let go of the block it broke. One that still has the bot
        // down as breaking that spot breaks whatever turns up there next, and leaves its item lying in
        // the hole. The bot is still in reach of the hole here, which is when that happens.
        await cmd(`setblock ${xyz(hole)} grass_block`);
        await delay(1500);
        assert.equal(bot.blockAt(hole)?.name, 'grass_block');
    });

    await step('the bot puts items in a chest and takes some back', async () => {
        // Written the way the skills use a chest: the opened chest is an object with deposit, withdraw and
        // close on it. That is mineflayer's shape on Java; the Bedrock module gives the adapter's answer the
        // same one (src/agent/bedrock/java_shapes.js).
        await cmd(`setblock ${xyz(at(9, 0, 2))} chest`);
        await cmd(`give ${NAME} cobblestone 8`);
        await delay(900);
        const block = bot.blockAt(at(9, 0, 2));
        assert.equal(block?.name, 'chest');
        const cobblestone = bot.registry.itemsByName.cobblestone.id;
        const chest = await bot.openContainer(block);
        const inside = () => chest.containerItems().filter(item => item.name === 'cobblestone').reduce((sum, item) => sum + item.count, 0);
        await chest.deposit(cobblestone, null, 8);
        await delay(500);
        assert.equal(inside(), 8, 'all eight went in');
        await chest.withdraw(cobblestone, null, 3);
        await delay(500);
        assert.equal(inside(), 5, 'three came back out');
        // What came out has to be usable again. A Bedrock server knows every stack by a number it hands
        // out, and refuses to move one whose number the bot has lost.
        await chest.deposit(cobblestone, null, 1);
        await delay(500);
        assert.equal(inside(), 6, 'and one of those went back in');
        chest.close();
        await delay(500);
        assert.equal(bot.currentWindow, null);
        // What the bot carries is counted once the chest is shut: on Java mineflayer brings the bot's own
        // inventory up to date as a window closes.
        assert.equal(count('cobblestone'), 2, 'the other two are in the bag');
        return { inChest: 6, carried: 2 };
    });

    await step('the wait for a chest that can\'t open is called off at once', async () => {
        // A chest with a block on it opens for nobody, and the server says nothing of it. The agent calls the wait
        // off when it is told to stop.
        await cmd(`setblock ${xyz(at(9, 1, 2))} stone`);
        await delay(900);
        const started = Date.now();
        setTimeout(() => bot.cancelWindowOpen(), 1000);
        await assert.rejects(bot.openContainer(bot.blockAt(at(9, 0, 2))), /called off/);
        const tookMs = Date.now() - started;
        assert.ok(tookMs < 2000, `it took ${tookMs} ms`);
        await cmd(`setblock ${xyz(at(9, 1, 2))} air`);
        return { tookMs };
    });

    await step('the bot crafts in its own grid', async () => {
        await cmd(`give ${NAME} oak_log 2`);
        await delay(900);
        const recipes = bot.recipesFor(bot.registry.itemsByName.oak_planks.id, null, 1, null);
        assert.ok(recipes.length > 0, 'no recipe for oak planks');
        await bot.craft(recipes[0], 1, null);
        await delay(800);
        assert.equal(count('oak_planks'), 4);
        return { inventory: names() };
    });

    await step('the bot crafts with what it just crafted', async () => {
        // Planks from the last step into a crafting table. Like the chest, this needs the bot to know the
        // stack it made as the server knows it.
        const recipes = bot.recipesFor(bot.registry.itemsByName.crafting_table.id, null, 1, null);
        assert.ok(recipes.length > 0, 'no recipe for a crafting table');
        await bot.craft(recipes[0], 1, null);
        await delay(800);
        assert.equal(count('crafting_table'), 1);
        assert.equal(count('oak_planks'), 0);
        return { inventory: names() };
    });

    await step('the bot puts a shield in its off-hand and takes it out again', async () => {
        await cmd(`give ${NAME} shield 1`);
        await delay(900);
        const offHand = () => bot.inventory.slots[bot.getEquipmentDestSlot('off-hand')]?.name ?? null;
        const shield = () => bot.inventory.items().find(item => item.name === 'shield');
        await bot.equip(shield(), 'off-hand');
        await delay(500);
        assert.equal(offHand(), 'shield');
        await bot.unequip('off-hand');
        await delay(500);
        assert.equal(offHand(), null);
        // And it is the same shield to the server: it goes back in.
        await bot.equip(shield(), 'off-hand');
        await delay(500);
        assert.equal(offHand(), 'shield');
    });

    await step('the bot stands still on top of scaffolding', async () => {
        const top = at(12, 3, -2);
        for (let dy = 0; dy < 3; dy++) await cmd(`setblock ${xyz(at(12, dy, -2))} scaffolding`);
        await cmd(`tp ${NAME} ${top.x + 0.5} ${top.y} ${top.z + 0.5}`);
        await delay(2000);
        const heights = new Set();
        const watch = () => heights.add(bot.entity.position.y.toFixed(3));
        bot.on('physicsTick', watch);
        await delay(2000);
        bot.removeListener('physicsTick', watch);
        assert.deepEqual([...heights], [top.y.toFixed(3)], 'where its feet were, tick by tick');
    });

    console.log(JSON.stringify(summary()));
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: passed() }));
    process.exitCode = 1;
} finally {
    try { bot?.quit?.(); } catch { /* the connection may be gone already */ }
    await stage.stop();
    // A Bedrock client keeps timers alive after it closes; nothing here is left to wait for.
    process.exit(process.exitCode ?? 0);
}
