// SPDX-License-Identifier: CC0-1.0
// Live scenarios for a bot that has to get through a night, or out of the place it spent one in (no model calls, free
// to run).
//   node tests/live/night_scenarios.js [--edition=java|bedrock] [--port=55957] [--only=<regex>] [--repeat=6] [--story]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it needs
// Docker (stage.js).
//
// The bot runs as an agent does, its modules set up in their order and its modes ticking, with no model behind it. What
// a model would call (`placeBlock`, `goToSurface`) a scene calls as an action of the bot's.
//
//   sealed in: the bot stands in a pit lined with someone's stone bricks on an andesite floor, closes the hole over its
//     head with dirt, and is told to go to the surface. It has to take its own dirt down again, and nothing of the
//     bricks; dirt it placed for a player it leaves.
//   told after a death: the bot dies with things in its bag, by day of nothing in particular and at night of a zombie, and
//     in a world that keeps the bag. What it answers about its drops has to fit each.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { traceOf } from './trace.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { tempDir } from '../helpers/temp_dir.js';
import { handling } from '../helpers/turn.js';
import { repeated } from '../helpers/step_repeat.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const port = Number(arg('port') || 55957);
const ONLY = arg('only');
const STORY = process.argv.includes('--story');
const NAME = 'Nightowl';
const G = GROUND_Y;
const results = [];
// Every scene runs, and the failures are listed at the end: each one is its own question.
const step = async (name, fn) => {
    if (ONLY && !new RegExp(ONLY).test(name)) return;
    const started = Date.now();
    let result;
    try {
        const details = await repeated(fn, { trace });
        result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
    } catch (error) {
        result = { name, status: 'failed', durationMs: Date.now() - started, ...(error.tries ? { tries: error.tries } : {}), error: error.message };
    }
    results.push(result);
    console.log(JSON.stringify(result));
    if (STORY && result.status === 'passed') console.log(trace.text());
};

