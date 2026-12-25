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
//   9. What the model reads of a craft: under its words, what it changed in the bag, and that nothing changed when
//      it could not be made.
//  10. What the model is told of an item: what it is good for, by the recipes of the server in play, and a plan
//      that says what to smelt.
import assert from 'node:assert/strict';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, EDITION } from './stage.js';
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
    /** What is left in the bot's own crafting grid and on its cursor, on Java (Bedrock keeps no grid of its own). */
    const leftInGrid = () => EDITION === 'java'
        ? [1, 2, 3, 4].map(slot => bot.inventory.slots[slot]?.name).filter(Boolean).concat(bot.inventory.selectedItem ? ['cursor:' + bot.inventory.selectedItem.name] : [])
        : [];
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
    const roundsOf = async fn => {
        const times = [];
        for (let round = 1; round <= ROUNDS; round++) {
            const started = Date.now();
            try { await fn(round); } catch (error) {
                const p = bot.entity.position;
                throw new Error(`round ${round} of ${ROUNDS}: ${error.message} (the bot at ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}, holding ${JSON.stringify(bag())}; it said: ${said()})`, { cause: error });
            }
            times.push(Date.now() - started);
        }
        return { rounds: ROUNDS, slowestMs: Math.max(...times) };
    };

    await cmd(`tp ${NAME} 0.5 -60 0.5 -90 0`);
    await delay(2500);

    await step('1: sixteen planks from four logs, in the bot\'s own grid', () => roundsOf(async () => {
        await startWith({ oak_log: 4 });
        const ok = await craft('oak_planks', 4);
        assert.ok(ok, said());
        assert.equal(count('oak_planks'), 16, `planks made; the bag holds ${JSON.stringify(bag())}. The bot said: ${said()}`);
        assert.equal(count('oak_log'), 0, `logs used; the bag holds ${JSON.stringify(bag())}`);
        assert.deepEqual(leftInGrid(), [], 'nothing left in the grid or on the cursor');
    }));

    await step('2: sticks straight after planks, each a craft of its own', () => roundsOf(async () => {
        await startWith({ oak_log: 1 });
        assert.ok(await craft('oak_planks', 1), said());
        const started = Date.now();
        assert.ok(await craft('stick', 1, 20000), said());
        assert.ok(Date.now() - started < 10000, `the sticks took ${Date.now() - started} ms`);
        assert.equal(count('stick'), 4, `sticks made; the bag holds ${JSON.stringify(bag())}. The bot said: ${said()}`);
        assert.equal(count('oak_planks'), 2, `planks left; the bag holds ${JSON.stringify(bag())}`);
        assert.deepEqual(leftInGrid(), [], 'nothing left in the grid or on the cursor');
    }));

    await step('3: sixteen sticks from eight planks, in the bot\'s own grid', () => roundsOf(async () => {
        await startWith({ oak_planks: 8 });
        assert.ok(await craft('stick', 4), said());
        assert.equal(count('stick'), 16, `sticks made; the bag holds ${JSON.stringify(bag())}. The bot said: ${said()}`);
        assert.equal(count('oak_planks'), 0, `planks used; the bag holds ${JSON.stringify(bag())}`);
        assert.deepEqual(leftInGrid(), [], 'nothing left in the grid or on the cursor');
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

    await step('9: the model reads what a craft changed in the bag', () => roundsOf(async () => {
        const { perform } = getCommand('!craftRecipe', agent);
        await startWith({ oak_planks: 2 });
        const made = readByModel(agent, await perform.structured(agent, 'stick', 1));
        assert.equal(made.text.split('\n').at(-1), '[Bag: +4 stick, -2 oak_planks]', `the craft as the model reads it: ${made.text}`);
        await delay(1500);
        const not = readByModel(agent, await perform.structured(agent, 'iron_pickaxe', 1));
        assert.match(not.text, /\n\[Bag: no change\]/, `the failed craft as the model reads it: ${not.text}`);
    }));

    await step('10: what an item is good for, and a plan that goes on through a furnace', () => roundsOf(async () => {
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
