// Live checks of mining and digging against a real server (no model calls, free to run).
//   node tests/live/mining_scenarios.js [--edition=java|bedrock] [--port=55918] [--only=<part of a scene's name>]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// The bot stands in a cleared yard with a stone floor, holding a diamond pickaxe, an iron axe and some dirt, and
// collects blocks through `collectBlocks`' own skill, run as an action the way the agent runs one. Each scene
// sets its blocks from the console and checks what the skill reports and what the world holds afterwards:
//
//   1. A trunk four logs high: every break confirmed, every drop picked up.
//   2. A log floating straight above the bot, reached without building up.
//   3. Iron ore in view, and deepslate iron ore buried in stone.
//   4. Obsidian with a plain diamond pickaxe.
//   5. Stopped part way through obsidian: the action is cancelled, the bot stays connected and takes a new one.
//   6. A pickaxe with Efficiency V digs at its own speed.
//   7. Sugar cane: a stalk is cut above its bottom block, and a lone bottom block is left.
//   8. Smelting the iron: the ingots are in the bag without the bot starting again.
//   9. Water: a bucket filled at a pond, where every source has more water beside it.
//  10. A tunnel dug east, south, west and north: the same each way, never a step back before a block.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, EDITION, GROUND_Y } from './stage.js';
import { traceOf } from './trace.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const port = Number(arg('port') || 55918);
const only = arg('only');
const NAME = 'CEVerification';
const G = GROUND_Y;

// The block sugar cane is, by each edition's name for it: collecting takes the edition's own block names, and so
// does the console. The item it drops is `sugar_cane` on both.
const CANE = { java: 'sugar_cane', bedrock: 'reeds' }[EDITION];

const results = [];
let failed = false;
// Every scene runs, and the failures are listed at the end: each one is its own question.
const scenario = async (name, fn) => {
    if (only && !name.includes(only)) return;
    const started = Date.now();
    trace.start();
    try {
        await fn();
        const result = { name, status: 'passed', durationMs: Date.now() - started };
        results.push(result);
        console.log(JSON.stringify(result));
    } catch (error) {
        failed = true;
        const result = { name, status: 'failed', durationMs: Date.now() - started, error: error.message + trace.text() };
        results.push(result);
        console.log(JSON.stringify(result));
    }
};

