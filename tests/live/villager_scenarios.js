// SPDX-License-Identifier: CC0-1.0
// Live villager scenarios against a real server, on either edition (no model calls, free to run).
//   node tests/live/villager_scenarios.js [--edition=java|bedrock] [--port=55931] [--only=<part of a step's name>]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker and the `bedrock` branch's libraries (stage.js).
//
// The unit tests check how a villager's job, level and age are read from metadata shaped by hand. These
// check that the shapes are the ones a real server sends (each edition keeps them in its own place, and
// Java's has already moved once between versions), and that Mindcraft's trading skills work end to end on
// them, with fair play off: `!entities` names each job and the villager with none, a child is refused, the
// trades are shown, and a trade is made.
//
// The server console summons four villagers, each in a pen of fences so it stays where it is: a cleric to
// trade with, a second grown villager with another job, one with no job, and a child. It gives the bot what
// the cleric's first trade asks for, and afterwards the bot's inventory is read to see the trade went through.
import assert from 'node:assert/strict';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { createReport } from './bedrock_fixture.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const port = Number(arg('port') || 55931);
const only = arg('only');
const NAME = 'Trader';
const G = GROUND_Y;

// Each step is printed as a line of JSON. Every step is tried, and the summary lists the ones that failed.
const report = createReport();
const step = async (name, fn) => { if (!only || name.includes(only)) await report.attempt(name, fn); };

