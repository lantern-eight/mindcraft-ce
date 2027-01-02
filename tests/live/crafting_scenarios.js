// SPDX-License-Identifier: CC0-1.0
// Live checks of crafting against a real server (no model calls, free to run).
//   node tests/live/crafting_scenarios.js [--edition=java|bedrock] [--port=55962] [--only=<part of a scene's name>] [--rounds=4]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// The unit tests craft against a stand-in for mineflayer. These craft through `craftRecipe`, as the model asks
// for it, on a real server, where every click of a craft is answered by the server and a click the client got
// wrong is corrected after the next one has begun. Each scene runs several rounds, since what goes wrong there
// goes wrong now and then, not every time:
//
//   1. Planks from four logs, four crafts in a row in the bot's own grid: sixteen planks, nothing left in the grid.
//   2. Sticks straight after planks, each a craft of its own in the bot's own grid.
//   3. Sixteen sticks from eight planks, four crafts in a row in the bot's own grid.
//   4. Sticks asked for twice over with bamboo and planks both in the bag: the planks' recipe, which can be made
//      that many times, not the bamboo's, which can be made once.
//   5. Three pickaxes in a row at a crafting table the bot puts down.
//   6. A stone pickaxe from cobblestone and a furnace from cobbled deepslate: recipes that take any stone of a
//      kind, which a Bedrock server writes as a tag and not as the stones.
//   7. A mushroom stew from one mushroom of each color: its recipe asks for two of a tag.
//   8. A cake, with leather leggings in the bag: three buckets of milk that don't stack, which come back empty, and
//      an egg, which a Bedrock server writes as a tag whose word is in "leggings" too.
//   9. Planks with a full bag, in the bot's own grid: with a log to spare there is no room for them, which the bot
//      says, and nothing is used, thrown away or left in the grid. With one log its slot is the room.
//  10. The same with a chest at a crafting table.
//  11. A craft at a table, and one in the bot's own grid, stopped partway as the agent stops an action: every
//      ingredient is back in the bag, and the next craft goes through.
//  12. A death partway through a craft at a table, and in the bot's own grid: the crafts after it go through.
//  13. What the model reads of a craft: under its words, what it changed in the bag, and that nothing changed when
//      it could not be made.
//  14. What the model is told of an item: what it is good for, by the recipes of the server in play, and a plan
//      that says what to smelt.
//  15. A chest with birch in the bag, planks too few and then logs: what is missing is birch, and the plan uses it.
//  16. A bed asked for by Java's name, in a native tool call and in a typed command: Bedrock has one bed for every color.
//  17. The first block placed after a death, out of the slot that was in hand before it, is the one asked for.
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, EDITION } from './stage.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { tempDir } from '../helpers/temp_dir.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const port = Number(arg('port') || 55962);
const only = arg('only');
const ROUNDS = Number(arg('rounds') || 4);
const NAME = 'Joiner';
const results = [];
let failed = false;
const step = async (name, fn) => {
    if (only && !name.includes(only)) return;
    const started = Date.now();
    try {
        const details = await fn();
        const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
        results.push(result);
        console.log(JSON.stringify(result));
    } catch (error) {
        failed = true;
        const result = { name, status: 'failed', durationMs: Date.now() - started, error: error.message, stack: error.cause?.stack?.split('\n').slice(0, 12).join(' | ') };
        results.push(result);
        console.log(JSON.stringify(result));
    }
};