const defaultModes = JSON.parse(readFileSync('profiles/defaults/_default.json', 'utf8')).modes;
const stage = await openStage({ port });
let bot, trace, running = true;
try {
    const config = { ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true, threat_reflexes: true,
        stuck_recovery: true, death_recovery: true, narrate_behavior: false, chest_sorting: false, training: false,
        good_neighbor: { protect_builds: true, protect_chests: true, protect_animals: true, protect_players: true, protected_areas: [] } };
    setSettings(config);
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { MemoryBank } = await import('../../src/agent/memory_bank.js');
    const { ask, runTogether } = await import('../../src/agent/framework/index.js');
    const { MODULES } = await import('../../src/agent/modules.js');
    const { AFTER_DEATH } = await import('../../src/agent/agents/points.js');
    const skills = await import('../../src/agent/library/skills.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    trace = traceOf(bot);
    const cmd = stage.cmd;

    const told = []; // what the model would have been told
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [],
        prompter: { profile: {}, getInitModes: () => defaultModes },
        openChat: () => {}, handleMessage: handling((source, text) => { told.push(text); trace.note(`told: ${text}`); }),
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
        memory_bank: new MemoryBank(),
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    const WANTED = new Set(['tick_reflexes', 'world_memory', 'fair_play', 'routing', 'threat_reflexes', 'good_neighbor', 'stuck_recovery', 'death_recovery']);
    const used = MODULES.filter(module => WANTED.has(module.name));
    assert.equal(used.length, WANTED.size, `the modules asked for are on the list: ${used.map(module => module.name)}`);
    runTogether(used, agent, { config, memoryDir: tempDir('night-memory-'), ordersDir: tempDir('night-orders-'), areasDir: tempDir('night-areas-'), dir: tempDir('night-deaths-') });
    bot.on('idle', () => { bot.clearControlStates(); bot.pathfinder.stop(); bot.modes.unPauseAll(); });
    // The agent's update loop: a round of the modes every 300 ms.
    (async () => {
        while (running) {
            const started = Date.now();
            try { await bot.modes.update(); } catch (error) { console.error('mode update failed:', error); }
            await delay(Math.max(0, 300 - (Date.now() - started)));
        }
    })().catch(error => console.error('the update loop stopped:', error));

    const act = (label, fn, timeout = 4) => agent.actions.runAction(label, fn, { timeout });
    const rawName = (x, y, z) => bot.blockAt(new Vec3(x, y, z))?.name; // the test may peek; the bot may not
    /** The blocks of a box whose name `test` accepts, as x,y,z. */
    const cellsWhere = (test, [x0, y0, z0], [x1, y1, z1]) => {
        const found = [];
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) if (test(rawName(x, y, z))) found.push(`${x},${y},${z}`);
        return found;
    };
    const spot = () => { const p = bot.entity.position; return [p.x, p.y, p.z].map(n => Number(n.toFixed(1))); };

    await stage.noSpawning();
    await stage.freezeDay();
    await cmd('weather clear 1000000');
    await cmd('difficulty easy');
    await stage.clearEntities();

    /** The land as the world makes it, flat grass, with the bot on it at noon, holding nothing. */
    async function flatLand({ x = 0, z = 0, height = 0 } = {}) {
        await agent.actions.stop();
        bot.pathfinder.setGoal(null);
        await cmd(`gamemode survival ${NAME}`);
        await cmd(`tp ${NAME} ${x + 0.5} ${G + height} ${z + 12.5} 180 0`);
        await delay(1500);
        await cmd(`fill ${x - 12} ${G} ${z - 12} ${x + 12} ${G + 8} ${z + 12} air`);
        await cmd(`fill ${x - 12} ${G - 3} ${z - 12} ${x + 12} ${G - 2} ${z + 12} dirt`);
        await cmd(`fill ${x - 12} ${G - 1} ${z - 12} ${x + 12} ${G - 1} ${z + 12} grass_block`);
        if (height) {
            await cmd(`fill ${x - 8} ${G - 1} ${z - 8} ${x + 8} ${G + height - 2} ${z + 8} dirt`);
            await cmd(`fill ${x - 8} ${G + height - 1} ${z - 8} ${x + 8} ${G + height - 1} ${z + 8} grass_block`);
        }
        await stage.clearEntities();
        await cmd(`clear ${NAME}`);
        await delay(800);
        told.length = 0;
        bot.output = '';
    }

    // ---- Sealed in ----
    // The ground is raised two blocks, so the pit has a floor of its own over the world's bedrock. Its top row is grass,
    // the rest of its walls stone bricks. `step`: a second cell beside it, a block higher, as a pit dug by steps has.
    let next = 0;
    async function sealedPit({ step: wide }) {
        const x = 40 * (++next % 5), z = 0, y = G - 1; // where its feet are
        await flatLand({ x, z, height: 2 });
        await cmd(`fill ${x - 2} ${y - 1} ${z - 2} ${x + 3} ${y + 1} ${z + 2} stone_bricks`);
        await cmd(`setblock ${x} ${y - 1} ${z} andesite`);
        await cmd(`fill ${x} ${y} ${z} ${x} ${y + 2} ${z} air`);
        if (wide) await cmd(`fill ${x + 1} ${y + 1} ${z} ${x + 1} ${y + 2} ${z} air`);
        await cmd(`give ${NAME} dirt 6`);
        await cmd(`tp ${NAME} ${x + 0.5} ${y} ${z + 0.5} -90 0`);
        await waitFor(() => bot.entity.position.distanceTo(new Vec3(x + 0.5, y, z + 0.5)) < 0.6, 10000, () => `the bot is at ${bot.entity.position}`);
        await delay(1500);
        const lids = [...(wide ? [[x + 1, y + 2, z]] : []), [x, y + 2, z]];
        return { x, y, z, lids, bricks: () => cellsWhere(name => name === 'stone_bricks', [x - 2, y - 1, z - 2], [x + 3, y + 1, z + 2]).length };
    }
    const closeUp = async (lids, source) => {
        agent.taskAgent = { is_running: true, source };
        try {
            const made = await act('test:closeUp', async () => {
                // It looks up at the hole's rim first, all round, as a player about to close it does.
                for (let quarter = 0; quarter < 4; quarter++) await bot.look(quarter * Math.PI / 2, 1.1, true);
                for (const [x, y, z] of lids) await skills.placeBlock(bot, 'dirt', x, y, z, 'side');
            });
            await delay(600);
            for (const [x, y, z] of lids) assert.ok(/dirt|grass/.test(rawName(x, y, z)), `the hole at ${x}, ${y}, ${z} is closed: ${made.message}`);
        } finally { agent.taskAgent = null; }
    };

    for (const wide of [false, true]) {
        await step(`sealed in by its own dirt, ${wide ? 'in a pit with a step' : 'in a pit one cell wide'}, the bot goes to the surface`, async () => {
            const pit = await sealedPit({ step: wide });
            await closeUp(pit.lids, 'system');
            const bricks = pit.bricks(), started = Date.now();
            const walk = await act('test:surface', () => skills.goToSurface(bot));
            const seconds = Number(((Date.now() - started) / 1000).toFixed(1));
            assert.ok(bot.entity.position.y >= pit.y + 2.9, `it is out: at ${spot()}. It said: ${walk.message}`);
            assert.equal(pit.bricks(), bricks, 'the bricks stand');
            return { seconds, at: spot() };
        });
    }

    await step('sealed in by dirt it placed for a player, the bot leaves it and says it is shut in', async () => {
        const pit = await sealedPit({ step: false });
        await closeUp(pit.lids, 'Steve');
        const walk = await act('test:surface', () => skills.goToSurface(bot));
        const [x, y, z] = pit.lids[0];
        assert.ok(/dirt|grass/.test(rawName(x, y, z)), `the lid stands. It said: ${walk.message}`);
        assert.match(walk.message, /shut in at/);
        return { said: walk.message.trim().split('\n').slice(-3) };
    });

    // ---- Told after a death ----
    const SPAWN = { x: 0, z: 0 };
    /** The bot dies 20 blocks from where it comes back, with a pickaxe and some dirt, and is asked about it. */
    async function dieAndAsk({ time, zombie = false, keep = false }) {
        await flatLand(SPAWN);
        await cmd(`setworldspawn ${SPAWN.x} ${G} ${SPAWN.z}`);
        await cmd(`gamerule ${stage.edition === 'java' ? 'keep_inventory' : 'keepinventory'} ${keep}`);
        await cmd(`time set ${time}`);
        await stage.healing(false);
        try {
            await cmd(`give ${NAME} iron_pickaxe 1`);
            await cmd(`give ${NAME} dirt 20`);
            const at = [SPAWN.x + 20.5, G, SPAWN.z + 0.5];
            await cmd(`tp ${NAME} ${at.join(' ')} 90 0`);
            if (zombie) await stage.summonStill('zombie', at[0] + 5, G, at[2]);
            await waitFor(() => bot.inventory.items().length === 2, 10000, () => `the bot holds ${bot.inventory.items().map(item => item.name)}`);
            await delay(1000);
            const back = new Promise(resolve => { bot.once('death', () => bot.once('spawn', resolve)); });
            // For half a second after a hit, a Java player takes no lesser one.
            if (zombie) { await stage.hurt(NAME, 19); await delay(1000); await stage.hitBy(NAME, 'zombie'); } else await stage.hurt(NAME, 100);
            await Promise.race([back, delay(20000).then(() => { throw new Error('the bot did not die and come back'); })]);
            await delay(5000);
            const text = await ask(bot, AFTER_DEATH)({ notes: [], times: 1, cut: null });
            trace.note(`told ${text}`);
            assert.ok(text, 'it says something of the death');
            return text;
        } finally {
            await cmd(`gamerule ${stage.edition === 'java' ? 'keep_inventory' : 'keepinventory'} false`);
            await stage.healing(true);
            await cmd('time set noon');
            await stage.clearEntities();
        }
    }
    await step('told after a death by day: what was lost and where, and to go back for it', async () => {
        const text = await dieAndAsk({ time: 'noon' });
        assert.match(text, /What you lost: 1 iron_pickaxe, 20 dirt\. It was dropped at 20, -60, 0 \(overworld\)/);
        assert.match(text, /Go back for it now, before anything else: it is \d+ blocks away, and lies there for 4 min \d+ s more/);
        return { text };
    });
    await step('told after a death at night by a zombie: not to go back', async () => {
        const text = await dieAndAsk({ time: 18000, zombie: true });
        assert.match(text, /What you lost: 1 iron_pickaxe, 20 dirt/);
        assert.match(text, /Do not go back for it: it is night, and the zombie that killed you is still there/);
        return { text };
    });
    await step('told after a death in a world that keeps the bag: nothing to go back for', async () => {
        const text = await dieAndAsk({ time: 'noon', keep: true });
        assert.match(text, /nothing to go back for: nothing was dropped/);
        return { text };
    });
} catch (error) {
    console.error(error);
    results.push({ name: 'setup', status: 'failed', error: error.message });
} finally {
    running = false;
    const failed = results.filter(result => result.status === 'failed');
    console.log(JSON.stringify({ status: failed.length ? 'failed' : 'passed', steps: results.length, failed: failed.map(result => `${result.name}: ${result.error}`) }));
    bot?.quit?.();
    await delay(500);
    await stage.stop();
    process.exit(failed.length ? 1 : 0);
}
