// SPDX-License-Identifier: CC0-1.0
// Live scenarios for putting away and fetching, against a real server (no model calls, free to run).
//   node tests/live/stow_scenarios.js [--edition=java|bedrock] [--port=55948]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker and the `bedrock` branch's libraries (stage.js).
//
// A storage room several people share: the bot's own chests, a shared one, Alice's, and one nobody has
// said is anyone's. The bot is told whose they are with the commands a model would use, then asked to put
// its things away and to fetch iron. The server console is the "director": it fills the chests, and the
// stage reads them back for it (stage.js, `contents`), so nothing the bot believes is taken on trust. The
// checks: things land where they belong, what the bot keeps stays in its bag, the chests it may not use are
// slot for slot as they were, and a fetch takes from the chests in the order the take/put rule gives.
//
// Good-neighbor rules over chests are on too (`good_neighbor.protect_chests`): the last scenes try every way
// into a found chest and into Alice's on the bot's own idea (the command that names a chest, the chest skill
// that takes the nearest, and the bot's own `openContainer` as model-written code would use it), then have a
// player say the found chest is loot.
//   --only=<regex> runs the steps whose names match; most steps build on the ones before them.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { recorderOf, storeOf } from '../../src/agent/memory/handle.js';
import { tempDir } from '../helpers/temp_dir.js';

const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || 55948);
const NAME = 'Stower';
const results = [];
const ONLY = process.argv.find(a => a.startsWith('--only='))?.split('=')[1];
// Each step builds on the ones before it, so the first that fails ends the run.
const step = async (name, fn) => {
    if (ONLY && !new RegExp(ONLY).test(name)) return;
    const started = Date.now();
    try {
        const details = await fn();
        const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
        results.push(result);
        console.log(JSON.stringify(result));
    } catch (error) {
        console.log(JSON.stringify({ name, status: 'failed', durationMs: Date.now() - started, error: error.message }));
        throw error;
    }
};