const stage = await openStage({ port });
let bot;
try {
    setSettings({ ...rootSettings, ...stage.settings, ...fairPlaySettings() });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { MemoryBank } = await import('../../src/agent/memory_bank.js');
    const skills = await import('../../src/agent/library/skills.js');
    const { getCommand } = await import('../../src/agent/commands/index.js');
    const { installBagChanges } = await import('../../src/agent/bag_changes/index.js');
    const { readByModel } = await import('../../src/agent/turn/result.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    const cmd = stage.cmd;

    // The parts of a CE agent that skills and fair play use, without a model behind them.
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [], memory_bank: new MemoryBank(),
        prompter: { profile: {}, getInitModes: () => ({}) },
        openChat: () => {}, handleMessage: () => {},
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    fairPlayAsAtStart(agent, { memoryDir: tempDir('crafting-live-') });
    installBagChanges(agent);

    const count = name => bot.inventory.items().filter(item => item.name === name).reduce((sum, item) => sum + item.count, 0);
    const bag = () => Object.fromEntries(bot.inventory.items().map(item => [item.name, count(item.name)]));
    const said = () => (bot.output ?? '').trim().split('\n').slice(-6).join(' | ');
    // What a Bedrock server says is in the crafting grids, the bot's own and the table's: they are slots 28 to 40 of
    // its `ui` container, sent along with the bag whenever the console changes what is in the bag.
    let uiSlots = [];
    if (EDITION === 'bedrock') bot._client.on('inventory_content', packet => { if (packet.window_id === 'ui') uiSlots = packet.input; });
    /** What is left in a crafting grid, and on Java on the cursor. A table's grid is only kept on Bedrock. */
    const leftInGrid = async () => {
        if (EDITION === 'java') return [1, 2, 3, 4].map(slot => bot.inventory.slots[slot]?.name).filter(Boolean).concat(bot.inventory.selectedItem ? ['cursor:' + bot.inventory.selectedItem.name] : []);
        uiSlots = null;
        await cmd(`give ${NAME} wooden_hoe 1`);
        await cmd(`clear ${NAME} wooden_hoe`);
        await cmd('kill @e[type=item]'); // the hoe, when the bag had no room for it
        await waitFor(() => uiSlots, 5000);
        return uiSlots.slice(28, 41).filter(item => item?.network_id).map(item => `${bot._bedrockItemFromNotch(item).name} x${item.count}`);
    };
    const withinTime = (promise, ms, what) => Promise.race([promise,
        delay(ms).then(() => { throw new Error(`${what} took more than ${ms / 1000} s. The bot said: ${said()}`); })]);
    /** Empties the bag, gives it what a round starts with, and waits for the server's slots to arrive. */
    const startWith = async items => {
        await cmd(`clear ${NAME}`);
        for (const [item, n] of Object.entries(items)) await cmd(`give ${NAME} ${item} ${n}`);
        await delay(1200);
        bot.output = '';
        bot.interrupt_code = false;
    };
    /** Crafts as the command does, then gives the server a moment to correct whatever the client had wrong. */
    const craft = async (item, num, ms = 30000) => {
        const ok = await withinTime(skills.craftRecipe(bot, item, num), ms, `craftRecipe ${item} ${num}`);
        await delay(1500);
        return ok;
    };
    const roundsOf = async (fn, rounds = ROUNDS) => {
        const times = [];
        for (let round = 1; round <= rounds; round++) {
            const started = Date.now();
            try { await fn(round); } catch (error) {
                const p = bot.entity.position;
                throw new Error(`round ${round} of ${rounds}: ${error.message} (the bot at ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}, holding ${JSON.stringify(bag())}; it said: ${said()})`, { cause: error });
            }
            times.push(Date.now() - started);
        }
        return { rounds, slowestMs: Math.max(...times) };
    };

    await cmd(`tp ${NAME} 0.5 -60 0.5 -90 0`);
    await delay(2500);

    await step('1: sixteen planks from four logs, in the bot\'s own grid', () => roundsOf(async () => {
        await startWith({ oak_log: 4 });
        const ok = await craft('oak_planks', 4);
        assert.ok(ok, said());
        assert.equal(count('oak_planks'), 16, `planks made; the bag holds ${JSON.stringify(bag())}. The bot said: ${said()}`);
        assert.equal(count('oak_log'), 0, `logs used; the bag holds ${JSON.stringify(bag())}`);
        assert.deepEqual(await leftInGrid(), [], 'nothing left in the grid or on the cursor');
    }));

    await step('2: sticks straight after planks, each a craft of its own', () => roundsOf(async () => {
        await startWith({ oak_log: 1 });
        assert.ok(await craft('oak_planks', 1), said());
        const started = Date.now();
        assert.ok(await craft('stick', 1, 20000), said());
        assert.ok(Date.now() - started < 10000, `the sticks took ${Date.now() - started} ms`);
        assert.equal(count('stick'), 4, `sticks made; the bag holds ${JSON.stringify(bag())}. The bot said: ${said()}`);
        assert.equal(count('oak_planks'), 2, `planks left; the bag holds ${JSON.stringify(bag())}`);
        assert.deepEqual(await leftInGrid(), [], 'nothing left in the grid or on the cursor');
    }));

    await step('3: sixteen sticks from eight planks, in the bot\'s own grid', () => roundsOf(async () => {
        await startWith({ oak_planks: 8 });
        assert.ok(await craft('stick', 4), said());
        assert.equal(count('stick'), 16, `sticks made; the bag holds ${JSON.stringify(bag())}. The bot said: ${said()}`);
        assert.equal(count('oak_planks'), 0, `planks used; the bag holds ${JSON.stringify(bag())}`);
        assert.deepEqual(await leftInGrid(), [], 'nothing left in the grid or on the cursor');
    }));

    await step('4: sticks twice over, from the planks rather than the bamboo', () => roundsOf(async () => {
        await startWith({ bamboo: 2, oak_planks: 4 });
        assert.ok(await craft('stick', 2), said());
        assert.equal(count('stick'), 8, `sticks made; the bag holds ${JSON.stringify(bag())}. The bot said: ${said()}`);
        assert.equal(count('bamboo'), 2, `bamboo kept; the bag holds ${JSON.stringify(bag())}`);
    }));

    await step('5: three pickaxes at a crafting table the bot puts down', () => roundsOf(async () => {
        await cmd(`fill -3 -60 -3 3 -57 3 air`);
        await startWith({ oak_planks: 9, stick: 6, crafting_table: 1 });
        assert.ok(await craft('wooden_pickaxe', 3, 60000), said());
        assert.equal(count('wooden_pickaxe'), 3, `pickaxes made; the bag holds ${JSON.stringify(bag())}. The bot said: ${said()}`);
        assert.equal(count('oak_planks'), 0, `planks used; the bag holds ${JSON.stringify(bag())}`);
        assert.equal(count('stick'), 0, `sticks used; the bag holds ${JSON.stringify(bag())}`);
        await cmd(`fill -3 -60 -3 3 -57 3 air`);
    }));

    await step('6: a stone pickaxe and a furnace, from two of the stones their recipes take', () => roundsOf(async () => {
        await cmd(`fill -3 -60 -3 3 -57 3 air`);
        await startWith({ cobblestone: 3, stick: 2, crafting_table: 1 });
        assert.ok(await craft('stone_pickaxe', 1, 60000), said());
        assert.equal(count('stone_pickaxe'), 1, `pickaxe made; the bag holds ${JSON.stringify(bag())}. The bot said: ${said()}`);
        assert.equal(count('cobblestone'), 0, `cobblestone used; the bag holds ${JSON.stringify(bag())}`);
        await cmd(`fill -3 -60 -3 3 -57 3 air`);
        await startWith({ cobbled_deepslate: 8, crafting_table: 1 });
        assert.ok(await craft('furnace', 1, 60000), said());
        assert.equal(count('furnace'), 1, `furnace made; the bag holds ${JSON.stringify(bag())}. The bot said: ${said()}`);
        assert.equal(count('cobbled_deepslate'), 0, `deepslate used; the bag holds ${JSON.stringify(bag())}`);
        await cmd(`fill -3 -60 -3 3 -57 3 air`);
    }));

    await step('7: a mushroom stew from a brown and a red mushroom', () => roundsOf(async () => {
        await startWith({ bowl: 1, brown_mushroom: 1, red_mushroom: 1 });
        assert.ok(await craft('mushroom_stew', 1), said());
        assert.deepEqual(bag(), { mushroom_stew: 1 }, `the bag after it. The bot said: ${said()}`);
    }));

    await step('8: a cake, with leather leggings in the bag', () => roundsOf(async () => {
        await cmd(`fill -3 -60 -3 3 -57 3 air`);
        await startWith({ leather_leggings: 1, milk_bucket: 3, sugar: 2, egg: 1, wheat: 3, crafting_table: 1 });
        assert.ok(await craft('cake', 1, 60000), said());
        assert.equal(count('cake'), 1, `cake made; the bag holds ${JSON.stringify(bag())}. The bot said: ${said()}`);
        assert.equal(count('bucket'), 3, `the buckets come back; the bag holds ${JSON.stringify(bag())}. The bot said: ${said()}`);
        for (const used of ['milk_bucket', 'sugar', 'egg', 'wheat']) assert.equal(count(used), 0, `${used} used; the bag holds ${JSON.stringify(bag())}`);
        await cmd(`fill -3 -60 -3 3 -57 3 air`);
    }));

    const FEWER = Math.ceil(ROUNDS / 2); // each round of these is several crafts
    // Wooden swords fill a slot each. The first thing given is in the first slot, and the swords take the rest.
    const clearSwords = n => cmd(EDITION === 'java' ? `clear ${NAME} wooden_sword ${n}` : `clear ${NAME} wooden_sword 0 ${n}`);
    const noRoomThenRoom = async ({ material, spare, needs, product, makes }) => {
        await startWith({ [material]: spare, wooden_sword: 35 });
        const full = bag();
        assert.equal(bot.inventory.items().length, 36, `a full bag to begin with: ${JSON.stringify(full)}`);
        for (let i = 0; i < 2; i++) {
            assert.equal(await craft(product, 1, 60000), false, `no room for it, and yet: ${said()}`);
            assert.match(said(), /no (free inventory slot|room)/, 'the bot says why');
            assert.deepEqual(bag(), full, `nothing used and nothing thrown away. The bot said: ${said()}`);
        }
        assert.deepEqual(await leftInGrid(), [], 'nothing left in a grid or on the cursor');
        await clearSwords(3);
        await delay(800);
        bot.output = '';
        assert.ok(await craft(product, 1, 60000), said());
        assert.equal(count(product), makes, `made once there is room; the bag holds ${JSON.stringify(bag())}`);
        assert.equal(count(material), spare - needs, `used for it; the bag holds ${JSON.stringify(bag())}`);
        // With just what the craft takes, the slot it leaves empty is the room.
        await startWith({ [material]: needs, wooden_sword: 35 });
        assert.ok(await craft(product, 1, 60000), said());
        assert.equal(count(product), makes, `made in the slot its ingredients left; the bag holds ${JSON.stringify(bag())}`);
        assert.deepEqual(await leftInGrid(), [], 'nothing left in a grid or on the cursor');
    };
    const freshTable = async () => {
        await cmd(`fill -3 -60 -3 3 -57 3 air`);
        await cmd('setblock 2 -60 0 crafting_table');
        await cmd(`tp ${NAME} 0.5 -60 0.5 -90 0`);
        await delay(1500);
    };

    await step('9: planks with a full bag, in the bot\'s own grid', () => roundsOf(() =>
        noRoomThenRoom({ material: 'oak_log', spare: 2, needs: 1, product: 'oak_planks', makes: 4 }), FEWER));

    await step('10: a chest with a full bag, at a crafting table', () => roundsOf(async () => {
        await freshTable();
        await noRoomThenRoom({ material: 'oak_planks', spare: 10, needs: 8, product: 'chest', makes: 1 });
        await cmd(`fill -3 -60 -3 3 -57 3 air`);
    }, FEWER));

    /** Starts a craft and calls `partway` once it has taken something out of the bag. Resolves when the craft has ended, with how long that took. */
    const cutShort = async (item, material, partway) => {
        const held = count(material);
        const done = skills.craftRecipe(bot, item, 1).catch(error => error);
        await waitFor(() => count(material) < held - 1 || bot.currentWindow?.selectedItem || bot.inventory.selectedItem, 15000);
        await partway();
        const cut = Date.now();
        await withinTime(done, 30000, `craftRecipe ${item}, cut short`);
        const ms = Date.now() - cut;
        await delay(1500);
        return ms;
    };
    // As the agent stops an action: the word to stop, and the window that is open closed.
    const stop = () => {
        bot.interrupt_code = true;
        if (bot.currentWindow) Promise.resolve(bot.closeWindow(bot.currentWindow)).catch(error => console.warn('Closing the window:', error.message));
    };

    await step('11: a craft stopped partway', () => roundsOf(async () => {
        await freshTable();
        for (const [product, material] of [['chest', 'oak_planks'], ['crafting_table', 'oak_planks']]) {
            await startWith({ [material]: 16 });
            const ms = await cutShort(product, material, stop);
            assert.ok(ms < 5000, `the craft ended ${ms} ms after it was stopped. The bot said: ${said()}`);
            const made = count(product);
            assert.equal(count(material), 16 - made * (product === 'chest' ? 8 : 4), `the ingredients are back in the bag: ${JSON.stringify(bag())}. The bot said: ${said()}`);
            assert.deepEqual(await leftInGrid(), [], 'nothing left in a grid or on the cursor');
            bot.output = '';
            bot.interrupt_code = false;
            assert.ok(await craft(product, 1, 60000), said());
            assert.equal(count(product), made + 1, `the next craft goes through; the bag holds ${JSON.stringify(bag())}`);
        }
        await cmd(`fill -3 -60 -3 3 -57 3 air`);
    }, FEWER));

    await step('12: a death partway through a craft', () => roundsOf(async () => {
        await freshTable();
        for (const product of ['chest', 'crafting_table']) {
            await startWith({ oak_planks: 16 });
            const back = new Promise(resolve => { bot.once('death', () => bot.once('spawn', resolve)); });
            await cutShort(product, 'oak_planks', () => cmd(`kill ${NAME}`, 0));
            await withinTime(back, 20000, 'coming back to life');
            await delay(1500);
            await cmd('kill @e[type=item]');
            await cmd(`tp ${NAME} 0.5 -60 0.5 -90 0`);
            await delay(1500);
            for (let i = 0; i < 2; i++) {
                await startWith({ oak_planks: 8 });
                assert.ok(await craft(product, 1, 60000), said());
                assert.equal(count(product), 1, `made after coming back; the bag holds ${JSON.stringify(bag())}`);
            }
            assert.deepEqual(await leftInGrid(), [], 'nothing left in a grid or on the cursor');
        }
        await cmd(`fill -3 -60 -3 3 -57 3 air`);
    }, FEWER));

    await step('13: the model reads what a craft changed in the bag', () => roundsOf(async () => {
        const { perform } = getCommand('!craftRecipe', agent);
        await startWith({ oak_planks: 2 });
        const made = readByModel(agent, await perform.structured(agent, 'stick', 1));
        // World memory may have something to tell under it, such as a table seen in a scene before.
        assert.ok(made.text.split('\n').includes('[Bag: +4 stick, -2 oak_planks]'), `the craft as the model reads it: ${made.text}`);
        await delay(1500);
        const not = readByModel(agent, await perform.structured(agent, 'iron_pickaxe', 1));
        assert.match(not.text, /\n\[Bag: no change\]/, `the failed craft as the model reads it: ${not.text}`);
    }));

    await step('14: what an item is good for, and a plan that goes on through a furnace', () => roundsOf(async () => {
        const answer = (name, ...args) => getCommand(name, agent).perform(agent, ...args);
        const coal = answer('!getItemUses', 'coal'), planks = answer('!getItemUses', 'birch_planks'), iron = answer('!getItemUses', 'raw_iron');
        assert.match(coal, /4 torch from 1 coal \+ 1 stick/, coal);
        assert.match(coal, /As fuel: one smelts 8 items/, coal);
        assert.match(planks, /crafting_table/, planks);
        assert.match(iron, /Smelted into: iron_ingot, one for each, in a blast furnace or a furnace/, iron);
        for (const text of [coal, planks, iron]) assert.ok(text.length < 1500, `${text.length} characters: ${text}`);
        await startWith({ stick: 2, raw_iron: 2 });
        const plan = answer('!getCraftingPlan', 'iron_pickaxe', 1);
        assert.match(plan, /- 3 iron_ingot: smelt raw_iron, iron_ore or deepslate_iron_ore, one for each \(you have 2 raw_iron\)/, plan);
    }));

    await step('15: what is missing, and the plan, go by the wood in the bag', () => roundsOf(async () => {
        await startWith({ birch_planks: 6 });
        assert.equal(await craft('chest', 1), false);
        assert.match(bot.output, /It requires: birch_planks: 8\. You are missing: 2 birch_planks\./, said());
        await startWith({ birch_log: 2 });
        const plan = await getCommand('!getCraftingPlan', agent).perform(agent, 'chest', 1);
        assert.match(plan, /You have all items required/, plan);
        assert.match(plan, /Craft 2 birch_log -> 8 birch_planks\nCraft 8 birch_planks -> 1 chest/, plan);
    }));

    await step('16: a white bed, by the name Java has for it', () => roundsOf(async () => {
        const { executeTool } = await import('../../src/agent/commands/tool_registry.js');
        const { executeCommand } = await import('../../src/agent/commands/index.js');
        const bed = EDITION === 'bedrock' ? 'bed' : 'white_bed';
        for (const order of [() => executeTool(agent, 'craftRecipe', { recipe_name: 'white_bed', num: 1 }), () => executeCommand(agent, '!craftRecipe("white_bed", 1)')]) {
            await startWith({ white_wool: 3, oak_planks: 3, crafting_table: 1 });
            const answer = await withinTime(order(), 30000, 'crafting a bed');
            assert.equal(count(bed), 1, `a bed made: ${typeof answer === 'string' ? answer : JSON.stringify(answer)}`);
        }
    }, 1));

    await step('17: the first block placed after a death is the one asked for', () => roundsOf(async () => {
        const IN_HAND = 1;
        bot.setQuickBarSlot(IN_HAND);
        await delay(500);
        const back = new Promise(resolve => { bot.once('death', () => bot.once('spawn', resolve)); });
        await cmd(`kill ${NAME}`, 0);
        await withinTime(back, 20000, 'coming back to life');
        await delay(1500);
        await cmd(`tp ${NAME} 0.5 -60 0.5 -90 0`);
        await cmd('setblock 2 -60 0 air');
        await startWith({ white_wool: 2, crafting_table: 1 });
        assert.equal(bot.inventory.slots[bot.inventory.hotbarStart + IN_HAND]?.name, 'crafting_table');
        await skills.placeBlock(bot, 'crafting_table', 2, -60, 0);
        await delay(1000);
        const stands = bot.blockAt(new Vec3(2, -60, 0))?.name;
        await cmd('setblock 2 -60 0 air');
        assert.equal(stands, 'crafting_table');
    }, 1));

    stage.sentNoCommand(bot);
} catch (error) {
    failed = true;
    console.log(JSON.stringify({ name: 'setup', status: 'failed', error: error.stack ?? error.message }));
} finally {
    console.log(JSON.stringify({ summary: true, status: failed ? 'failed' : 'passed', passed: results.filter(r => r.status === 'passed').length, failed: results.filter(r => r.status === 'failed').length }));
    try { bot?.quit(); } catch {}
    await stage.stop?.();
    process.exit(failed ? 1 : 0);
}
