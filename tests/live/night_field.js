// SPDX-License-Identifier: CC0-1.0
// Where the scripts about nights are played (night_scenarios.js, bed_scenarios.js, bedtime_scenarios.js): a server whose
// clock is held, and a bot that runs as an agent does, its modules set up in their order and its modes ticking, with no model
// behind it. What a model would call (`placeBlock`, `goToSurface`) a scene calls as an action of the bot's.
//
//   await playNights(async ({ step, nightOn, command, bot }) => {
//       await step('shelter in flat grass', async () => { await nightOn({ x: 300 }); ... });
//   });
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { recorderOf } from '../../src/agent/memory/handle.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { traceOf } from './trace.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { tempDir } from '../helpers/temp_dir.js';
import { handling } from '../helpers/turn.js';
import { repeated } from '../helpers/step_repeat.js';

export const NAME = 'Nightowl', FRIEND = 'Tess', G = GROUND_Y;
const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);

/**
 * Plays scenes, and ends the process with how they went.
 * @param {(field: object) => Promise<void>} scenes - makes its steps, with what the field offers (see the end of this function)
 * @param {{without?: string[]}} [options] - modules the agent goes without
 */
export async function playNights(scenes, { without = [] } = {}) {
    const only = arg('only'), story = process.argv.includes('--story');
    const results = [];
    // Every scene runs, and the failures are listed at the end: each one is its own question.
    const step = async (name, fn) => {
        if (only && !new RegExp(only).test(name)) return;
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
        if (story && result.status === 'passed') console.log(trace.text());
    };

    const defaultModes = JSON.parse(readFileSync('profiles/defaults/_default.json', 'utf8')).modes;
    const stage = await openStage({ port: Number(arg('port') || 55957) });
    let bot, trace, running = true;
    try {
        const config = { ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true, threat_reflexes: true,
            stuck_recovery: true, death_recovery: true, nights: true, sleep_by_itself: false, narrate_behavior: false, chest_sorting: false, training: false,
            good_neighbor: { protect_builds: true, protect_chests: true, protect_animals: true, protect_players: true, protected_areas: [] } };
        setSettings(config);
        const { initBot } = await import('../../src/utils/mcdata.js');
        const { ActionManager } = await import('../../src/agent/action_manager.js');
        const { initModes } = await import('../../src/agent/modes.js');
        const { MemoryBank } = await import('../../src/agent/memory_bank.js');
        const { ask, run, runTogether } = await import('../../src/agent/framework/index.js');
        const { SITUATION } = await import('../../src/models/points.js');
        const { MODULES } = await import('../../src/agent/modules.js');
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
        const WANTED = new Set(['tick_reflexes', 'world_memory', 'fair_play', 'routing', 'threat_reflexes', 'good_neighbor', 'stuck_recovery', 'death_recovery', 'nights'].filter(name => !without.includes(name)));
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

        // ---- Nights ----
        const JAVA = stage.edition === 'java';
        const daysPass = on => cmd(`gamerule ${JAVA ? 'advance_time' : 'dodaylightcycle'} ${on}`);
        const mobsSpawn = on => cmd(`gamerule ${JAVA ? 'spawn_mobs' : 'domobspawning'} ${on}`);
        const holds = () => skills.isSheltered(bot);
        const until = async (test, ms, what) => { await waitFor(test, ms, () => `${what()}. It is at ${spot()}, health ${bot.health}. It said: ${bot.output}`); };
        /** Runs one of the model's commands, as the model would: the promise is of its result. */
        const command = async (name, ...args) => { const said = await getCommand(name, agent).perform(agent, ...args); trace.note(`${name} said: ${said}`); return said; };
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
            // A day first: what was decided of the last scene's night is not to count for this one's.
            await cmd('time set noon');
            // Built with the bot elsewhere, so that it comes to the place as it is and has watched nobody build it.
            await agent.actions.stop();
            await stage.keepLoaded(x - 16, z - 16, x + 16, z + 16);
            if (floor) await cmd(`fill ${x - 16} ${G - 1} ${z - 16} ${x + 16} ${G - 1} ${z + 16} ${floor}`);
            if (hill) await cmd(`fill ${x + 2} ${G} ${z - 4} ${x + 7} ${G + 4} ${z + 4} dirt`);
            // The bag last: until then the bot may pick up what the last scene's bed left where it stood.
            await stage.clearEntities();
            await cmd(`clear ${NAME}`);
            for (const item of items) await cmd(`give ${NAME} ${item}`);
            await cmd(`tp ${NAME} ${x + 0.5} ${G} ${z + 0.5} -90 0`);
            await stage.letGo();
            told.length = 0;
            bot.output = '';
            await wholeAgain();
            await delay(2500);
            await cmd(`time set ${time}`);
            await delay(500);
        }
        let field = 0;
        const nextField = () => 300 * ++field; // ground the bot has not seen yet, nor can from the last field
        /** What a command that is under way ends with, in `ms` at the most. */
        const ends = (doing, ms = 60000) => Promise.race([doing, delay(ms).then(() => { throw new Error(`it is not over after ${ms / 1000} s: at ${spot()}, ${bot.output}`); })]);
        /** The bot is hurt, and too hungry for its health to come back. */
        async function hurtAndHungry() {
            await stage.giveEffect(NAME, 'hunger', 60, 255);
            await until(() => bot.food <= 15, 40000, () => `it is at a hunger of ${bot.food}`);
            await stage.clearEffects(NAME);
            await stage.hurt(NAME, 6);
            await until(() => bot.health <= 15, 5000, () => 'it is not hurt');
            return { health: bot.health, food: bot.food };
        }
        const BED = JAVA ? 'red_bed' : 'bed';
        /** The bot sets a block up on its own idea, which is what makes it its own. */
        async function setsUp(item, x, z = 0) {
            agent.taskAgent = { is_running: true, source: 'system' };
            try { return await act('action:placeHere', () => skills.placeBlock(bot, item, x, G, z, 'bottom')); } finally { agent.taskAgent = null; }
        }
        /** The bot sets things up in a field, sees them stand, and is then `away` blocks east of it, where it sees none of it. */
        async function leavesBehind(things, { away, time }) {
            const x = nextField();
            await nightOn({ x, time: 1000, items: things.map(item => `${item} 1`) });
            for (const [i, item] of things.entries()) await setsUp(item, x + 2, 3 * i - 3);
            await bot.lookAt(new Vec3(x + 2.8, G, -1), true);
            await comesToKnow(x, x + 5);
            assert.equal(bedsAlong(x, x + 5).length, 2, `its bed stands: ${bot.output}`);
            const leaves = async blocks => {
                await cmd(`tp ${NAME} ${x + blocks + 0.5} ${G} 0.5 -90 0`);
                await delay(2500);
                await cmd(`time set ${time}`);
                await delay(500);
            };
            await leaves(away);
            return { x, leaves };
        }
        /** What the bot reads of how things stand. */
        const reads = () => run(agent, SITUATION, () => [], 'task').join(' ');
        /** Plays with another player in the world. Last in a script: joining makes that bot the one the game data is read from. */
        async function withFriend(play) {
            const friend = initBot(FRIEND);
            friend.on('error', error => console.error('Second bot error:', error.message));
            try { await stage.join(friend); return await play(friend); } finally { friend.quit(); }
        }
        /** How many of an item the bag holds. */
        const carries = test => bot.inventory.items().filter(item => test.test(item.name)).reduce((sum, item) => sum + item.count, 0);

        await scenes({
            bot, agent, night, config, stage, cmd, trace, told, step, JAVA, BED, skills, ask, // the bot and its world
            act, command, ends, until, setsUp, // what it is told to do
            rawName, cellsWhere, bedsAlong, comesToKnow, spot, holds, carries, reads, // what came of it
            flatLand, nightOn, nextField, leavesBehind, withFriend, daysPass, mobsSpawn, hurtAndHungry, // what it is put into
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
}
