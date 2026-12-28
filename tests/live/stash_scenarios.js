// SPDX-License-Identifier: CC0-1.0
// Live scenarios for storing valuables (no model calls, free to run).
//   node tests/live/stash_scenarios.js [--edition=java|bedrock] [--port=55973] [--only=<regex>]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it needs
// Docker (stage.js).
//
// A home with a chest, and a tunnel in stone 160 blocks off. The scene hands the bot things and makes the calls a model
// would, through the same door (TOOL_CALL), with a job of its own or a player beside it. What is in a chest is read back
// from the server.
//   the mine: diamonds go into one camp chest, and a second find goes into the same one. On the way home it comes along.
//   near home: it walks back, empties the bag and returns. Before a trip it leaves behind what it need not carry.
//   5 iron or 6, and iron the job needs. With a player it asks and stays. With no home, no chest and three logs it makes
//     itself a home chest.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, GROUND_Y as G } from './stage.js';
import { createReport } from './bedrock_fixture.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { recorderOf } from '../../src/agent/memory/handle.js';
import { tempDir } from '../helpers/temp_dir.js';
import { turnOf } from '../helpers/turn.js';
import { Facts } from '../../src/utils/facts.js';

const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || 55973);
const NAME = 'Stasher';
const ONLY = process.argv.find(a => a.startsWith('--only='))?.split('=')[1];
const report = createReport();
const step = (name, fn) => (ONLY && !new RegExp(ONLY).test(name) ? null : report.attempt(name, fn));
const HOME = [0, G, 0], CHEST = [3, G, -2], MINE = 160;