const stage = await openStage({ port });
let bot, alice;
try {
    setSettings({ ...rootSettings, ...stage.settings, ...fairPlaySettings(),
        world_memory: true, chest_sorting: true, store_and_fetch: true,
        // Only the chest rule: the steps below collect a bare pillar of logs, which the rule for builds would keep.
        good_neighbor: { protect_builds: false, protect_animals: false, protect_players: false, protect_chests: true } });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { installFairPlay } = await import('../../src/agent/fairplay/install.js');
    const { installWorldMemory } = await import('../../src/agent/memory/index.js');
    const { memoryLinks } = await import('../../src/agent/library/memory_links.js');
    const { installStorage } = await import('../../src/agent/storage/install.js');
    const { installGoodNeighbor } = await import('../../src/agent/neighbor/install.js');
    const skills = await import('../../src/agent/library/skills.js');
    const { getCommand } = await import('../../src/agent/commands/index.js');
    const { MemoryBank } = await import('../../src/agent/memory_bank.js');
    const { editionOf } = await import('../../src/agent/edition/index.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    const cmd = stage.cmd;

    // The parts of a CE agent that skills and fair play use, without a model behind them.
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [], memory_bank: new MemoryBank(),
        prompter: { profile: {}, getInitModes: () => ({}) },
        self_prompter: { isActive: () => false, stopLoop: () => {} },
        // A message here is a piece of the test to run while that message is being handled: that is how
        // the bot is told who is behind what it does (a player's name, or "system" for its own idea).
        openChat: () => {}, handleMessage: async (source, run) => (typeof run === 'function' ? run() : undefined),
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    installWorldMemory(agent, { memoryDir: tempDir('stow-live-'), links: memoryLinks });
    const handle = installFairPlay(agent);
    assert.ok(storeOf(agent), 'fair play and world memory are on');
    const storage = installStorage(agent, { bookDir: tempDir('stow-live-book-') });
    assert.ok(storage?.commands.includes('!putAway') && storage.commands.includes('!fetchItem'), 'putting away and fetching are on');
    assert.ok(installGoodNeighbor(agent), 'the chest rule is on');

    /** Runs a command as a model would, while a message from `source` is handled; fails instead of hanging. */
    const run = async (source, command, args, seconds = 120) => {
        let timer;
        const stuck = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${command} did not finish in ${seconds} s at ${bot.entity.position.floored()}: ${bot.output}`)), seconds * 1000);
        });
        try { return await Promise.race([agent.handleMessage(source, () => getCommand(command).perform.structured(agent, ...args)), stuck]); }
        finally { clearTimeout(timer); }
    };
    /** Runs a skill as one of the bot's actions, while a message from `source` is handled: what the model reads back. */
    const act = (source, fn) => agent.handleMessage(source, async () => (await agent.actions.runAction('action:test', fn, { timeout: 1 })).message ?? '');
    const settled = async () => { await delay(400); await waitFor(() => !recorderOf(agent).busy, 20000, () => 'the look-around never finished'); await delay(300); };

    // ---- The director's side ----
    const fill = async ([x, y, z], stacks) => {
        for (const [slot, text] of Object.entries(stacks)) {
            const [item, count = '1'] = text.split(' x');
            await stage.putInSlot(x, y, z, slot, item, Number(count));
        }
        await delay(300);
    };
    /** What is really in a chest, slot by slot, as "name xN", as the server says (stage.js). */
    const read = async ([x, y, z], slots = 27) => (await stage.contents(bot, x, y, z, { slots })).map(s => (s ? `${s.name} x${s.count}` : null));
    const countIn = (slots, name) => slots.reduce((n, s) => n + (s?.startsWith(`${name} x`) ? Number(s.split(' x')[1]) : 0), 0);
    const carried = name => bot.inventory.items().filter(item => item.name === name).reduce((n, item) => n + item.count, 0);

    // A storage room on a stone floor: a row of chests along one wall, the bot standing in front of them.
    const OWN = [-4, 70, -10], SHARED = [-2, 70, -10], ALICE = [0, 70, -10], UNKNOWN = [2, 70, -10], SPARE = [4, 70, -10];
    await cmd(`tp ${NAME} 0.5 ${GROUND_Y} -6.5`);
    await delay(1500);
    await cmd('fill -12 69 -16 12 69 4 stone');
    await cmd('fill -12 70 -16 12 78 4 air');
    for (const [x, y, z] of [OWN, SHARED, ALICE, UNKNOWN, SPARE]) await cmd(`setblock ${x} ${y} ${z} ${stage.block('chest', { facing: 'south' })}`);
    await fill(OWN, { 0: 'cobblestone x10' });
    await fill(SHARED, { 0: 'oak_log x5', 1: 'iron_ingot x5' });
    await fill(ALICE, { 0: 'iron_ingot x20', 1: 'gold_ingot x3' });
    await fill(UNKNOWN, { 0: 'iron_ingot x30', 1: 'oak_log x7' });
    await cmd(`clear ${NAME}`);
    for (const give of ['cobblestone 64', 'cobblestone 40', 'oak_log 12', 'wheat 12', 'iron_pickaxe 1', 'stone_pickaxe 1']) await cmd(`give ${NAME} ${give}`);
    await stage.giveWorn(NAME, 'stone_pickaxe', 100);
    for (const give of ['bread 6', 'dirt 5']) await cmd(`give ${NAME} ${give}`);
    await cmd(`tp ${NAME} 0.5 70 -6.5 180 10`);
    await delay(1500);
    await bot.lookAt(new Vec3(0.5, 70.5, -9.5), true);
    await settled();
    const before = { alice: await read(ALICE), unknown: await read(UNKNOWN) };

    await step('a player says whose the chests are', async () => {
        for (const [pos, owner] of [[OWN, NAME], [SPARE, NAME], [SHARED, 'shared'], [ALICE, 'Alice']]) {
            assert.match(await agent.handleMessage('Alice', () => getCommand('!markChest').perform(agent, ...pos, owner, 'same')), /is now|was already/);
        }
    });

    await step('"put your things away": each kind with its kind, a new one in the empty chest, what the bot needs stays with it', async () => {
        const result = await run('Alice', '!putAway', ['all', 'any', 16], 180);
        assert.equal(result.status, 'ok', result.text);
        assert.match(result.text, /1 chest with no known owner, not used: 2, 70, -10/, result.text);
        assert.equal(countIn(await read(OWN), 'cobblestone'), 10 + 72, `cobblestone joins the bot's own: ${result.text}`);
        assert.equal(countIn(await read(SHARED), 'oak_log'), 5 + 12, `logs join the logs: ${result.text}`);
        assert.equal(countIn(await read(SPARE), 'wheat'), 12, `a new group starts the empty chest: ${result.text}`);
        assert.deepEqual(await read(ALICE), before.alice, 'Alice\'s chest is slot for slot as it was');
        assert.deepEqual(await read(UNKNOWN), before.unknown, 'the unknown chest is slot for slot as it was');
        assert.equal(carried('cobblestone'), 32);
        assert.equal(carried('iron_pickaxe'), 1);
        assert.equal(carried('stone_pickaxe'), 1, 'one stone pickaxe is the spare');
        const kept = bot.inventory.items().find(item => item.name === 'stone_pickaxe');
        assert.ok(!(kept.durabilityUsed > 0), 'the spare kept is the unworn one');
        assert.equal(carried('bread'), 6);
        assert.equal(carried('wheat') + carried('oak_log') + carried('dirt'), 0, `nothing else is carried: ${bot.inventory.items().map(i => i.name)}`);
        return { text: result.text };
    });

    await step('"get me 12 iron" for Alice: the shared chest first, then hers; never the unknown one', async () => {
        const result = await run('Alice', '!fetchItem', ['iron_ingot', 12], 120);
        assert.equal(result.status, 'ok', result.text);
        assert.match(result.text, /- 5 from the chest at -2, 70, -10 \(shared\)/, result.text);
        assert.match(result.text, /- 7 from the chest at 0, 70, -10 \(Alice's\)/, result.text);
        assert.equal(carried('iron_ingot'), 12);
        assert.equal(countIn(await read(ALICE), 'iron_ingot'), 13);
        assert.deepEqual(await read(UNKNOWN), before.unknown, 'the unknown chest is slot for slot as it was');
        return { text: result.text };
    });

    await step('on its own idea the bot does not take from Alice\'s chest, and says why', async () => {
        const result = await run('system', '!fetchItem', ['iron_ingot', 5], 60);
        assert.equal(result.status, 'failed', result.text);
        assert.match(result.text, /The chest at 0, 70, -10 held 13 iron_ingot when you last looked, but it is Alice's and no player asked/, result.text);
        assert.doesNotMatch(result.text, /Did you mean/, 'no other names are offered when the item itself is known to be somewhere');
        assert.equal(countIn(await read(ALICE), 'iron_ingot'), 13);
        return { text: result.text };
    });

    await step('putting one thing away puts all of it, and only in the chests it may use', async () => {
        const result = await run('Alice', '!putAway', ['iron_ingot', 'any', 16], 120);
        assert.equal(result.status, 'ok', result.text);
        assert.equal(carried('iron_ingot'), 0);
        assert.equal(countIn(await read(ALICE), 'iron_ingot'), 13);
        assert.deepEqual(await read(UNKNOWN), before.unknown);
        return { text: result.text };
    });

    // ---- What a chest is for ----
    const chestsList = () => agent.handleMessage('Alice', () => getCommand('!chests').perform(agent, 16));

    await step('a sign over a chest says what it is for, and the list reads it as a sign, not a word', async () => {
        const [x, y, z] = SHARED;
        await stage.writeSign(bot, x, y + 1, z, 'Wood');
        await bot.lookAt(new Vec3(x + 0.5, y + 1.5, z + 0.5), true);
        await settled();
        const text = await chestsList();
        assert.match(text, /- chest at -2, 70, -10: shared\.[^\n]*For wood, going by its sign\. A sign beside it says "Wood"/, text);
        return { text };
    });

    await step('a player says a chest is for tools: put-away follows that and the sign, over what each chest holds', async () => {
        assert.match(await agent.handleMessage('Alice', () => getCommand('!chestFor').perform(agent, ...SPARE, 'tools')), /For tools/);
        const was = { own: await read(OWN), shared: await read(SHARED), spare: await read(SPARE) };
        for (const give of ['dirt 20', 'oak_log 8', 'stone_pickaxe 1']) await cmd(`give ${NAME} ${give}`);
        await delay(500);
        const result = await run('Alice', '!putAway', ['all', 'any', 16], 180);
        assert.equal(result.status, 'ok', result.text);
        const now = { own: await read(OWN), shared: await read(SHARED), spare: await read(SPARE) };
        // The spare chest holds dirt, and the bot's own chest a stone pickaxe: without what each is for, the
        // dirt would join the dirt and the pickaxe the pickaxe.
        assert.equal(countIn(now.spare, 'stone_pickaxe') - countIn(was.spare, 'stone_pickaxe'), 1, `the pickaxe into the chest for tools: ${result.text}`);
        assert.equal(countIn(now.spare, 'dirt'), countIn(was.spare, 'dirt'), `no dirt into the chest for tools: ${result.text}`);
        assert.equal(countIn(now.own, 'dirt') - countIn(was.own, 'dirt'), 20, `the dirt into the chest for anything: ${result.text}`);
        assert.equal(countIn(now.shared, 'oak_log') - countIn(was.shared, 'oak_log'), 8, `logs into the chest whose sign says wood: ${result.text}`);
        assert.equal(countIn(now.shared, 'dirt'), countIn(was.shared, 'dirt'), 'no dirt under the wood sign');
        const alice = await read(ALICE);
        assert.deepEqual([countIn(alice, 'iron_ingot'), countIn(alice, 'gold_ingot'), alice.filter(Boolean).length], [13, 3, 2], 'Alice\'s chest is as the fetch left it');
        return { text: result.text };
    });

    const INBOX = [6, 70, -10];
    await step('a chest named as the inbox becomes shared, and filing it puts each thing where it belongs', async () => {
        const [x, y, z] = INBOX;
        await cmd(`setblock ${x} ${y} ${z} ${stage.block('chest', { facing: 'south' })}`);
        await bot.lookAt(new Vec3(x + 0.5, y + 0.5, z + 0.5), true);
        await settled();
        const named = await agent.handleMessage('Alice', () => getCommand('!chestFor').perform(agent, ...INBOX, 'inbox'));
        assert.match(named, /The inbox.*it is now shared/, named);
        // Players drop things in it.
        await fill(INBOX, { 0: 'oak_log x6', 1: 'iron_ingot x4', 2: 'bone x5', 3: 'cobblestone x7' });
        const was = { shared: await read(SHARED), spare: await read(SPARE) };
        const bag = ['oak_log', 'iron_ingot', 'bone', 'cobblestone'].map(carried);
        const result = await run('Alice', '!fileInbox', ['any', 16], 180);
        assert.equal(result.status, 'ok', result.text);
        assert.deepEqual((await read(INBOX)).filter(Boolean), [], `the inbox is empty: ${result.text}`);
        assert.equal(countIn(await read(SHARED), 'oak_log') - countIn(was.shared, 'oak_log'), 6, `logs under the wood sign: ${result.text}`);
        assert.deepEqual(await read(SPARE), was.spare, 'nothing into the chest for tools');
        assert.deepEqual(['oak_log', 'iron_ingot', 'bone', 'cobblestone'].map(carried), bag, 'the bot keeps what it carried, its cobblestone too');
        assert.deepEqual(await read(UNKNOWN), before.unknown, 'the unknown chest is slot for slot as it was');
        return { text: result.text };
    });

    await step('"bring me 5 iron": the bot fetches what it lacks and hands it to Alice, a real player beside it', async () => {
        alice = initBot('Alice');
        alice.on('error', error => console.error('Alice error:', error.message));
        await stage.join(alice);
        await cmd('clear Alice');
        await cmd(`tp ${NAME} 0.5 70 -6.5 0 0`); // facing south, toward where Alice will stand
        await cmd('tp Alice 0.5 70 -1.5 180 0');
        await delay(1500);
        await settled();
        const had = carried('iron_ingot');
        const result = await run('Alice', '!bringItem', ['Alice', 'iron_ingot', 5], 120);
        // Where the two stand and where anything thrown lies, as Alice sees it, when the hand-over went wrong.
        const scene = () => {
            const at = p => [p.x, p.y, p.z].map(n => Number(n.toFixed(2)));
            const lying = Object.values(alice.entities).filter(e => e.name === 'item').map(e => ({ at: at(e.position), from: Number(e.position.distanceTo(alice.entity.position).toFixed(2)) }));
            return JSON.stringify({ bot: at(bot.entity.position), alice: at(alice.entity.position), lying });
        };
        assert.equal(result.status, 'ok', `${result.text} ${result.status === 'ok' ? '' : scene()}`);
        assert.match(result.text, /Gave 5 iron_ingot to Alice\.$/, result.text);
        await waitFor(() => alice.inventory.items().some(item => item.name === 'iron_ingot'), 5000, () => 'Alice never got the iron');
        await delay(500);
        const got = alice.inventory.items().filter(item => item.name === 'iron_ingot').reduce((n, item) => n + item.count, 0);
        assert.equal(got, 5, `Alice holds ${got}: ${result.text}`);
        assert.equal(carried('iron_ingot'), Math.max(0, had - 5), 'the bot gave what it carried and fetched the rest');
        return { text: result.text };
    });

    await step('gathering with a full bag: the bot empties it into its chests nearby and goes on to the end', async () => {
        // Three logs beside the storage room, and a bag full of dirt on top of what the bot keeps.
        for (const y of [70, 71, 72]) await cmd(`setblock 3 ${y} -4 oak_log`);
        await cmd(`give ${NAME} dirt 2304`);
        await delay(800);
        await cmd(`tp ${NAME} 0.5 70 -6.5 -45 10`); // facing the logs
        await delay(800);
        await settled();
        assert.equal(bot.inventory.emptySlotCount(), 0, `the bag is full: ${bot.inventory.items().length} stacks`);
        const ownBefore = countIn(await read(OWN), 'dirt');
        const result = await run('Alice', '!collectBlocks', ['oak_log', 3], 240);
        assert.equal(result.status, 'ok', result.text);
        // Where a log that didn't reach the bag went: what lies about, as the bot's client has it, and what Alice holds.
        const scene = () => {
            const at = p => [p.x, p.y, p.z].map(n => Number(n.toFixed(2)));
            const lying = Object.values(bot.entities).filter(e => e.name === 'item').map(e => ({ at: at(e.position), from: Number(e.position.distanceTo(bot.entity.position).toFixed(2)) }));
            const held = who => who.inventory.items().map(item => `${item.name} ${item.count}`);
            return JSON.stringify({ bot: at(bot.entity.position), alice: at(alice.entity.position), lying, aliceHolds: held(alice), freeSlots: bot.inventory.emptySlotCount() });
        };
        assert.equal(carried('oak_log'), 3, `${result.text} ${carried('oak_log') === 3 ? '' : scene()}`);
        assert.ok(countIn(await read(OWN), 'dirt') > ownBefore, 'the dirt went into the bot\'s own chest');
        // What the model reads back says why the bot went to its chests.
        assert.match(result.text, /\nYour bag was full\. Put away .*dirt/, result.text);
        return { text: result.text };
    });

    await step('"get yourself an iron axe": none in the chests, so it fetches iron and logs and crafts one', async () => {
        await cmd(`clear ${NAME} dirt`);  // what the last step had no room for
        await cmd(`tp ${NAME} 0.5 70 -6.5 180 10`);
        await delay(800);
        await settled();
        const result = await run('Alice', '!getTool', ['axe', 'iron'], 240);
        assert.equal(result.status, 'ok', result.text);
        assert.match(result.text, /Crafted an iron_axe\.$/, result.text);
        assert.equal(carried('iron_axe'), 1, result.text);
        // Mindcraft's crafting puts down the table it made, uses it, and picks it up again.
        assert.equal(carried('crafting_table'), 1, 'the table it made was picked up again');
        return { text: result.text };
    });

    // Chest storage treats a barrel as a chest. Sorting is checked with one in storage_scenarios.js; this is
    // the same for putting away and fetching.
    const BARREL = [8, 70, -10];
    await step('a barrel is used as a chest: string joins the string in the bot\'s barrel, and is fetched back out', async () => {
        const [x, y, z] = BARREL;
        await cmd(`setblock ${x} ${y} ${z} ${stage.block('barrel', { facing: 'up' })}`);
        await fill(BARREL, { 0: 'string x4' });
        await cmd(`tp ${NAME} 0.5 70 -6.5 180 10`);
        await delay(800);
        await bot.lookAt(new Vec3(x + 0.5, y + 0.5, z + 0.5), true);
        await settled();
        assert.match(await agent.handleMessage('Alice', () => getCommand('!markChest').perform(agent, ...BARREL, NAME, 'same')), /is now|was already/);
        await cmd(`give ${NAME} string 10`);
        await delay(500);
        const put = await run('Alice', '!putAway', ['string', 'any', 16], 120);
        assert.equal(put.status, 'ok', put.text);
        assert.equal(countIn(await read(BARREL), 'string'), 14, `the string joins the string in the barrel: ${put.text}`);
        assert.equal(carried('string'), 0, put.text);
        const fetched = await run('Alice', '!fetchItem', ['string', 6], 120);
        assert.equal(fetched.status, 'ok', fetched.text);
        assert.equal(carried('string'), 6, fetched.text);
        assert.equal(countIn(await read(BARREL), 'string'), 8, fetched.text);
        return { text: `${put.text}\n${fetched.text}` };
    });

    // A shelf shows what is on it on its front: the bot learns that by looking, lists it with the chests, and
    // fetches from it by the same rules, with its hand. A powered shelf is never clicked: one click on it
    // would swap the bot's whole hotbar.
    const SHELF = [-8, 70, -10], POWERED = [-10, 70, -10];
    await step('a shelf is seen from in front and listed; a fetch takes part of a stack off it, and a named shelf takes things back', async () => {
        const [x, y, z] = SHELF;
        await cmd(`setblock ${x} ${y} ${z} ${stage.block('oak_shelf', { facing: 'south' })}`);
        await fill(SHELF, { 0: 'torch x40', 2: 'apple x3' });
        await cmd(`setblock ${POWERED[0]} ${POWERED[1]} ${POWERED[2] - 1} redstone_block`);
        await cmd(`setblock ${POWERED[0]} ${POWERED[1]} ${POWERED[2]} ${stage.block('oak_shelf', { facing: 'south', powered: true })}`);
        await fill(POWERED, { 1: 'feather x5' });
        await cmd(`clear ${NAME} torch`);
        await cmd(`clear ${NAME} feather`);
        await waitFor(() => editionOf(bot.registry).shelfOf(bot.blockAt(new Vec3(...POWERED)))?.powered, 5000, () => 'the shelf by the redstone block never showed powered');
        // Out of reach, but in front: it has to walk up to take from it.
        await cmd(`tp ${NAME} ${x + 0.5} 70 -2.5 180 10`);
        await delay(800);
        await bot.lookAt(new Vec3(x - 0.5, y + 0.5, z + 1), true);
        await settled();
        const listed = await agent.handleMessage('Alice', () => getCommand('!chests').perform(agent, 16));
        assert.match(listed, /oak_shelf at -8, 70, -10: owner unknown\. A shelf: never sorted\. On it: 40 torch, 3 apple; one slot free/, listed);
        assert.match(listed, /oak_shelf at -10, 70, -10: [^\n]*On it: 5 feather; 2 slots free/, listed);
        for (const shelf of [SHELF, POWERED]) {
            assert.match(await agent.handleMessage('Alice', () => getCommand('!markChest').perform(agent, ...shelf, NAME, 'same')), /is now|was already/);
        }
        const held = bot.heldItem?.name ?? null;
        const fetched = await run('Alice', '!fetchItem', ['torch', 10], 120);
        assert.equal(fetched.status, 'ok', fetched.text);
        assert.equal(carried('torch'), 10, fetched.text);
        assert.deepEqual(await read(SHELF, 3), ['torch x30', null, 'apple x3'], `the rest went back to its slot: ${fetched.text}`);
        assert.equal(bot.heldItem?.name ?? null, held, 'the bot holds what it held before');

        // Said to be for torches, the shelf takes them back: into its empty slot, not onto the 30.
        assert.match(await agent.handleMessage('Alice', () => getCommand('!chestFor').perform(agent, ...SHELF, 'torch')), /For torch/);
        const put = await run('Alice', '!putAway', ['torch', 'any', 16], 120);
        assert.equal(put.status, 'ok', put.text);
        assert.match(put.text, /oak_shelf at -8, 70, -10 \(your own\): torch 10/, put.text);
        assert.deepEqual(await read(SHELF, 3), ['torch x30', 'torch x10', 'apple x3'], put.text);
        assert.equal(carried('torch'), 0, put.text);

        const feather = await run('Alice', '!fetchItem', ['feather', 2], 120);
        assert.equal(feather.status, 'failed', feather.text);
        assert.match(feather.text, /oak_shelf at -10, 70, -10 was left out: it is powered/, feather.text);
        assert.deepEqual(await read(POWERED, 3), [null, 'feather x5', null], 'the powered shelf is as it was');
        assert.equal(carried('feather'), 0);
        return { text: `${fetched.text}\n${put.text}\n${feather.text}` };
    });

    // ---- Good-neighbor rules over chests ----
    /** Every way into a chest on the bot's own idea: the command that names it, the nearest-chest skill, the window. */
    const triesOnItsOwn = async (chest, item, refusal) => {
        const named = await run('system', '!takeFromChestAt', [...chest, item, 1], 60);
        assert.equal(named.status, 'failed', named.text);
        assert.match(named.text, refusal, named.text);
        const skill = await act('system', () => skills.takeFromChest(bot, item, 1));
        assert.match(skill, refusal, skill);
        await agent.handleMessage('system', async () => {
            const window = await bot.openContainer(bot.blockAt(new Vec3(...chest)));
            try {
                await assert.rejects(() => window.withdraw(bot.registry.itemsByName[item].id, null, 1), /Taking from the chest refused/);
                await assert.rejects(() => window.deposit(bot.registry.itemsByName.cobblestone.id, null, 1), /Putting into the chest refused/);
            } finally { await window.close(); }
        });
        await delay(600);
        return { named: named.text, skill };
    };

    const FOUND = [10, 70, -10];
    await step('a chest nobody has spoken for stays shut on the bot\'s own idea; a player says it is loot, and it is taken from and never filled', async () => {
        const [x, y, z] = FOUND;
        await cmd(`setblock ${x} ${y} ${z} ${stage.block('chest', { facing: 'south' })}`);
        await fill(FOUND, { 0: 'iron_ingot x16', 1: 'diamond x2' });
        await cmd(`clear ${NAME} diamond`);
        await cmd(`clear ${NAME} iron_ingot`);
        await cmd(`give ${NAME} cobblestone 8`);
        await cmd(`tp ${NAME} ${x + 0.5} 70 -7.5 180 10`);
        await delay(1200);
        await bot.lookAt(new Vec3(x + 0.5, y + 0.5, z + 0.5), true);
        await settled();
        const was = await read(FOUND);
        const cobble = carried('cobblestone');

        const refused = await triesOnItsOwn(FOUND, 'diamond', /Nobody has said whose the chest at 10, 70, -10 is/);
        assert.deepEqual(await read(FOUND), was, 'the chest is slot for slot as it was');
        assert.equal(carried('diamond'), 0);
        // The bot can't say it is loot by itself.
        const self = await agent.handleMessage('system', () => getCommand('!markChest').perform(agent, ...FOUND, 'loot', 'same'));
        assert.match(self, /Only a player can say a chest is loot/, self);

        const marked = await agent.handleMessage('Alice', () => getCommand('!markChest').perform(agent, ...FOUND, 'loot', 'same'));
        assert.match(marked, /loot/, marked);
        // Now it is the bot's to take from, on its own idea, by every way in.
        const fetched = await run('system', '!fetchItem', ['diamond', 1], 60);
        assert.equal(fetched.status, 'ok', fetched.text);
        assert.match(fetched.text, /from the chest at 10, 70, -10 \(loot\)/, fetched.text);
        const skill = await act('system', () => skills.takeFromChest(bot, 'iron_ingot', 4));
        assert.match(skill, /Successfully took 4 iron_ingot/, skill);
        await delay(600);   // the skill hands back as it clicks: the server has the last click a moment later
        assert.deepEqual([carried('diamond'), carried('iron_ingot')], [1, 4]);
        // And never to fill.
        const named = await run('system', '!putInChestAt', [...FOUND, 'cobblestone', 5], 60);
        assert.equal(named.status, 'failed', named.text);
        assert.match(named.text, /The chest at 10, 70, -10 is loot/, named.text);
        const put = await act('system', () => skills.putInChest(bot, 'cobblestone', 5));
        assert.match(put, /The chest at 10, 70, -10 is loot/, put);
        const away = await run('system', '!putAway', ['cobblestone', 'any', 24], 120);
        assert.equal(away.status, 'ok', away.text);
        assert.match(away.text, /1 loot chest, not used: 10, 70, -10/, away.text);
        const now = await read(FOUND);
        assert.deepEqual([countIn(now, 'diamond'), countIn(now, 'iron_ingot'), countIn(now, 'cobblestone')], [1, 12, 0], 'taken from, and nothing put in');
        assert.ok(carried('cobblestone') < cobble, 'the cobblestone went to a chest that is the bot\'s to fill');
        return { refused: refused.named, skill: refused.skill, marked, fetched: fetched.text, put: named.text };
    });

    await step('Alice\'s chest stays shut on the bot\'s own idea by every way in, and opens when she asks', async () => {
        assert.match(await agent.handleMessage('Alice', () => getCommand('!markChest').perform(agent, ...ALICE, 'Alice', 'same')), /is now|was already/);
        await cmd(`tp ${NAME} 0.5 70 -7.5 180 10`);
        await delay(1200);
        await bot.lookAt(new Vec3(0.5, 70.5, -9.5), true);
        await settled();
        const was = await read(ALICE);
        const gold = carried('gold_ingot');
        const refused = await triesOnItsOwn(ALICE, 'gold_ingot', /The chest at 0, 70, -10 is Alice's, and no player asked you to take from it/);
        assert.deepEqual(await read(ALICE), was, 'her chest is slot for slot as it was');
        assert.equal(carried('gold_ingot'), gold);

        const asked = await run('Alice', '!takeFromChestAt', [...ALICE, 'gold_ingot', 1], 60);
        assert.equal(asked.status, 'ok', asked.text);
        assert.match(asked.text, /Took 1 gold_ingot from the chest at 0, 70, -10, which is Alice's\./, asked.text);
        const skill = await act('Alice', () => skills.takeFromChest(bot, 'gold_ingot', 1));
        assert.match(skill, /Successfully took 1 gold_ingot/, skill);
        await delay(600);   // the skill hands back as it clicks: the server has the last click a moment later
        assert.equal(carried('gold_ingot'), gold + 2);
        assert.equal(countIn(await read(ALICE), 'gold_ingot'), countIn(was, 'gold_ingot') - 2);
        return { refused: refused.named, skill: refused.skill, asked: asked.text };
    });

    const FAR = [120, GROUND_Y, -10];
    await step('a chest far away that nobody has spoken for: a short fetch asks about it, a player says all out there is loot, and the bot takes from it', async () => {
        const [x, y, z] = FAR;
        // The bot walks far out, finds a chest and looks in it, as a player exploring would.
        await cmd(`tp ${NAME} ${x + 0.5} ${y} ${z + 3.5} 180 10`);
        await delay(2500);
        await cmd(`setblock ${x} ${y} ${z} ${stage.block('chest', { facing: 'south' })}`);
        await fill(FAR, { 0: 'emerald x5' });
        await bot.lookAt(new Vec3(x + 0.5, y + 0.5, z + 0.5), true);
        await settled();
        const looked = await run('Alice', '!viewChestAt', FAR, 60);
        assert.match(looked.text, /emerald 5/, looked.text);
        await cmd(`tp ${NAME} 0.5 70 -6.5 180 10`);
        await delay(2500);
        await settled();

        const short = await run('system', '!fetchItem', ['emerald', 2], 60);
        assert.equal(short.status, 'failed', short.text);
        assert.match(short.text, /Farther away, you remember 5 emerald in an unclaimed chest at 120, -?\d+, -10 \(\d+ blocks away\): ask a player whether you may take from it/, short.text);
        const recalled = await agent.handleMessage('system', () => getCommand('!recall').perform(agent, 'emerald'));
        assert.match(recalled, /- chest at 120, -?\d+, -10 \(unclaimed\): emerald 5/, recalled);

        const marked = await agent.handleMessage('Alice', () => getCommand('!markRememberedChests').perform(agent, 'anywhere', 64, 'loot'));
        assert.match(marked, /^Marked 1 chest you remember, more than 64 blocks from here, as loot .*: 120, -?\d+, -10\.$/, marked);
        const told = await run('system', '!fetchItem', ['emerald', 2], 60);
        assert.match(told.text, /Farther away, you remember 5 emerald in the chest at 120, -?\d+, -10 \(loot\), \d+ blocks away: go there and fetch again/, told.text);

        await cmd(`tp ${NAME} ${x + 0.5} ${y} ${z + 3.5} 180 10`);
        await delay(2500);
        await settled();
        const fetched = await run('system', '!fetchItem', ['emerald', 2], 60);
        assert.equal(fetched.status, 'ok', fetched.text);
        assert.equal(carried('emerald'), 2);
        assert.equal(countIn(await read(FAR), 'emerald'), 3);
        return { short: short.text, recalled, marked, told: told.text, fetched: fetched.text };
    });

    await step('after all of that, the bot sent no command', () => {
        stage.sentNoCommand(bot);
    });

    console.log(JSON.stringify({ status: 'passed', steps: results.length }));
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: results.length }));
    process.exitCode = 1;
} finally {
    try { alice?.quit(); } catch { /* already gone */ }
    try { bot?.quit(); } catch { /* already gone */ }
    await stage.stop();
    process.exit(process.exitCode ?? 0);
}
