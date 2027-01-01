// SPDX-License-Identifier: CC0-1.0
// Live scenarios for a bot that has to get through a night, or out of the place it spent one in (no model calls, free
// to run).
//   node tests/live/night_scenarios.js [--edition=java|bedrock] [--port=55957] [--only=<regex>] [--repeat=6] [--story] [--without]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it needs
// Docker (stage.js).
//
// The bot runs as an agent does, its modules set up in their order and its modes ticking, with no model behind it. What
// a model would call (`placeBlock`, `goToSurface`) a scene calls as an action of the bot's.
//
//   sealed in: the bot stands in a pit lined with someone's stone bricks on an andesite floor, closes the hole over its
//     head with dirt, and is told to go to the surface. It has to take its own dirt down again, and nothing of the
//     bricks. Dirt it placed for a player it opens too, and with `break_out` off it leaves it.
//   held in by others: in the same pit under a lid it placed for another bot, and in a closed hut of planks nobody has
//     said whose, it gets out through a few blocks and says which. Outside the hut, sent inside, it breaks nothing.
//   shelter: at night, `!shelter` in flat grass with nothing in the bag, against a hillside where the floor is someone's,
//     and on such a floor with blocks. The bot has to be shut in soon, keep whole with zombies outside, and open it and be
//     out in the morning. Told to walk somewhere, it opens it and goes.
//   stay: at night in a pocket with one side open, the bot closes that side before it stays.
//   a bed set up where its head has no room every way, and where it has none at all: which way it lies, and what is said.
//   going to bed: with no room right beside the bot for the bed it carries, in the evening, it goes to where there is some
//     and waits there. A bed walled off on the near side it walks round to, and from one the server refuses it says why.
//   a carried bed: put down, slept in, and back in the bag. One the bot had set up to stay comes along as well, and one
//     that somebody else set up doesn't.
//   a bed in the open on a night that is not skipped, as with somebody else up: it gets up again and shuts itself in. With
//     a second player in the world who is up, it says that it is them.
//   two beds: of its own and a nearer one of somebody else's the bot takes its own, and of two strangers' beds the one
//     with no villager living by it.
//   hurt and hungry with meat in the bag: shut in, and waiting to go to bed, the bot eats and its health comes back.
//   coming out in the morning: with zombies at the rim of its pit, or a witch on the lid, the bot ends up shut in and alive.
//   shelter by day: from a zombie, for a minute, and not with nothing about.
//   by itself: at nightfall with nobody to decide, and back from a death at night with nothing, with mobs coming up as they
//     do in any world: it has to be alive in the morning.
//   told after a death: the bot dies with things in its bag, by day of nothing in particular and at night of a zombie, and
//     in a world that keeps the bag. What it answers about its drops has to fit each.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { editionOf } from '../../src/agent/edition/index.js';
import { recorderOf } from '../../src/agent/memory/handle.js';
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
const WITHOUT = process.argv.includes('--without'); // no nights module, to count what a night at the spawn costs a bot then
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
        stuck_recovery: true, death_recovery: true, nights: true, narrate_behavior: false, chest_sorting: false, training: false,
        good_neighbor: { protect_builds: true, protect_chests: true, protect_animals: true, protect_players: true, protected_areas: [] } };
    setSettings(config);
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { MemoryBank } = await import('../../src/agent/memory_bank.js');
    const { ask, runTogether } = await import('../../src/agent/framework/index.js');
    const { MODULES } = await import('../../src/agent/modules.js');
    const { SAFE_PLACE } = await import('../../src/agent/nights/points.js');
    const { PROTECTOR } = await import('../../src/agent/neighbor/points.js');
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
    const WANTED = new Set(['tick_reflexes', 'world_memory', 'fair_play', 'routing', 'threat_reflexes', 'good_neighbor', 'stuck_recovery', 'death_recovery', 'nights']);
    if (WITHOUT) WANTED.delete('nights');
    const used = MODULES.filter(module => WANTED.has(module.name));
    assert.equal(used.length, WANTED.size, `the modules asked for are on the list: ${used.map(module => module.name)}`);
    const handles = runTogether(used, agent, { config, memoryDir: tempDir('night-memory-'), ordersDir: tempDir('night-orders-'), areasDir: tempDir('night-areas-'), dir: tempDir('night-deaths-') });
    const night = handles[used.findIndex(module => module.name === 'nights')] ?? null;
    const { getCommand } = await import('../../src/agent/commands/index.js');
    bot.on('idle', () => { bot.clearControlStates(); bot.pathfinder.stop(); bot.modes.unPauseAll(); });
    // What a death does to an agent's action (agent.js).
    bot.on('death', () => { agent.actions.cancelResume(); agent.actions.stop().catch(() => {}); });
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
    /** The cells of the beds that stand along the middle of a field, from x0 to x1. */
    const bedsAlong = (x0, x1) => cellsWhere(name => /(^|_)bed$/.test(name ?? ''), [x0, G, -5], [x1, G, 5]);
    /**
     * Waits until the bot, looking that way, knows every half of them. None under way can also mean that its look-around has not
     * begun, and which way a bed lies differs by who set it up and by edition: so it is the beds themselves that are asked for.
     */
    const comesToKnow = (x0, x1) => waitFor(() => bedsAlong(x0, x1).every(cell => recorderOf(agent)?.view.get(...cell.split(',').map(Number))) && !recorderOf(agent).busy,
        20000, () => `it looked at ${bedsAlong(x0, x1).join(' and ')} for 20 s and did not come to know the beds there: at ${spot()}, facing ${bot.entity.yaw.toFixed(1)}`);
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
        // Facing away from it, so that the bot has not seen it as it was before.
        await cmd(`tp ${NAME} ${x + 0.5} ${G + height} ${z + 12.5} 0 0`);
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

    await step('sealed in by dirt it placed for a player, the bot opens it and says so', async () => {
        const pit = await sealedPit({ step: false });
        await closeUp(pit.lids, 'Steve');
        const walk = await act('test:surface', () => skills.goToSurface(bot));
        assert.ok(bot.entity.position.y >= pit.y + 2.9, `it is out: at ${spot()}. It said: ${walk.message}`);
        assert.match(walk.message, /I broke what someone else had placed/);
        return { at: spot() };
    });
    await step('sealed in by dirt it placed for a player with break_out off, the bot leaves it and says it is shut in', async () => {
        const pit = await sealedPit({ step: false });
        await closeUp(pit.lids, 'Steve');
        const rules = ask(bot, PROTECTOR), allowed = rules.breaksOut;
        rules.breaksOut = () => false; // as the setting has it
        let walk;
        try { walk = await act('test:surface', () => skills.goToSurface(bot)); } finally { rules.breaksOut = allowed; }
        const [x, y, z] = pit.lids[0];
        assert.ok(/dirt|grass/.test(rawName(x, y, z)), `the lid stands. It said: ${walk.message}`);
        assert.match(walk.message, /shut in at/);
        return { said: walk.message.trim().split('\n').slice(-3) };
    });

    const { default: convoManager } = await import('../../src/agent/conversation.js');
    await step('held in under a lid it placed for another bot, the bot opens it and says so', async () => {
        convoManager.updateAgents([{ name: 'Juno' }]);
        try {
            const pit = await sealedPit({ step: false });
            await closeUp(pit.lids, 'Juno');
            const bricks = pit.bricks();
            const walk = await act('test:surface', () => skills.goToSurface(bot));
            assert.ok(bot.entity.position.y >= pit.y + 2.9, `it is out: at ${spot()}. It said: ${walk.message}`);
            assert.match(walk.message, /I broke what someone else had placed/);
            assert.ok(bricks - pit.bricks() <= 3, `it broke ${bricks - pit.bricks()} bricks`);
            return { at: spot(), bricks: bricks - pit.bricks() };
        } finally { convoManager.updateAgents([]); }
    });

    /** A closed hut of planks on flat grass, three by three inside, with the bot in it or outside. */
    async function closedHut({ inside }) {
        const x = 40 * (++next % 5), z = 0;
        await flatLand({ x, z });
        await cmd(`fill ${x - 2} ${G} ${z - 2} ${x + 2} ${G + 3} ${z + 2} oak_planks`);
        await cmd(`fill ${x - 1} ${G} ${z - 1} ${x + 1} ${G + 2} ${z + 1} air`);
        await cmd(`fill ${x - 2} ${G - 1} ${z - 2} ${x + 2} ${G - 1} ${z + 2} stone_bricks`);
        await cmd(`tp ${NAME} ${x + 0.5} ${G} ${z + (inside ? 0.5 : 7.5)} 180 0`);
        await delay(1500);
        await act('test:look', async () => { for (const pitch of [-0.8, 0.6]) for (let quarter = 0; quarter < 4; quarter++) { await bot.look(quarter * Math.PI / 2, pitch, true); await delay(150); } });
        return { x, z, planks: () => cellsWhere(name => name === 'oak_planks', [x - 2, G, z - 2], [x + 2, G + 3, z + 2]).length };
    }
    await step('held in by a hut somebody closed, the bot gets out through two or three planks and says so', async () => {
        const hut = await closedHut({ inside: true }), planks = hut.planks();
        const walk = await act('test:out', () => skills.goToPosition(bot, hut.x + 8, G, hut.z, 1));
        assert.ok(Math.abs(bot.entity.position.x - hut.x) > 3, `it is out: at ${spot()}. It said: ${walk.message}`);
        assert.match(walk.message, /I broke what someone else had placed/);
        const broke = planks - hut.planks();
        assert.ok(broke >= 1 && broke <= 3, `it broke ${broke} planks`);
        return { at: spot(), broke };
    });
    await step('sent into a closed hut from outside, the bot breaks nothing of it', async () => {
        const hut = await closedHut({ inside: false }), planks = hut.planks();
        const walk = await act('test:in', () => skills.goToPosition(bot, hut.x, G, hut.z, 0));
        assert.equal(hut.planks(), planks, `the hut stands. It said: ${walk.message}`);
        return { at: spot() };
    });

    // ---- Told after a death ----
    const SPAWN = { x: 0, z: 0 };
    /** The bot dies `away` from where it comes back ([x, z]), with a pickaxe and some dirt, and is asked about it. */
    async function dieAndAsk({ time, away, zombie = false, keep = false }) {
        await flatLand(SPAWN);
        await cmd(`setworldspawn ${SPAWN.x} ${G} ${SPAWN.z}`);
        await cmd(`gamerule ${stage.edition === 'java' ? 'keep_inventory' : 'keepinventory'} ${keep}`);
        await cmd(`time set ${time}`);
        await stage.healing(false);
        try {
            await cmd(`give ${NAME} iron_pickaxe 1`);
            await cmd(`give ${NAME} dirt 20`);
            const at = [SPAWN.x + away[0] + 0.5, G, SPAWN.z + away[1] + 0.5];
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
        const text = await dieAndAsk({ time: 'noon', away: [20, 0] });
        assert.match(text, /What you lost: 1 iron_pickaxe, 20 dirt\. It was dropped at 20, -60, 0 \(overworld\)/);
        assert.match(text, /Go back for it now, before anything else: it is \d+ blocks away, and lies there for 4 min \d+ s more/);
        return { text };
    });
    await step('told after a death at night by a zombie: not to go back', async () => {
        const text = await dieAndAsk({ time: 18000, away: [-24, 0], zombie: true });
        assert.match(text, /What you lost: 1 iron_pickaxe, \d+ dirt/);
        assert.match(text, /Do not go back for it: it is night, and the zombie that killed you is still there/);
        return { text };
    });
    await step('told after a death in a world that keeps the bag: nothing to go back for', async () => {
        const text = await dieAndAsk({ time: 'noon', away: [0, 30], keep: true });
        assert.match(text, /nothing to go back for: nothing was dropped/);
        return { text };
    });

    // ---- Shelter ----
    const JAVA = stage.edition === 'java';
    const daysPass = on => cmd(`gamerule ${JAVA ? 'advance_time' : 'dodaylightcycle'} ${on}`);
    const mobsSpawn = on => cmd(`gamerule ${JAVA ? 'spawn_mobs' : 'domobspawning'} ${on}`);
    const holds = () => skills.isSheltered(bot);
    const until = async (test, ms, what) => { await waitFor(test, ms, () => `${what()}. It is at ${spot()}, health ${bot.health}. It said: ${bot.output}`); };
    /** Runs one of the model's commands, as the model would: the promise is of its result. */
    const command = async name => { const said = await getCommand(name, agent).perform(agent); trace.note(`${name} said: ${said}`); return said; };
    /** Whole and fed again, whatever the last scene did to it. */
    async function wholeAgain() {
        await stage.healing(true);
        await stage.clearEffects(NAME);
        await stage.giveEffect(NAME, 'instant_health', 1, 5);
        await stage.giveEffect(NAME, 'saturation', 1, 20);
        await until(() => bot.health === 20 && bot.food === 20, 10000, () => `it is not whole again, with a hunger of ${bot.food}`);
    }
    /** The bot stands at the middle of a field, whole, at night, the clock held. */
    async function nightOn({ x, z = 0, floor = null, hill = false, time = 18000, items = [] }) {
        // Built with the bot elsewhere, so that it comes to the place as it is and has watched nobody build it.
        await agent.actions.stop();
        await stage.keepLoaded(x - 16, z - 16, x + 16, z + 16);
        await cmd(`clear ${NAME}`);
        if (floor) await cmd(`fill ${x - 16} ${G - 1} ${z - 16} ${x + 16} ${G - 1} ${z + 16} ${floor}`);
        if (hill) await cmd(`fill ${x + 2} ${G} ${z - 4} ${x + 7} ${G + 4} ${z + 4} dirt`);
        await stage.clearEntities();
        for (const item of items) await cmd(`give ${NAME} ${item}`);
        await cmd(`tp ${NAME} ${x + 0.5} ${G} ${z + 0.5} -90 0`);
        await stage.letGo();
        told.length = 0;
        bot.output = '';
        await wholeAgain();
        // A day first: what was decided of the last scene's night is not to count for this one's.
        await cmd('time set noon');
        await delay(2500);
        await cmd(`time set ${time}`);
        await delay(500);
    }
    /** The bot is shut in, two zombies come up beside it and don't get at it, and in the morning it is out again. */
    async function throughTheNight(kind, making) {
        const started = Date.now();
        await until(() => holds() && night.shelter.now?.closed, 45000, () => 'it is not shut in');
        const seconds = Number(((Date.now() - started) / 1000).toFixed(1));
        assert.equal(night.shelter.now.kind, kind);
        const inside = spot();
        await stage.summon('zombie', inside[0] + 4, G, inside[2] + 1);
        await stage.summon('zombie', inside[0] - 4, G, inside[2] - 1);
        await delay(12000);
        assert.ok(holds(), `it is still shut in, at ${spot()}: ${bot.output}`);
        assert.ok(bot.health >= 20, `nothing got at it: health ${bot.health}`);
        await stage.clearEntities();
        await cmd('time set 590');
        await daysPass(true);
        const result = await Promise.race([making, delay(60000).then(() => { throw new Error(`it is not out in the morning: at ${spot()}, ${bot.output}`); })]);
        await daysPass(false);
        await until(() => bot.entity.position.y >= G - 0.1, 5000, () => 'it did not climb out');
        return { seconds, inside, out: spot(), said: String(result).trim().split('\n').slice(-3) };
    }
    let field = 0;
    const nextField = () => 300 * ++field; // ground the bot has not seen yet, nor can from the last field
    await step('shelter in flat grass with nothing: a pit with a lid, whole until morning', async () => {
        await nightOn({ x: nextField() });
        return throughTheNight('pit', command('!shelter'));
    });
    await step('shelter in a hillside, where the floor is not to be dug', async () => {
        await nightOn({ x: nextField(), floor: 'stone_bricks', hill: true });
        return throughTheNight('hillside', command('!shelter'));
    });
    await step('shelter on a floor that is not to be dug: walls from the bag', async () => {
        await nightOn({ x: nextField(), floor: 'stone_bricks', items: ['dirt 12'] });
        return throughTheNight('walls', command('!shelter'));
    });
    await step('told to stay at night in a pocket with one side open: it closes that side first, and nothing gets in', async () => {
        const x = nextField();
        await nightOn({ x, floor: 'stone_bricks', items: ['dirt 10'] });
        // The hill comes up round it, with the pocket it stands in open to the west alone.
        await cmd(`fill ${x} ${G} -4 ${x + 7} ${G + 4} 4 dirt`);
        await cmd(`fill ${x} ${G} 0 ${x} ${G + 1} 0 air`);
        await cmd(`tp ${NAME} ${x + 0.5} ${G} 0.5 90 0`);
        await delay(1500);
        await until(() => night.view().open, 8000, () => 'an open side is not taken for open');
        const staying = getCommand('!stay', agent).perform(agent, -1, false);
        await until(holds, 15000, () => 'the side is not closed');
        await stage.summon('zombie', x - 3, G, 0);
        await delay(10000);
        assert.ok(holds() && bot.health >= 20, `nothing got at it: health ${bot.health}`);
        await stage.clearEntities();
        await agent.actions.stop();
        await staying;
        return { at: spot() };
    });
    await step('in the morning with creepers beside it: it looks out, shuts itself in again, and comes out once they are gone', async () => {
        const x = nextField();
        await nightOn({ x, floor: 'stone_bricks', items: ['dirt 12'] });
        const making = command('!shelter');
        await until(() => holds() && night.shelter.now?.closed, 45000, () => 'it is not shut in');
        assert.equal(night.shelter.now.kind, 'walls');
        const [bx, , bz] = spot();
        // One on each side, since which side it opens is its own choice. They make no sound: it has to look.
        for (const [dx, dz] of [[6, 0], [-6, 0], [0, 6], [0, -6]]) await stage.summonStill('creeper', bx + dx, G, bz + dz);
        let looks = 0;
        const dug = () => { looks++; };
        bot.on('diggingCompleted', dug);
        try {
            await cmd('time set 1000');
            await until(() => looks > 0, 30000, () => 'it never looked out');
            await delay(8000);
            assert.ok(holds(), `it is shut in again, at ${spot()}: ${bot.output}`);
            assert.equal(night.outside.near()?.name, 'creeper');
            await stage.clearEntities();
            const said = await Promise.race([making, delay(90000).then(() => { throw new Error(`it is still in there: ${bot.output}`); })]);
            assert.match(String(said), /It is morning, and you are out again/);
            assert.equal(holds(), false);
            return { looks, said: String(said).trim().split('\n').slice(-2) };
        } finally { bot.off('diggingCompleted', dug); }
    });
    // ---- Coming out of a pit ----
    /** Shut in its pit in flat grass, at night. Where the lid is: the ground's top layer. `hurt`: it goes in like that. */
    async function inItsPit({ hurt = 0 } = {}) {
        const x = nextField();
        await nightOn({ x });
        if (hurt) {
            await stage.healing(false);
            await stage.hurt(NAME, hurt);
            await until(() => bot.health <= 20 - hurt, 5000, () => 'it is not hurt');
        }
        const making = command('!shelter');
        await until(() => holds() && night.shelter.now?.closed, 45000, () => 'it is not shut in');
        assert.equal(night.shelter.now.kind, 'pit');
        const { inside } = night.shelter.now;
        return { making, lid: { x: inside.x, y: inside.y + 2, z: inside.z } };
    }
    const ends = (making, ms) => Promise.race([making, delay(ms).then(() => { throw new Error(`it is still in there: ${bot.output}`); })]);
    for (const hit of [false, true]) {
        await step(`in the morning, badly hurt, with zombies at the rim of its pit${hit ? ', and hit as it looks out' : ''}: the lid goes back on`, async () => {
            const { making, lid } = await inItsPit({ hurt: 14 });
            // One on either side, in the shade, so that the sun leaves them be. It is not to hear them: this is about what it sees.
            for (const side of [-1, 1]) {
                await cmd(`setblock ${lid.x + side} ${G + 2} ${lid.z} stone`);
                await stage.summonStill('zombie', lid.x + side + 0.5, G, lid.z + 0.5);
            }
            const { heard } = night.outside;
            night.outside.heard = () => {};
            let looks = 0, died = false, ran = 0;
            const dug = () => { looks++; if (hit && looks === 1) stage.hurt(NAME, 1).catch(() => {}); };
            const onDeath = () => { died = true; }, onReflex = ({ event }) => { if (event === 'decided') ran++; };
            bot.on('diggingCompleted', dug); bot.on('death', onDeath); bot.on('threat_reflex', onReflex);
            try {
                await cmd('time set 1000');
                await until(() => looks > 0, 45000, () => 'it never looked out');
                await delay(8000);
                assert.ok(!died && holds(), `it is shut in again, ${died ? 'dead' : 'alive'}, at ${spot()}, after ${ran} runs: ${bot.output}`);
                await stage.clearEntities();
                night.outside.forget();
                await until(() => !holds() && bot.entity.position.y >= G - 0.1, 60000, () => 'it did not come out');
                await ends(making, 5000);
                return { looks, ran, health: bot.health };
            } finally {
                night.outside.heard = heard;
                bot.off('diggingCompleted', dug); bot.off('death', onDeath); bot.off('threat_reflex', onReflex);
            }
        });
    }
    await step('in the morning with a witch on the lid: it hears her, and the lid stays shut until she is gone', async () => {
        const { making, lid } = await inItsPit();
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) await cmd(`setblock ${lid.x + dx} ${G} ${lid.z + dz} oak_fence`);
        await stage.summon('witch', lid.x + 0.5, G, lid.z + 0.5);
        const times = [], started = Date.now();
        const { heard } = night.outside;
        night.outside.heard = sound => { if (/witch/.test(sound.subject)) times.push([Math.round((Date.now() - started) / 1000), sound.text]); heard(sound); };
        try {
            await until(() => night.outside.near()?.name === 'witch', 60000, () => `it did not hear the witch: ${JSON.stringify(times)}`);
            await cmd('time set 1000');
            for (let i = 0; i < 40; i++) {
                assert.ok(holds() && bot.health >= 20, `after ${i} s in the morning it is ${holds() ? 'shut in' : 'open'}, health ${bot.health}. It heard ${JSON.stringify(times)}`);
                await delay(1000);
            }
            await stage.clearEntities();
            const said = await ends(making, 90000);
            assert.match(String(said), /It is morning, and you are out again/);
            return { times, said: String(said).trim().split('\n').slice(-2) };
        } finally { night.outside.heard = heard; }
    });
    /** The bot is hurt, and too hungry for its health to come back. */
    async function hurtAndHungry() {
        await stage.giveEffect(NAME, 'hunger', 60, 255);
        await until(() => bot.food <= 15, 40000, () => `it is at a hunger of ${bot.food}`);
        await stage.clearEffects(NAME);
        await stage.hurt(NAME, 6);
        await until(() => bot.health <= 15, 5000, () => 'it is not hurt');
        return { health: bot.health, food: bot.food };
    }
    const beef = () => bot.inventory.items().filter(item => item.name === 'beef').reduce((sum, item) => sum + item.count, 0);
    await step('shelter, hurt and hungry with meat in the bag: it eats in there, and comes out whole', async () => {
        await nightOn({ x: nextField(), items: ['beef 8'] });
        const before = await hurtAndHungry(), making = command('!shelter');
        await until(() => holds() && night.shelter.now?.closed, 45000, () => 'it is not shut in');
        await until(() => bot.health > 18, 120000, () => `its health is ${bot.health}, its hunger ${bot.food}, and it has ${beef()} beef`);
        const after = { health: bot.health, food: bot.food, beef: beef() };
        assert.ok(after.beef > 0 && after.beef < 8, `it has ${after.beef} of its 8 pieces`);
        await cmd('time set 1000');
        const said = await ends(making, 90000);
        return { before, after, said: String(said).trim().split('\n').slice(-3) };
    });
    await step('going to bed hurt and hungry with meat in the bag: it eats before it lies down', async () => {
        const x = nextField();
        await nightOn({ x, time: 14000, items: ['beef 3'] });
        await stage.bed(x + 2, G, 0);
        await bot.lookAt(new Vec3(x + 2.8, G, 0.8), true);
        await comesToKnow(x, x + 5);
        const before = await hurtAndHungry();
        await daysPass(true);
        try {
            const said = await ends(command('!goToBed'), 60000);
            assert.match(String(said), /woken up/);
            assert.ok(bot.food > before.food && beef() > 0, `hunger ${before.food} to ${bot.food}, and ${beef()} beef left: ${said}`);
            return { before, after: { health: bot.health, food: bot.food, beef: beef() } };
        } finally { await daysPass(false); await cmd(`fill ${x} ${G} -3 ${x + 5} ${G} 3 air`); }
    });
    await step('shelter, and told to go somewhere: it opens it and goes', async () => {
        const x = nextField();
        await nightOn({ x });
        const making = command('!shelter');
        await until(() => holds() && night.shelter.now?.closed, 45000, () => 'it is not shut in');
        await delay(2000);
        const walk = await act('test:walk', () => skills.goToPosition(bot, x + 0.5, G, 8.5, 1), 2);
        await making;
        assert.ok(bot.entity.position.distanceTo(new Vec3(x + 0.5, G, 8.5)) < 3, `it is where it was sent: at ${spot()}. It said: ${walk.message}`);
        return { at: spot() };
    });

    for (const [what, lay, places, states] of [
        ['with a wall behind the spot: it lies along the wall', x => cmd(`fill ${x + 3} ${G} -2 ${x + 3} ${G + 1} 2 stone`), true],
        ['facing a drop: its head lies over it', x => cmd(`fill ${x + 3} ${G - 2} -1 ${x + 4} ${G - 1} 1 air`), true, { facing: 'east' }],
        ['with no room for its head: it stays in the bag, and the answer says what is in the way', async x => {
            for (const [dx, dz] of [[3, 0], [2, 1], [2, -1]]) await cmd(`setblock ${x + dx} ${G} ${dz} stone`);
            await cmd(`setblock ${x + 1} ${G} 0 oak_planks`);
        }, false],
    ]) {
        if (states && !JAVA) continue; // Bedrock wants ground under both halves
        await step(`a bed set up ${what}`, async () => {
            const x = nextField(), item = JAVA ? 'red_bed' : 'bed';
            await nightOn({ x, time: 1000, items: [`${item} 1`] });
            await lay(x);
            await delay(1000);
            const { success, message } = await act('action:placeHere', () => skills.placeBlock(bot, item, x + 2, G, 0, 'bottom', false, states));
            await delay(600);
            const beds = cellsWhere(name => /(^|_)bed$/.test(name ?? ''), [x - 1, G - 2, -3], [x + 5, G + 1, 3]);
            const halves = [...message.matchAll(/\((-?\d+), (-?\d+), (-?\d+)\)/g)].map(([, ...cell]) => cell.join());
            if (places) {
                assert.equal(beds.length, 2, `it stands: ${success} ${message}`);
                assert.ok(beds.every(cell => halves.includes(cell)), `the answer says where both halves are, ${beds.join(' and ')}: ${message}`);
            } else {
                assert.deepEqual(beds, []);
                assert.match(message, /no room for its head\. In the way: .*stone at .*planks at/);
            }
            return { beds, said: message.trim().split('\n').slice(-3) };
        });
    }
    await step('a carried bed: put down, slept in, and picked up again', async () => {
        const x = nextField();
        await nightOn({ x, time: 14000, items: [JAVA ? 'red_bed 1' : 'bed 1'] });
        await daysPass(true);
        try {
            const said = await Promise.race([command('!goToBed'), delay(60000).then(() => { throw new Error(`it never woke: ${bot.output}`); })]);
            assert.match(String(said), /woken up/);
            const day = bot.time.timeOfDay;
            assert.ok(day < 12000 || day > 23000, `the night went by: ${day}`);
            assert.equal(bot.inventory.items().filter(item => /bed$/.test(item.name)).length, 1, `the bed is back in the bag: ${said}`);
            assert.deepEqual(cellsWhere(name => /(^|_)bed$/.test(name ?? ''), [x - 5, G, -5], [x + 5, G, 5]), [], 'and none stands');
            return { said: String(said).trim().split('\n').slice(-3) };
        } finally { await daysPass(false); }
    });

    await step('a carried bed on ground with no room beside the bot, asked for in the evening: it goes where there is some first', async () => {
        const x = nextField();
        await nightOn({ x, time: 12100, items: [JAVA ? 'red_bed 1' : 'bed 1'] });
        // Stones on every other cell, as on a broken slope: no two free cells in a row, and none level with each other.
        for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) if ((dx + dz) % 2) await cmd(`setblock ${x + dx} ${G} ${dz} stone`);
        await delay(500);
        let lay = null;
        const lies = () => { lay = bot.entity.position.clone(); };
        bot.once('sleep', lies);
        const sleeping = command('!goToBed');
        try {
            // At its place while there is light left, and then it waits.
            await until(() => bot.entity.position.distanceTo(new Vec3(x + 0.5, G, 0.5)) > 2, 20000, () => 'it did not go to where the bed fits');
            const at = spot();
            await daysPass(true);
            const said = await Promise.race([sleeping, delay(60000).then(() => { throw new Error(`it never woke: ${bot.output}`); })]);
            assert.match(String(said), /woken up/);
            assert.ok(lay && Math.max(Math.abs(lay.x - x - 0.5), Math.abs(lay.z - 0.5)) > 3, `it lay at ${lay}: ${said}`);
            assert.equal(bot.inventory.items().filter(item => /bed$/.test(item.name)).length, 1, `the bed is back in the bag: ${said}`);
            return { waitedAt: at, said: String(said).trim().split('\n').slice(-5) };
        } finally { bot.removeListener('sleep', lies); await daysPass(false); }
    });
    await step('a bed with a zombie in the ground close by: it says in the server\'s words why it can\'t sleep', async () => {
        const x = nextField();
        await nightOn({ x, time: 14000 });
        await stage.bed(x + 2, G, 0);
        await bot.lookAt(new Vec3(x + 2.8, G, 0.8), true);
        await comesToKnow(x, x + 5);
        await cmd(`fill ${x + 5} ${G - 3} 0 ${x + 5} ${G - 2} 0 air`);
        await stage.summonStill('zombie', x + 5.5, G - 3, 0.5);
        await delay(1000);
        try {
            const said = String(await command('!goToBed'));
            assert.match(said, /You could not sleep: [^(]*monsters nearby/);
            return { said: said.trim().split('\n').slice(-2) };
        } finally {
            await stage.clearEntities();
            await cmd(`fill ${x} ${G} -3 ${x + 5} ${G} 3 air`);
        }
    });
    await step('a bed walled off on the near side: it walks round to where it sees it, and sleeps', async () => {
        const x = nextField();
        await nightOn({ x, time: 14000 });
        await stage.bed(x + 3, G, 0);
        await bot.lookAt(new Vec3(x + 3.8, G, 0.8), true);
        await comesToKnow(x, x + 5);
        await bot.look(Math.PI / 2, 0, true);
        await cmd(`fill ${x + 2} ${G} -2 ${x + 2} ${G + 1} 3 cobblestone`);
        await delay(1000);
        await daysPass(true);
        try {
            const said = await Promise.race([command('!goToBed'), delay(60000).then(() => { throw new Error(`it never woke: ${bot.output}`); })]);
            assert.match(String(said), /woken up/);
            assert.equal(cellsWhere(name => name === 'cobblestone', [x + 2, G, -2], [x + 2, G + 1, 3]).length, 12, 'the wall stands');
            return { said: String(said).trim().split('\n').slice(-3) };
        } finally { await daysPass(false); await cmd(`fill ${x} ${G} -3 ${x + 5} ${G + 1} 3 air`); }
    });

    for (const own of [true, false]) {
        await step(`a bed ${own ? 'it set up itself comes along' : 'somebody else set up stays'} after the night`, async () => {
            const x = nextField(), item = JAVA ? 'red_bed' : 'bed';
            await nightOn({ x, time: 14000, items: own ? [`${item} 1`] : [] });
            const beds = () => cellsWhere(name => /(^|_)bed$/.test(name ?? ''), [x - 5, G, -5], [x + 5, G, 5]);
            if (own) {
                agent.taskAgent = { is_running: true, source: 'system' };
                try { await act('action:placeHere', () => skills.placeBlock(bot, item, x + 2, G, 0, 'bottom')); } finally { agent.taskAgent = null; }
            } else await stage.bed(x + 2, G, 0);
            await delay(1000);
            assert.equal(beds().length, 2, `the bed is set up: ${bot.output}`);
            // The bot comes by, and looks away again: from here on it knows the bed from memory.
            await bot.lookAt(new Vec3(x + 2.8, G, 0.8), true);
            // A look-around takes a few seconds on a busy machine, and what it has not come to when the bot turns away is not known.
            await comesToKnow(x - 5, x + 5);
            await bot.look(Math.PI / 2, 0, true);
            await delay(500);
            // Which half, and in what state: a bed is slept in at its head.
            const known = z => { const at = recorderOf(agent)?.view.get(x + 2, G, z); return at ? `${at.name} ${JSON.stringify(at.state)}` : 'nothing'; };
            const knew = `${known(0)} and ${known(1)}, look-around ${recorderOf(agent)?.busy ? 'under way' : 'over'}, facing ${bot.entity.yaw.toFixed(1)}`;
            await daysPass(true);
            try {
                const said = await Promise.race([command('!goToBed'), delay(60000).then(() => { throw new Error(`it never woke: ${bot.output}`); })]);
                assert.match(String(said), /woken up/, `${String(said).trim()} It knew of ${knew}`);
                assert.deepEqual([beds().length, bot.inventory.items().filter(each => /bed$/.test(each.name)).length], own ? [0, 1] : [2, 0], `where the bed is: ${said}`);
                return { said: String(said).trim().split('\n').slice(-3), knew };
            } finally {
                await daysPass(false);
                await cmd(`fill ${x} ${G} -3 ${x + 5} ${G} 3 air`); // or the bot comes back here from its next death
            }
        });
    }
    await step('a bed in the open on a night that is not skipped: it gets up again and shuts itself in', async () => {
        const x = nextField();
        await nightOn({ x, time: 14000 });
        await stage.bed(x + 2, G, 0);
        await bot.lookAt(new Vec3(x + 2.8, G, 0.8), true);
        await comesToKnow(x, x + 5);
        const never = percent => cmd(`gamerule ${JAVA ? 'players_sleeping_percentage' : 'playerssleepingpercentage'} ${percent}`);
        await never(101); // as with somebody else up
        try {
            const night = command('!goToBed');
            await until(() => bot.isSleeping, 20000, () => 'it did not lie down');
            await until(() => !bot.isSleeping, 60000, () => 'it lies there still');
            await until(() => holds(), 45000, () => 'it is not shut in');
            await cmd('time set 1000');
            const said = await Promise.race([night, delay(60000).then(() => { throw new Error(`it never came out: ${bot.output}`); })]);
            assert.match(String(said), /The night was not skipped/);
            return { said: String(said).trim().split('\n').slice(-4) };
        } finally {
            await never(100);
            await cmd(`fill ${x} ${G} -3 ${x + 5} ${G} 3 air`); // or the bot comes back here from its next death
        }
    });
    for (const own of [true, false]) {
        await step(own ? 'two beds: its own, though the other is nearer' : 'two beds: not the nearer one, which a villager lives by', async () => {
            const x = nextField(), item = JAVA ? 'red_bed' : 'bed';
            const near = x + 2, far = own ? x + 5 : x + 22;
            await nightOn({ x, time: 14000, items: own ? [`${item} 1`] : [] });
            if (own) {
                agent.taskAgent = { is_running: true, source: 'system' };
                try { await act('action:placeHere', () => skills.placeBlock(bot, item, far, G, 0, 'bottom')); } finally { agent.taskAgent = null; }
            } else {
                await stage.bed(far, G, 0);
                // Penned in, so that it stays by the near bed on either edition, and out of it.
                await cmd(`fill ${x - 3} ${G} -1 ${x - 1} ${G} 1 oak_fence`);
                await cmd(`setblock ${x - 2} ${G} 0 air`);
                await stage.summonVillager(x - 1.5, G, 0.5, { job: 'unemployed' });
            }
            await stage.bed(near, G, 0);
            const beds = at => cellsWhere(name => /(^|_)bed$/.test(name ?? ''), [at - 1, G, -2], [at + 1, G, 2]).length;
            // It looks about where it stands, so that it has seen both beds, and who is there.
            for (const yaw of [-Math.PI / 2, Math.PI, Math.PI / 2, 0]) { await bot.look(yaw, -0.15, true); await (yaw === -Math.PI / 2 ? comesToKnow(x, far + 1) : delay(1000)); }
            assert.deepEqual([beds(near), beds(far)], [2, 2], `both beds are set up: ${bot.output}`);
            let lay = null;
            const lies = () => { lay = bot.entity.position.clone(); };
            bot.once('sleep', lies);
            await daysPass(true);
            try {
                const said = await Promise.race([command('!goToBed'), delay(60000).then(() => { throw new Error(`it never woke: ${bot.output}`); })]);
                assert.match(String(said), /woken up/);
                assert.ok(lay && Math.abs(lay.x - far) < 2, `it slept at ${lay}, and its bed is at ${far}: ${said}`);
                assert.deepEqual([beds(near), beds(far)], own ? [2, 0] : [2, 2], 'its own comes along, and somebody else\'s stays');
                return { lay: [lay.x, lay.z].map(n => Number(n.toFixed(1))), near, far };
            } finally {
                bot.removeListener('sleep', lies);
                await daysPass(false);
                await cmd(`fill ${x - 3} ${G} -3 ${far + 1} ${G} 3 air`); // or the bot comes back here from its next death
            }
        });
    }
    await step('shelter by day: not with nothing about, and from a zombie for a minute', async () => {
        const x = nextField();
        await nightOn({ x, time: 'noon' });
        const about = JSON.stringify({ known: night.outside.near(), inView: night.facts().hostiles });
        assert.match(String(await command('!shelter')), /no hostile mob is near/, `it took something for a hostile mob: ${about}`);
        await stage.summonStill('zombie', x + 12, G, 0);
        const summoned = Date.now();
        await bot.lookAt(new Vec3(x + 12, G + 1, 0), true);
        await until(() => night.facts().hostiles.length, 15000, () => `it does not see the zombie: ${JSON.stringify(Object.values(bot.entities).map(({ name, position }) => `${name} ${position}`))}`);
        const started = Date.now();
        const said = await Promise.race([command('!shelter'), delay(150000).then(() => { throw new Error(`it is still in there: ${bot.output}`); })]);
        assert.match(String(said), /shut yourself in.*You hid for 1 min/s);
        await until(() => bot.entity.position.y >= G - 0.1, 5000, () => 'it did not climb out');
        return { seenAfterMs: started - summoned, seconds: Math.round((Date.now() - started) / 1000), said: String(said).trim().split('\n').slice(-3) };
    });

    await step('with no model to decide, by day: it shuts itself in and stays, whatever lies outside, until it may come out', async () => {
        await nightOn({ x: nextField(), time: 'noon' });
        const place = ask(agent, SAFE_PLACE);
        assert.equal(place.needed(), true);
        assert.equal(place.safe(), false, 'out in the open');
        place.go();
        await until(() => holds(), 60000, () => `it did not shut itself in: ${bot.output}`);
        const inside = spot();
        for (let i = 0; i < 45; i++) {
            assert.equal(place.safe(), true, `it came out by itself after ${i} seconds, to ${spot()}`);
            await delay(1000);
        }
        place.over();
        await until(() => bot.entity.position.y >= G - 0.1 && !holds(), 40000, () => 'it did not come out again');
        return { inside, out: spot() };
    });

    await step('shelter by day with nothing about, badly hurt: it goes in, and comes out better', async () => {
        await nightOn({ x: nextField(), time: 'noon' });
        await stage.healing(false); // well fed, it would be past the worst before it has looked about
        await stage.hurt(NAME, 12);
        await until(() => bot.health <= 10, 5000, () => 'it is not hurt');
        const before = bot.health, making = command('!shelter');
        await until(() => holds(), 45000, () => 'it is not shut in');
        await stage.healing(true);
        const said = await ends(making, 260000);
        assert.match(String(said), /shut yourself in.*You hid for/s);
        const after = bot.health;
        assert.ok(after > before, `its health came back: from ${before} to ${after}`);
        return { before, after, said: String(said).trim().split('\n').slice(-2) };
    });

    // ---- By itself ----
    await step('by itself: at nightfall in the open, with nobody to decide, it shuts itself in', async () => {
        await nightOn({ x: nextField(), time: 12600 });
        await until(() => holds(), 75000, () => `it did nothing about the night, which it saw as ${JSON.stringify(night.view())}`);
        const inside = spot();
        await cmd('time set 1000');
        await until(() => bot.entity.position.y >= G - 0.1, 30000, () => 'it did not come out in the morning');
        return { inside, out: spot() };
    });
    await step('by itself: back from a death at night with nothing, it lives to the morning', async () => {
        await flatLand({ x: 0, z: 0 });
        await cmd(`setworldspawn 0 ${G} 0`);
        await cmd('time set 18000');
        await daysPass(true);
        await cmd('difficulty normal');
        let deaths = 0;
        const onDeath = () => { deaths++; };
        bot.on('death', onDeath);
        try {
            await cmd(`tp ${NAME} 20.5 ${G} 0.5`);
            await mobsSpawn(true);
            await delay(25000); // the mobs of the night come up
            const before = deaths;
            await cmd(`kill ${NAME}`);
            await until(() => deaths > before && bot.health > 0, 15000, () => 'it did not come back');
            const started = Date.now();
            if (WITHOUT) { await delay(150000); return { deaths: deaths - before - 1, seconds: 150 }; }
            // Shut in for good: a mob that dropped in with it can still be the end of that.
            let since = null;
            await until(() => { since = holds() ? since ?? Date.now() : null; return since !== null && Date.now() - since > 4000; }, 150000, () => 'it is not shut in');
            const seconds = Number(((since - started) / 1000).toFixed(1)), inside = spot(), dead = deaths - before - 1;
            await delay(60000);
            assert.equal(deaths - before - 1, dead, `it died in its shelter: ${bot.output}`);
            await stage.clearEntities();
            await mobsSpawn(false);
            await cmd('time set 23900');
            await until(() => bot.time.timeOfDay < 12000, 20000, () => 'morning never came');
            await until(() => bot.entity.position.y >= G - 0.1 && !holds(), 90000, () => 'it did not come out in the morning');
            // Where a world is thick with mobs a bare-handed bot can lose a life or two on its way to safety.
            assert.ok(dead <= 3, `it died ${dead} times more before it was safe`);
            return { deaths: dead, seconds, inside };
        } finally {
            bot.off('death', onDeath);
            await mobsSpawn(false);
            await daysPass(false);
            await cmd('difficulty easy');
            await cmd('time set noon');
            await stage.clearEntities();
        }
    });

    // The scene with a second player comes last: joining makes the second bot the one the game data is read from.
    await step('a night with somebody else up: it says who is not in bed', async () => {
        const x = nextField(), FRIEND = 'Tess', heard = [];
        const friend = initBot(FRIEND);
        friend.on('error', error => console.error('Second bot error:', error.message));
        let over = null;
        try {
            await stage.join(friend);
            over = editionOf(bot.registry).onSleepers(bot, count => heard.push(count));
            await nightOn({ x, time: 14000 });
            await cmd(`tp ${FRIEND} ${x - 12.5} ${G} 0.5`);
            await stage.bed(x + 2, G, 0);
            await bot.lookAt(new Vec3(x + 2.8, G, 0.8), true);
            await comesToKnow(x, x + 5);
            const night = command('!goToBed');
            await until(() => bot.isSleeping, 20000, () => 'it did not lie down');
            await until(() => holds(), 90000, () => 'it did not get up and shut itself in');
            await cmd('time set 1000');
            const said = await Promise.race([night, delay(60000).then(() => { throw new Error(`it never came out: ${bot.output}`); })]);
            assert.match(String(said), /The night was not skipped: that takes everybody in the world lying in a bed\. Not in bed: Tess\./);
            assert.ok(heard.some(({ asleep, of }) => asleep === 1 && of === 2), `the game's own count: ${JSON.stringify(heard)}`);
            return { heard, said: String(said).trim().split('\n').slice(-4) };
        } finally {
            over?.();
            friend.quit();
            await cmd(`fill ${x} ${G} -3 ${x + 5} ${G} 3 air`);
        }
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