const stage = await openStage({ port });
let bot, alice;
try {
    setSettings({ ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true, chest_sorting: true, store_and_fetch: true, stash_valuables: true });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { installStorage } = await import('../../src/agent/storage/install.js');
    const { installStash } = await import('../../src/agent/stash/install.js');
    const { getCommand } = await import('../../src/agent/commands/index.js');
    const { carryOut } = await import('../../src/agent/commands/tool_call.js');
    const { savedPlacesOf } = await import('../../src/agent/points.js');
    const { MemoryBank } = await import('../../src/agent/memory_bank.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    const cmd = stage.cmd, chat = [];
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [], memory_bank: new MemoryBank(),
        prompter: { use_brain: true, profile: {}, getInitModes: () => ({}) },
        agentSystem: { events: new Facts(), currentDirective: null, brain: { goals: { active: () => [] } } },
        openChat: text => { chat.push(text); }, handleMessage: turnOf((source, work) => Promise.resolve(work())),
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => { bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop(); },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    fairPlayAsAtStart(agent, { memoryDir: tempDir('stash-live-') });
    const storage = installStorage(agent, { bookDir: tempDir('stash-live-book-') });
    const stash = installStash(agent);

    // ---- The director's side ----
    const settled = async () => { await delay(600); await waitFor(() => !recorderOf(agent).busy, 20000, () => 'the look-around never finished'); };
    const carried = name => bot.inventory.items().filter(item => item.name === name).reduce((n, item) => n + item.count, 0);
    const give = async things => {
        for (const thing of things) await cmd(`give ${NAME} ${thing}`);
        const [name, n] = things.at(-1).split(' ');
        await waitFor(() => carried(name) >= Number(n), 10000, () => `the bot was not given ${n} ${name}`);
    };
    const held = async (chest, name) => (await stage.contents(bot, chest.x, chest.y, chest.z)).reduce((n, stack) => n + (stack?.name === name ? stack.count : 0), 0);
    const chests = () => storage.book().list();
    const spot = () => bot.entity.position.floored().toString();
    async function stand(x, y, z) {
        await cmd(`tp ${NAME} ${x + 0.5} ${y} ${z + 0.5} 90 10`);
        await waitFor(() => bot.entity.position.distanceTo(new Vec3(x + 0.5, y, z + 0.5)) < 1.5, 10000, () => `the bot is at ${spot()}`);
        await delay(1500);
        await settled();
    }
    let jobs = 0;
    const job = objective => { agent.agentSystem.currentDirective = { id: `job ${++jobs}`, objective, source: 'system' }; };
    /** A call of the model's. Only what comes before it is looked at, so carrying it out is left to `work`. */
    const calls = (name, args = {}, work = async () => {}) => carryOut(agent, { id: String(jobs), name, arguments: args }, {
        by: 'task', stopped: () => false, perform: async () => { await work(); return { status: 'ok', text: 'Done.' }; } });
    const far = ['goToXYZ', { x: MINE + 100, y: G, z: 0 }];
    const claim = ([x, y, z]) => agent.handleMessage('Alice', () => getCommand('!markChest', agent).perform(agent, x, y, z, NAME, 'same'));

    await cmd('time set 1000');
    await step('with no home and no chest but three logs, it makes one and that is home', async () => {
        await stand(-160, G, 0);
        await cmd(`clear ${NAME}`);
        job('Dig on');
        await give(['oak_log 3', 'diamond 1']);
        const result = await calls(...far);
        assert.match(result.text, /saved the spot as "home"\. You put 1 diamond away in your chest at home/, result.text);
        const [home] = chests();
        assert.equal(await held(home, 'diamond'), 1);
        assert.ok(savedPlacesOf(agent).recallPlace('home'));
        storage.book().dropCell(home.x, home.y, home.z);
        return { said: result.text };
    });

    await cmd(`tp ${NAME} ${MINE} ${G} 0`);
    await delay(3000);
    await cmd(`fill ${MINE - 12} ${G} -5 ${MINE + 20} ${G + 6} 5 stone`);
    await cmd(`fill ${MINE - 10} ${G} -1 ${MINE + 18} ${G + 2} 1 air`);
    await cmd(`tp ${NAME} ${HOME.join(' ')}`);
    await delay(3000);
    await cmd(`setblock ${CHEST.join(' ')} ${stage.block('chest', { facing: 'south' })}`);
    await stand(...HOME);
    await bot.lookAt(new Vec3(CHEST[0] + 0.5, CHEST[1] + 0.5, CHEST[2] + 0.5), true);
    await settled();
    assert.match(await claim(CHEST), /is now|was already/);
    savedPlacesOf(agent).rememberPlace('home', HOME[0] + 0.5, HOME[1], HOME[2] + 0.5);
    const homeChest = { x: CHEST[0], y: CHEST[1], z: CHEST[2] };
    const camps = () => chests().filter(chest => chest.x > MINE - 40);

    await step('diamonds deep in a mine go into one camp chest, and a second find into the same', async () => {
        await cmd(`clear ${NAME}`);
        await stand(MINE, G, 0);
        job('Mine the tunnel on');
        await give(['iron_pickaxe 1', 'cobblestone 40', 'chest 2', 'diamond 3']);
        const first = await calls(...far);
        assert.match(first.text, /as a camp\. You put 3 diamonds away in your camp chest/, first.text);
        assert.equal(camps().length, 1);
        assert.equal(await held(camps()[0], 'diamond'), 3, first.text);
        assert.equal(carried('cobblestone'), 40, 'only valuables go into a camp');
        await stand(MINE + 14, G, 0);
        await give(['diamond 2']);
        const second = await calls('collectBlocks', { type: 'stone', num: 1 });
        assert.equal(camps().length, 1, `one camp: ${second.text}`);
        assert.equal(await held(camps()[0], 'diamond'), 5, second.text);
        assert.equal(carried('chest'), 1);
        return { first: first.text, second: second.text, at: spot() };
    });
    await step('five iron stay in the bag, and a sixth sends them to the camp, once a new job begins', async () => {
        await stand(MINE + 4, G, 0);
        await give(['raw_iron 5']);
        job('Follow the cave');
        await calls(...far);
        assert.equal(carried('raw_iron'), 5);
        await give(['iron_ingot 1']);
        await calls(...far);
        assert.equal(carried('raw_iron'), 5, 'not in the middle of the job');
        job('Look for lava');
        const result = await calls(...far);
        assert.equal(carried('raw_iron') + carried('iron_ingot'), 0, result.text);
        assert.equal(await held(camps()[0], 'raw_iron'), 5, result.text);
        return { said: result.text };
    });
    await step('iron the job needs is not put away, nor what was just fetched', async () => {
        await stand(MINE + 4, G, 0);
        job('Craft two iron chestplates');
        const fetched = await calls('fetchItem', { item_name: 'raw_iron', num: 5 }, () => agent.handleMessage('system', () => getCommand('!fetchItem', agent).perform(agent, 'raw_iron', 5)));
        await waitFor(() => carried('raw_iron') === 5, 5000, () => `nothing was fetched: ${fetched.text}`);
        await give(['iron_ingot 8']);
        for (let i = 0; i < 3; i++) await calls(...far);
        assert.deepEqual([carried('raw_iron'), carried('iron_ingot')], [5, 8]);
        await cmd(`clear ${NAME} iron_ingot`);
        await cmd(`clear ${NAME} raw_iron`);
        await delay(800);
    });
    await step('on its way home it takes along what is in the camp, and puts it in the chest at home', async () => {
        await stand(MINE + 4, G, 0);
        job('Go home');
        const result = await calls('goToRememberedPlace', { name: 'home' }, () => stand(...HOME));
        assert.equal(await held(homeChest, 'diamond'), 5, result.text);
        assert.equal(carried('diamond'), 0);
        return { said: result.text };
    });
    await step('near home it walks back, empties the bag and returns', async () => {
        await stand(30, G, 0);
        job('Look about');
        await give(['gravel 40', 'diamond 1']);
        const result = await calls('searchForBlock', { type: 'oak_log', search_range: 64 });
        assert.equal(await held(homeChest, 'diamond'), 6, result.text);
        assert.equal(await held(homeChest, 'gravel'), 40, result.text);
        assert.ok(bot.entity.position.distanceTo(new Vec3(30.5, G, 0.5)) < 5, `it came back: ${spot()}`);
        assert.equal(carried('iron_pickaxe'), 1);
        return { said: result.text };
    });
    await step('a trip from home leaves with only what it packs', async () => {
        await stand(...HOME);
        job('Take the oak saplings to the hill');
        await give(['dirt 64', 'torch 40', 'iron_helmet 1', 'leather_helmet 1', 'oak_sapling 4', 'raw_gold 2']);
        const result = await calls('goToXYZ', { x: 300, y: G, z: 0 });
        assert.deepEqual([carried('dirt'), carried('torch'), carried('raw_gold'), carried('oak_sapling'), carried('leather_helmet')], [32, 32, 0, 4, 0], result.text);
        assert.equal(bot.inventory.slots[5]?.name, 'iron_helmet', 'the better helmet is worn');
        assert.ok(await held(homeChest, 'raw_gold') === 2 && await held(homeChest, 'leather_helmet') === 1, result.text);
        return { said: result.text };
    });
    await step('with a player it asks once and stays, and a yes puts them away', async () => {
        await stand(30, G, 0);
        agent.agentSystem.currentDirective = null;
        alice = initBot('Alice');
        alice.on('error', error => console.error('Alice error:', error.message));
        await stage.join(alice);
        await cmd(`tp Alice 27.5 ${G} 0.5`);
        await delay(2000);
        await bot.lookAt(new Vec3(27.5, G + 1, 0.5), true);
        await give(['diamond 5']);
        const watching = setInterval(() => stash.mode.update(), 300);
        try {
            await waitFor(() => chat.length > 0, 30000, () => `it asks nothing; company: ${stash.company()}`);
            await delay(15000);
        } finally { clearInterval(watching); }
        assert.deepEqual(chat, ['I\'m carrying 5 diamonds. Want me to put them away in a chest?']);
        assert.equal(carried('diamond'), 5);
        assert.ok(bot.entity.position.distanceTo(new Vec3(30.5, G, 0.5)) < 3, `it stayed: ${spot()}`);
        const said = await agent.handleMessage('Alice', () => getCommand('!stash', agent).perform(agent));
        assert.equal(await held(homeChest, 'diamond'), 11, said);
        return { said };
    });
    console.log(JSON.stringify(report.summary()));
    if (report.failed()) process.exitCode = 1;
} catch (error) {
    console.error(error);
    process.exitCode = 1;
} finally {
    alice?.quit?.();
    bot?.quit?.();
    await stage.stop();
    process.exit();
}