const stage = await openStage({ port });
let bot, trace;
try {
    setSettings({ ...rootSettings, ...stage.settings });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { collectBlockResult, smeltItem, equip } = await import('../../src/agent/library/skills.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    let connected = true;
    bot.once('end', () => { connected = false; });
    await stage.join(bot);
    trace = traceOf(bot);
    const cmd = stage.cmd;

    // The parts of a CE agent that an action needs, without a model behind them.
    bot.modes = { pause: () => {}, unpause: () => {}, isOn: () => false };
    const agent = {
        bot,
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates();
        },
    };
    agent.actions = new ActionManager(agent);
    bot.on('mining_progress', ({ message }) => agent.actions.reportProgress(message));

    const count = name => bot.inventory.items().filter(item => item.name === name).reduce((sum, item) => sum + item.count, 0);
    const blockAt = (x, y, z) => bot.blockAt(new Vec3(x, y, z))?.name; // the test may peek at the truth
    const mine = (type, n) => agent.actions.runAction(`verify:${type}`, () => collectBlockResult(bot, type, n), { timeout: 1 });
    /** Stands the bot where every scene starts, facing east, and waits for it to be there. */
    const home = async () => {
        await cmd(`tp ${NAME} 0.5 ${G} 0.5 -90 0`);
        await delay(700);
    };

    // The yard: the bot's own corner of the flat world, emptied of whatever the world grew there, on a floor
    // of stone.
    await home();
    await delay(2000);
    await cmd(`fill -12 ${G} -12 12 ${G + 7} 12 air`);
    await cmd(`fill -12 ${G - 1} -12 12 ${G - 1} 12 stone`);
    stage.fillsFit();
    await stage.noSpawning();
    await stage.clearEntities();
    await cmd(`give ${NAME} diamond_pickaxe`);
    await cmd(`give ${NAME} iron_axe`);
    await cmd(`give ${NAME} dirt 32`);
    await delay(700);

    await scenario('1: a trunk four logs high, every break confirmed and every drop picked up', async () => {
        await home();
        await cmd(`fill 2 ${G} 0 2 ${G + 3} 0 oak_log`);
        const result = await mine('oak_log', 4);
        assert.equal(result.status, 'ok', result.text);
        assert.equal(result.broken, 4, result.text);
        assert.ok(result.gains.oak_log >= 4, result.text);
        // The four are the trunk's own. A flat world has a village's logs here and there, and one of those
        // is not the log left standing here.
        for (let y = G; y <= G + 3; y++) assert.notEqual(blockAt(2, y, 0), 'oak_log', `the trunk's log at height ${y} still stands. ${result.text}`);
    });

    await scenario('2: a log floating straight above the bot, reached without building up', async () => {
        await cmd(`tp ${NAME} 2.5 ${G} 0.5`);
        await cmd(`fill 2 ${G} 0 2 ${G + 3} 0 air`);
        await cmd(`setblock 2 ${G + 3} 0 oak_log`);
        const result = await mine('oak_log', 1);
        assert.equal(result.status, 'ok', result.text);
        assert.equal(result.broken, 1, result.text);
        assert.equal(result.gains.oak_log, 1, result.text);
    });

    await scenario('3: iron ore in view, and deepslate iron ore buried in stone', async () => {
        await home();
        await cmd(`setblock 3 ${G} 0 iron_ore`);
        await cmd(`fill 5 ${G} -1 7 ${G + 2} 1 stone`);
        await cmd(`setblock 6 ${G + 1} 0 deepslate_iron_ore`);
        const result = await mine('iron_ore', 2);
        assert.equal(result.status, 'ok', result.text);
        assert.equal(result.broken, 2, result.text);
        assert.ok(result.gains.raw_iron >= 2, result.text);
    });

    await scenario('4: obsidian with a plain diamond pickaxe', async () => {
        await home();
        await cmd(`setblock 2 ${G} 1 obsidian`);
        const result = await mine('obsidian', 1);
        assert.equal(result.status, 'ok', result.text);
        assert.equal(result.gains.obsidian, 1, result.text);
    });

    await scenario('5: stopped part way through obsidian, the bot stays connected and takes a new action', async () => {
        await home();
        await cmd(`setblock 2 ${G} 1 obsidian`);
        const pending = mine('obsidian', 1);
        await waitFor(() => bot.targetDigBlock?.name === 'obsidian', 30000, () => 'the bot never started on the obsidian');
        await agent.actions.stop();
        assert.equal((await pending).status, 'cancelled');
        await delay(500);
        assert.ok(connected, 'the bot is still connected');
        assert.equal(blockAt(2, G, 1), 'obsidian', 'the obsidian still stands');
        const result = await mine('obsidian', 1);
        assert.equal(result.status, 'ok', result.text);
    });

    await scenario('6: a pickaxe with Efficiency V digs at its own speed', async () => {
        await home();
        await cmd(`setblock 2 ${G} 1 obsidian`);
        await delay(300);
        // The console enchants what the bot holds.
        const held = await agent.actions.runAction('verify:equip', () => equip(bot, 'diamond_pickaxe'), { timeout: 1 });
        assert.equal(held.status, 'ok', held.text);
        await delay(500);
        const plain = bot.digTime(bot.blockAt(new Vec3(2, G, 1)));
        await cmd(`enchant ${NAME} efficiency 5`);
        await delay(1200);
        const fast = bot.digTime(bot.blockAt(new Vec3(2, G, 1)));
        assert.ok(fast < plain / 2, `obsidian takes ${plain} ms with a plain diamond pickaxe and ${fast} ms with Efficiency V`);
        const result = await mine('obsidian', 1);
        assert.equal(result.status, 'ok', result.text);
    });

    await scenario('7: sugar cane, the stalk cut above its bottom block and a lone bottom block left', async () => {
        // Cane on dirt beside water, as it grows: a stalk three high at z 4 and a single block at z 2. The
        // water lies in a trench in the floor, so it stays where it is put, and random ticks are off so
        // nothing grows.
        await stage.noRandomTicks();
        await home();
        await cmd(`fill 5 ${G - 1} 1 5 ${G - 1} 5 water`);
        await cmd(`fill 4 ${G - 1} 1 4 ${G - 1} 5 dirt`);
        await cmd(`fill 4 ${G} 4 4 ${G + 2} 4 ${CANE}`);
        await cmd(`setblock 4 ${G} 2 ${CANE}`);
        await delay(500);
        const result = await mine(CANE, 2);
        assert.equal(blockAt(4, G, 4), CANE, 'the stalk\'s bottom block stays: ' + result.text);
        assert.equal(blockAt(4, G + 1, 4), 'air', 'the stalk above it is cut: ' + result.text);
        assert.equal(blockAt(4, G, 2), CANE, 'the lone bottom block stays: ' + result.text);
        assert.ok(result.gains.sugar_cane >= 2, result.text);
        assert.match(result.text, /only the bottom block of each plant/);
        await cmd(`fill 4 ${G} 1 5 ${G + 2} 5 air`);
        await cmd(`fill 4 ${G - 1} 1 5 ${G - 1} 5 stone`);
    });

    await scenario('8: smelting the iron, the ingots in the bag without the bot starting again', async () => {
        await home();
        await cmd(`setblock 1 ${G} 2 furnace`);
        await cmd(`give ${NAME} raw_iron 2`);
        await cmd(`give ${NAME} coal 2`);
        await delay(700);
        const before = count('iron_ingot');
        const result = await agent.actions.runAction('verify:smelt', () => smeltItem(bot, 'raw_iron', 2), { timeout: 1 });
        assert.equal(result.status, 'ok', result.text);
        assert.equal(count('iron_ingot') - before, 2, 'two ingots came out');
        assert.ok(connected, 'the bot is still connected');
    });

    await scenario('9: a bucket filled at a pond', async () => {
        await home();
        await cmd(`fill 5 ${G - 1} -1 7 ${G - 1} 1 water`); // in the floor, so it stays where it is put
        await cmd(`give ${NAME} bucket`);
        await delay(700);
        const result = await mine('water', 1);
        assert.equal(result.status, 'ok', result.text);
        assert.equal(count('water_bucket'), 1, result.text);
        await cmd(`fill 5 ${G - 1} -1 7 ${G - 1} 1 stone`);
    });

    await scenario('10: a tunnel dug each way, with no step back before a block', async () => {
        const furthestBack = {};
        for (const [way, dx, dz] of [['east', 1, 0], ['south', 0, 1], ['west', -1, 0], ['north', 0, -1]]) {
            // A mass nothing can be dug in but a passage two high of stone, with the bot at the end that is open.
            const from = (a, b) => `${a * dx} ${G} ${a * dz} ${b * dx} ${G + 1} ${b * dz}`;
            await home();
            await cmd(`fill -9 ${G - 1} -9 9 ${G + 3} 9 bedrock`);
            await cmd(`fill ${from(-3, 0)} air`);
            await cmd(`fill ${from(1, 6)} stone`);
            await cmd(`tp ${NAME} 0.5 ${G} 0.5 ${{ east: -90, south: 0, west: 90, north: 180 }[way]} 0`);
            await delay(1000);
            // How far along the passage the bot has been, and the most it ever went back from there.
            let furthest = 0, back = 0;
            const watch = () => {
                const along = (bot.entity.position.x - 0.5) * dx + (bot.entity.position.z - 0.5) * dz;
                furthest = Math.max(furthest, along);
                back = Math.max(back, furthest - along);
            };
            bot.on('move', watch);
            const result = await mine('stone', 8).finally(() => bot.off('move', watch));
            assert.equal(result.status, 'ok', `${way}: ${result.text}`);
            assert.ok(furthest > 1.5, `${way}: the bot dug its way in, to ${furthest.toFixed(1)}. ${result.text}`);
            furthestBack[way] = Number(back.toFixed(2));
        }
        console.log(JSON.stringify({ furthestBack }));
        for (const [way, back] of Object.entries(furthestBack)) assert.ok(back < 0.6, `digging ${way}, the bot stepped back ${back} blocks: ${JSON.stringify(furthestBack)}`);
        await cmd(`fill -9 ${G} -9 9 ${G + 3} 9 air`);
        await cmd(`fill -9 ${G - 1} -9 9 ${G - 1} 9 stone`);
    });
} catch (error) {
    failed = true;
    console.log(JSON.stringify({ name: 'setup', status: 'failed', error: error.stack ?? error.message }));
} finally {
    console.log(JSON.stringify({ summary: true, status: failed ? 'failed' : 'passed', passed: results.filter(r => r.status === 'passed').length, failed: results.filter(r => r.status === 'failed').length }));
    try { bot?.quit(); } catch { /* gone already */ }
    await stage.stop?.();
    process.exit(failed ? 1 : 0);
}