const stage = await openStage({ port });
const cmd = stage.cmd;
let bot;
try {
    setSettings({ ...rootSettings, ...stage.settings, fair_play: 'off', world_memory: false });
    const { initBot, villagerOf } = await import('../../src/utils/mcdata.js');
    const skills = await import('../../src/agent/library/skills.js');
    const { getCommand } = await import('../../src/agent/commands/index.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    // What the agent gives a bot before any skill runs.
    bot.modes = { pause() {}, unpause() {}, isOn: () => false };
    bot.output = '';

    // Flat grass with nothing on it, and nobody about but the bot.
    await cmd(`tp ${NAME} 0.5 ${G} 0.5 -90 0`);
    await delay(2500);
    await cmd(`fill -8 ${G} -8 8 ${G + 5} 8 air`);
    await cmd(`fill -8 ${G - 1} -8 8 ${G - 1} 8 grass_block`);
    await stage.clearEntities();
    await cmd(`clear ${NAME}`);

    // Each villager stands in the middle of a ring of fences. The cleric is far enough off that the trading
    // skills have to walk up to it; `level` is what Java's console is asked for (stage.js says what Bedrock's
    // can be).
    const asked = [];
    const summon = async (x, z, what) => {
        await cmd(`fill ${x - 1} ${G} ${z - 1} ${x + 1} ${G} ${z + 1} oak_fence`);
        await cmd(`setblock ${x} ${G} ${z} air`);
        asked.push({ x, z, want: await stage.summonVillager(x, G, z, what) });
    };
    await summon(5, 0, { job: 'cleric', level: 3 });
    await summon(0, 5, { job: 'mason', level: 1 });
    await summon(0, -5, { job: 'unemployed' });
    await summon(-5, 0, { child: true });

    const penned = ({ x, z }) => Object.values(bot.entities).find(entity => villagerOf(entity) &&
        Math.abs(entity.position.x - (x + 0.5)) < 1 && Math.abs(entity.position.z - (z + 0.5)) < 1);
    const asAsked = spot => {
        const villager = villagerOf(penned(spot));
        if (!villager) return false;
        return spot.want.child ? villager.baby : !villager.baby && spot.want.jobs.includes(villager.profession) && villager.level === spot.want.level;
    };
    const seen = () => JSON.stringify(asked.map(spot => ({ asked: spot.want, read: villagerOf(penned(spot)) })));
    // A villager's job can arrive a moment after the villager itself. If it never does, the first step says so.
    await waitFor(() => asked.every(asAsked), 15000, seen).catch(() => {});
    const [cleric, other, jobless, child] = asked.map(penned);
    const shown = entity => {
        const { profession, level } = villagerOf(entity);
        return `${profession[0].toUpperCase()}${profession.slice(1)} L${level}`;
    };
    const count = name => bot.inventory.items().filter(item => item.name === name).reduce((sum, item) => sum + item.count, 0);
    const said = () => bot.output.trim().split('\n').slice(-3).join(' / ');
    const withinTime = (promise, ms, what) => Promise.race([promise,
        delay(ms).then(() => { throw new Error(`${what} took more than ${ms / 1000} s. The bot said: ${said()}`); })]);

    await step('each villager\'s job, level and age are read from what the server sends', () => {
        for (const spot of asked) assert.ok(asAsked(spot), `not as asked: ${seen()}`);
        assert.equal(villagerOf(cleric).profession, 'cleric');
        // A Java server sends nothing about the job of a villager that has none.
        assert.deepEqual(villagerOf(jobless), { baby: false, profession: 'unemployed', level: 1 });
        return { read: asked.map(spot => villagerOf(penned(spot))) };
    });

    await step('!entities names each grown villager\'s job and marks the child as one that cannot trade', () => {
        const text = getCommand('!entities').perform({ name: NAME, bot });
        assert.match(text, /4 villager\(s\)/);
        assert.ok(text.includes(`id ${cleric.id} (${shown(cleric)})`), `the cleric is not listed as one: ${text}`);
        assert.ok(text.includes(`id ${other.id} (${shown(other)})`), `the second villager is not listed by its job: ${text}`);
        assert.ok(text.includes(`id ${jobless.id} (Unemployed L1)`), `the villager with no job is not listed as unemployed: ${text}`);
        assert.ok(text.includes(`id ${child.id} (baby, cannot trade)`), `the child is not listed as one: ${text}`);
        assert.doesNotMatch(text, /villager_v2/, 'villagers are listed as villagers, whatever the game calls them');
        return { text };
    });

    await step('a child is not traded with', async () => {
        bot.output = '';
        assert.equal(await withinTime(skills.showVillagerTrades(bot, child.id), 20000, 'showVillagerTrades on a child'), false);
        assert.match(bot.output, /baby villager/);
    });

    await step('a grown villager\'s trades are shown, once the bot has walked up to it', async () => {
        bot.output = '';
        assert.equal(await withinTime(skills.showVillagerTrades(bot, cleric.id), 40000, 'showVillagerTrades'), true, said());
        assert.match(bot.output, /Villager has \d+ available trades:\n1: \(0\/\d+\) /, said());
        const apart = bot.entity.position.distanceTo(cleric.position);
        assert.ok(apart < 4, `the bot ended ${apart.toFixed(1)} blocks from the cleric`);
    });

    await step('a trade is made, and its goods arrive', async () => {
        const window = await withinTime(bot.openVillager(cleric), 20000, 'opening the cleric\'s trades');
        const first = window.trades[0];
        window.close();
        await delay(500);
        await cmd(`give ${NAME} ${first.inputItem1.name} ${first.inputItem1.count}`);
        if (first.inputItem2) await cmd(`give ${NAME} ${first.inputItem2.name} ${first.inputItem2.count}`);
        await waitFor(() => count(first.inputItem1.name) >= first.inputItem1.count, 5000, () => `the bot was not given its ${first.inputItem1.name}`);
        const before = count(first.outputItem.name);
        bot.output = '';
        assert.equal(await withinTime(skills.tradeWithVillager(bot, cleric.id, 1, 1), 40000, 'tradeWithVillager'), true, said());
        await waitFor(() => count(first.outputItem.name) >= before + first.outputItem.count, 5000,
            () => `the bot holds ${bot.inventory.items().map(item => `${item.count} ${item.name}`).join(', ') || 'nothing'}; it said: ${said()}`);
        return { paid: `${first.inputItem1.count} ${first.inputItem1.name}`, got: `${first.outputItem.count} ${first.outputItem.name}` };
    });

    console.log(JSON.stringify(report.summary()));
    if (report.failed()) process.exitCode = 1;
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: report.passed() }));
    process.exitCode = 1;
} finally {
    try { bot?.quit?.(); } catch { /* the connection may be gone already */ }
    await stage.stop();
    // A Bedrock client keeps timers alive after it closes; nothing here is left to wait for.
    process.exit(process.exitCode ?? 0);
}
