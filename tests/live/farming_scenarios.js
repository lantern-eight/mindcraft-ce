// SPDX-License-Identifier: CC0-1.0
// Live farming scenarios against a real server (no model calls, free to run).
//   node tests/live/farming_scenarios.js [--edition=java|bedrock] [--port=55942] [--only=<regex>] [--repeat=10] [--view=all]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// A field is built from the console with crops at known ages and random ticks off, so nothing grows while a
// scene runs. The bot tends it through fair play and world memory as an agent does. The test peeks at the
// real blocks to check what happened; the bot never may.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, GROUND_Y, EDITION } from './stage.js';
import { traceOf } from './trace.js';
import { failedStep, repeated } from '../helpers/step_repeat.js';
import { worldQueries } from '../../src/agent/library/world_queries.js';
import { LIVE_VIEW, faceExactly, fairPlaySettings } from '../helpers/live_view.js';
import { storeOf } from '../../src/agent/memory/handle.js';
import { tempDir } from '../helpers/temp_dir.js';
import { turnOf } from '../helpers/turn.js';

// What the test reads off the real blocks differently on each edition. A crop's stage is its `age` on Java
// and its `growth` on Bedrock, where every crop counts it 0 to 7: beetroot too, which Java has ripe at 3. A
// composter's level has a name of its own on each.
const CROP_STAGE = EDITION === 'bedrock' ? 'growth' : 'age';
const RIPE_BEETROOT = EDITION === 'bedrock' ? 7 : 3;
const COMPOSTER_LEVEL = EDITION === 'bedrock' ? 'composter_fill_level' : 'level';
// A swimmer's climb out of the field's water: how high over the farmland it may take the feet, and how many
// cells of farmland the landing may cost. Java leaves the climb to the keys the bot holds, so it steps out
// from a quarter of a block up and tramples nothing. A Bedrock server lifts a swimmer pressed against a rim
// half a block over it whatever keys are held, and a fall of that height tramples now and then: the climb may
// cost the one cell it lands on, and no more.
const CLIMB = EDITION === 'bedrock' ? { peak: 0.6, cells: 1 } : { peak: 0.5, cells: 0 };

const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || 55942);
const NAME = 'Farmer';
const results = [];
const ONLY = process.argv.find(a => a.startsWith('--only='))?.split('=')[1];
const step = async (name, fn) => {
    if (ONLY && !new RegExp(ONLY).test(name)) return;
    const started = Date.now();
    const details = await repeated(fn, { trace }).catch(error => failedStep(name, error));
    const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
    results.push(result);
    console.log(JSON.stringify(result));
};

const stage = await openStage({ port });
let bot, trace;
try {
    setSettings({ ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true, farming: true });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { fairLegsOf } = await import('../../src/agent/legs/points.js');
    const { tendField } = await import('../../src/agent/farming/tend.js');
    const { sowField } = await import('../../src/agent/farming/sow.js');
    const { createFieldBook, ME } = await import('../../src/agent/farming/field_book.js');
    const { installFarming } = await import('../../src/agent/farming/install.js');
    const skills = await import('../../src/agent/library/skills.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    trace = traceOf(bot);
    const cmd = stage.cmd;
    const block = stage.block;
    // The blocks the editions name differently, as this one names them: for the console, for the bot when it
    // is asked to collect one, and for what the test reads off the real blocks.
    const BEETROOTS = block('beetroots'), PATH = block('dirt_path'), CANE = block('sugar_cane');

    // The test may peek at the real blocks; the bot may not.
    const raw = (x, y, z) => bot.blockAt(new Vec3(x, y, z));
    const ageAt = (x, y, z) => Number(raw(x, y, z)?.getProperties()[CROP_STAGE]);
    const have = name => bot.inventory.items().filter(i => i.name === name).reduce((n, i) => n + i.count, 0);
    const items = () => Object.values(bot.entities).filter(e => e.name === 'item');

    // The field: farmland from x 3 to 9, z -2 to 2, at y 69, with water in the middle (6, 69, 0).
    //   z -2: ripe wheat          z -1: young wheat (age 2)       z 0: ripe carrots
    //   z  1: ripe beetroot on x 3 to 5, empty farmland beyond     z 2: empty farmland
    const X0 = 3, X1 = 9, Y = 69;
    const WATER = { x: 6, z: 0 };
    const isWater = (x, z) => x === WATER.x && z === WATER.z;
    const inField = (x, z) => x >= X0 && x <= X1 && z >= -2 && z <= 2;
    /** The field's farmland, cell by cell, as the field book takes it. */
    const fieldCells = () => {
        const cells = [];
        for (let x = X0; x <= X1; x++) for (let z = -2; z <= 2; z++) if (!isWater(x, z)) cells.push({ x, y: Y, z });
        return cells;
    };
    async function buildField() {
        await cmd('fill -12 56 -12 16 68 12 stone');
        await cmd('fill -12 69 -12 16 69 12 grass_block');
        await cmd('fill -12 70 -12 16 90 12 air');
        await cmd(`fill ${X0} ${Y} -2 ${X1} ${Y} 2 ${block('farmland', { moisture: 7 })}`);
        await cmd(`setblock ${WATER.x} ${Y} ${WATER.z} water`);
        await cmd(`fill ${X0} ${Y + 1} -2 ${X1} ${Y + 1} -2 ${block('wheat', { age: 7 })}`);
        await cmd(`fill ${X0} ${Y + 1} -1 ${X1} ${Y + 1} -1 ${block('wheat', { age: 2 })}`);
        for (let x = X0; x <= X1; x++) if (!isWater(x, 0)) await cmd(`setblock ${x} ${Y + 1} 0 ${block('carrots', { age: 7 })}`);
        await cmd(`fill ${X0} ${Y + 1} 1 5 ${Y + 1} 1 ${block('beetroots', { age: 3 })}`);
    }

    // How the bot moved while a scene ran, for a failure to say how a cell was trampled: each farmland that
    // turned to something else, and each time the bot went into water, with where it was, how it moved and
    // whether the pathfinder was walking it. Also what dropped while the scene ran, and what still lies near
    // the field after it: whether a seed short for replanting never dropped, or dropped and was left lying.
    // reset() starts them afresh.
    let motion = [], since = Date.now(), wasInWater = false, dropped = {};
    const moment = () => {
        const e = bot.entity, v = e.velocity, p = e.position;
        return { s: Number(((Date.now() - since) / 1000).toFixed(1)), at: `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`,
            v: `${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)}`, onGround: e.onGround, inWater: Boolean(e.isInWater),
            jump: bot.getControlState('jump'), sprint: bot.getControlState('sprint'), pathing: Boolean(bot.pathfinder?.isMoving?.()) };
    };
    const watchMotion = () => {
        // The last two seconds of where the bot was, and its last few calls that act on the world (a dig, a
        // click on a block, an equip, a walk), so a trampled cell says what came just before it.
        const recent = [], calls = [];
        const called = (call, on) => {
            calls.push({ s: Number(((Date.now() - since) / 1000).toFixed(1)), call, on });
            if (calls.length > 6) calls.shift();
        };
        for (const name of ['dig', 'activateBlock', 'equip', 'placeBlock']) {
            const real = bot[name].bind(bot);
            bot[name] = (target, ...rest) => {
                const p = target?.position;
                called(name, p ? `${target.name} ${p.x},${p.y},${p.z}` : target?.name ?? String(target));
                return real(target, ...rest);
            };
        }
        const goto = bot.pathfinder.goto.bind(bot.pathfinder);
        bot.pathfinder.goto = goal => {
            called('goto', goal?.x !== undefined ? `${goal.x},${goal.y},${goal.z}` : '?');
            return goto(goal);
        };
        bot.on('blockUpdate', (before, after) => {
            if (before?.name !== 'farmland' || after?.name === 'farmland' || agentIdle()) return;
            motion.push({ trampled: `${after.position.x},${after.position.z}: ${after.name}`, ...moment(), before: recent.slice(), calls: calls.slice() });
        });
        bot.on('itemDrop', entity => {
            const item = entity.getDroppedItem?.();
            const name = item?.name ?? '?';
            dropped[name] = (dropped[name] ?? 0) + (item?.count ?? 1);
        });
        const timer = setInterval(() => {
            if (!bot.entity) return;
            const e = bot.entity, p = e.position;
            recent.push(`${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}${e.onGround ? '' : ' air'}`);
            if (recent.length > 20) recent.shift();
            const inWater = Boolean(e.isInWater);
            if (inWater && !wasInWater && !agentIdle()) motion.push({ intoWater: true, ...moment() });
            wasInWater = inWater;
        }, 100);
        timer.unref();
    };
    watchMotion();

    // The parts of a CE agent that skills, reflexes and fair play use, without a model behind them. A message
    // is answered by running it, so chest storage's watcher (which wraps this) can tell a player asked.
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [],
        prompter: { profile: {}, getInitModes: () => ({}) },
        openChat: () => {}, handleMessage: turnOf((source, run) => Promise.resolve(typeof run === 'function' ? run() : undefined)),
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
    };
    // While no action runs, what changes in the field is the test building it, not the bot.
    function agentIdle() { return !agent.actions?.executing; }
    agent.actions = new ActionManager(agent);
    initModes(agent);
    const handle = fairPlayAsAtStart(agent, { memoryDir: tempDir('farming-memory-') });
    assert.ok(storeOf(agent), 'fair play installed, with world memory');
    // Farming itself, which every round here is walked with: it is what holds jump off among the crops, and what prices
    // the field for the walk that takes the harvest away.
    const setUpFarming = () => installFarming(agent, { config: { ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true, farming: true },
        bookDir: tempDir('farming-book-') });
    let farming = setUpFarming();
    assert.ok(farming, 'farming installed');
    const act = (label, fn) => agent.actions.runAction(label, fn, { timeout: 5 });

    const lying = () => items().filter(e => Math.hypot(e.position.x - 6.5, e.position.z - 0.5) < 10)
        .map(e => `${e.getDroppedItem?.()?.name ?? '?'} at ${e.position.x.toFixed(1)},${e.position.y.toFixed(1)},${e.position.z.toFixed(1)}`);
    const motionText = () => `${motion.length ? ` motion: ${JSON.stringify(motion)}` : ''} dropped: ${JSON.stringify(dropped)} lying: ${JSON.stringify(lying())}`;
    /** The farmland cells of the field that aren't farmland any more, for a failure to name. */
    const trampled = () => {
        const out = [];
        for (const c of fieldCells()) if (raw(c.x, Y, c.z)?.name !== 'farmland') out.push(`${c.x},${c.z}: ${raw(c.x, Y, c.z)?.name}`);
        return out.join(' ') + motionText();
    };
    const farmlandLeft = () => fieldCells().filter(c => raw(c.x, Y, c.z)?.name === 'farmland').length;
    const FARMLAND = (X1 - X0 + 1) * 5 - 1;

    async function reset({ x = 0.5, z = 0.5, facing = -90, kit = [] } = {}) {
        await buildField();
        // What the last scene dropped and left lying would be picked up into this one's counts.
        await cmd('kill @e[type=item]');
        await cmd(`clear ${NAME}`);
        for (const item of kit) await cmd(`give ${NAME} ${item}`);
        await cmd(`tp ${NAME} ${x} 70 ${z} ${facing} 0`);
        await delay(1500);
        motion = []; dropped = {}; since = Date.now();
    }

    // A Bedrock wheat or beetroot plant drops 0 to 3 seeds (a Java one always at least 1), so a row cut gives
    // fewer seeds than it had plants now and then. A player can't replant without a seed either: the cells
    // left over (`bare`, of the `cut` plants) must be empty, said to be, and with none of that seed in the bag
    // or left lying about. `held`: the seed the bot came with.
    function shortOfSeed(bare, crop, seed, cut, text, held = 0) {
        if (!bare.length) return;
        const where = `${crop} left unplanted at ${bare.join(', ')}`;
        assert.ok((dropped[seed] ?? 0) + held < cut, `${where}, though ${dropped[seed]} seeds dropped and it came with ${held} (${text})`);
        assert.equal(have(seed), 0, `${where}, with ${seed} in the bag (${text})`);
        assert.ok(!lying().some(item => item.startsWith(seed)), `${where}, with ${seed} left lying (${text})`);
        assert.match(text, /farmland left empty: no seed for it/, `${where}, and the round didn't say why`);
    }
    /** The row of ripe wheat, cut and replanted, as far as the seed went. */
    function checkWheatRow(text, held) {
        const bare = [];
        for (let x = X0; x <= X1; x++) {
            if (raw(x, Y + 1, -2)?.name === 'wheat' && ageAt(x, Y + 1, -2) < 7) continue;
            assert.equal(raw(x, Y + 1, -2)?.name, 'air', `the ripe wheat at ${x} was cut (there: ${raw(x, Y + 1, -2)?.name} of age ${ageAt(x, Y + 1, -2)}): ${text}`);
            bare.push(x);
        }
        shortOfSeed(bare, 'wheat', 'wheat_seeds', X1 - X0 + 1, text, held);
    }
    /**
     * A whole round on the field as built, by a bot that came with two wheat seeds: the ripe rows cut and replanted, the
     * young wheat left, the harvest in the bag.
     */
    function checkRound(text) {
        checkWheatRow(text, 2);
        for (let x = X0; x <= X1; x++) {
            assert.equal(raw(x, Y + 1, -1)?.name, 'wheat', `the young wheat at ${x} is still there`);
            assert.equal(ageAt(x, Y + 1, -1), 2, 'and still at age 2');
            if (!isWater(x, 0)) assert.ok(raw(x, Y + 1, 0)?.name === 'carrots' && ageAt(x, Y + 1, 0) < 7, `carrots replanted at ${x}`);
        }
        const bare = [];
        for (let x = X0; x <= 5; x++) {
            if (raw(x, Y + 1, 1)?.name === BEETROOTS && ageAt(x, Y + 1, 1) < RIPE_BEETROOT) continue;
            assert.equal(raw(x, Y + 1, 1)?.name, 'air', `beetroot replanted at ${x} (there: ${raw(x, Y + 1, 1)?.name})`);
            bare.push(x);
        }
        shortOfSeed(bare, 'beetroot', 'beetroot_seeds', 3, text);
        // Carrots are their own seed, and may all go back into the ground: wheat and beetroot can't.
        assert.ok(have('wheat') > 0 && have('beetroot') > 0, 'the harvest reached the inventory');
    }
    /** Runs a check on a round, and adds to its failure what the round said and how the bot moved. */
    const checked = (check, text) => {
        try { check(text); } catch (error) { error.message += ` (${text} ${bot.output ?? ''})${motionText()}`; throw error; }
    };

    await stage.noRandomTicks(); // nothing grows by itself during a scene
    await stage.freezeDay();
    // Down on the flat world's ground under the field first, so the server has the field's chunks to build in.
    await cmd(`tp ${NAME} 0.5 ${GROUND_Y} 0.5 -90 0`);
    await delay(2500);
    await waitFor(() => handle.wiring && handle.wiring.status !== 'skipped', 12000, () => `the wiring check said: ${handle.wiring?.reason}`);

    await step('a round cuts only the ripe crops, replants every cell it cut, sows the empty farmland, and tramples nothing', async () => {
        await reset({ kit: ['wheat_seeds 2'] });
        const book = createFieldBook({ scope: 'live' });
        const result = await act('test:tend', () => tendField(bot, { book, behind: { asked: true, by: 'Alex' }, name: NAME, memory: agent.worldMemory }));
        assert.ok(['ok', 'partial'].includes(result.status), result.text);
        assert.equal(farmlandLeft(), FARMLAND, `farmland trampled (${trampled()}): ${result.text}`);
        checked(checkRound, result.text);
        const sown = [];
        for (let x = X0; x <= X1; x++) for (const z of [1, 2]) if (!(z === 1 && x <= 5)) sown.push(raw(x, Y + 1, z)?.name);
        assert.ok(sown.filter(n => n !== 'air').length >= 4, `the empty farmland was sown: ${sown.join(', ')}`);
        assert.match(result.text, /Harvested[^.]*carrots/);
        assert.match(result.text, /not ripe yet/);
        assert.equal(book.whose([{ x: X0, y: Y, z: -2 }]).owner, 'Alex', 'tended at Alex\'s asking, the field is noted as Alex\'s');
        return { text: result.text, dropped, ...(motion.length ? { motion } : {}) };
    });

    await step('a field behind the bot is found by looking round, and tended', async () => {
        await reset({ facing: 90 }); // west, away from the field
        await faceExactly(bot, Math.PI / 2, 0);
        const book = createFieldBook({ scope: 'live' });
        book.mark([{ x: X0, y: Y, z: -2 }], { owner: ME });
        const result = await act('test:tend', () => tendField(bot, { book, behind: { asked: null }, name: NAME, memory: agent.worldMemory }));
        assert.ok(['ok', 'partial'].includes(result.status), result.text);
        assert.equal(farmlandLeft(), FARMLAND, `farmland trampled (${trampled()}): ${result.text}`);
        assert.ok(have('wheat') > 0, result.text);
        return { text: result.text, view: LIVE_VIEW };
    });

    await step('a bot that slipped into the field\'s water climbs out, tends the field, and tramples no more than the climb costs', async () => {
        await reset();
        await cmd(`tp ${NAME} ${WATER.x + 0.5} ${Y + 0.2} ${WATER.z + 0.5} -90 0`);
        await waitFor(() => bot.entity.isInWater, 5000, () => `the bot is not in the water: at ${bot.entity.position}`);
        await delay(500);
        // How high over the farmland the climb out took its feet: what it comes down from. And the climb tick by
        // tick, for when it went too high: the feet over the farmland, the speed upward, and the keys held
        // (f forward, j jump) with what the game said (g on the ground, w in water, c pressed against a side).
        let peak = -Infinity, out = false;
        const climb = [];
        const watch = () => {
            if (out) return;
            const e = bot.entity, over = e.position.y - (Y + 0.9375);
            peak = Math.max(peak, over);
            if (climb.length < 120) climb.push(`${over.toFixed(2)}/${e.velocity.y.toFixed(2)}${bot.controlState.forward ? 'f' : ''}${bot.controlState.jump ? 'j' : ''}${e.onGround ? 'g' : ''}${e.isInWater ? 'w' : ''}${e.isCollidedHorizontally ? 'c' : ''}`);
            out = e.onGround && !e.isInWater;
        };
        bot.on('physicsTick', watch);
        const book = createFieldBook({ scope: 'live' });
        let result;
        try {
            result = await act('test:tend', () => tendField(bot, { book, behind: { asked: true, by: 'Alex' }, name: NAME, memory: agent.worldMemory }));
        } finally { bot.off('physicsTick', watch); }
        const p = bot.entity.position;
        const where = `at ${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}, the climb out went ${peak.toFixed(2)} over the farmland: ${result.text}${motionText()}`;
        assert.ok(peak < CLIMB.peak, `the climb out stayed under ${CLIMB.peak} of a block over the farmland (${where}; the climb: ${climb.join(' ')})`);
        assert.ok(['ok', 'partial'].includes(result.status), where);
        assert.ok(!bot.entity.isInWater, `it is out of the water (${where})`);
        assert.doesNotMatch(result.text, /gave you nothing/, where);
        assert.ok(farmlandLeft() >= FARMLAND - CLIMB.cells, `more farmland trampled than the climb may cost, ${CLIMB.cells} (${trampled()}): ${where}`);
        // The bot came with no seed, so the row is replanted from what its own plants dropped.
        checkWheatRow(where, 0);
        assert.ok(have('wheat') >= 7, `the wheat reached the bag (${where})`);
        return { text: result.text, peak: Number(peak.toFixed(2)), dropped, ...(motion.length ? { motion } : {}) };
    });

    await step('on its own idea the bot leaves a field nobody said it may tend, and breaks nothing', async () => {
        await reset();
        const book = createFieldBook({ scope: 'live' });
        const result = await act('test:tend', () => tendField(bot, { book, behind: { asked: false }, name: NAME, memory: agent.worldMemory }));
        assert.equal(result.status, 'blocked', result.text);
        assert.match(result.text, /nobody has said whose it is/);
        assert.equal(ageAt(X0, Y + 1, -2), 7, 'the ripe wheat is still standing');
        assert.equal(have('wheat'), 0);
        // Its own field it tends on its own idea.
        book.mark([{ x: X0, y: Y, z: -2 }, { x: X0 + 1, y: Y, z: -2 }], { owner: ME });
        const own = await act('test:tend', () => tendField(bot, { book, behind: { asked: false }, name: NAME, memory: agent.worldMemory }));
        assert.ok(['ok', 'partial'].includes(own.status), own.text);
        assert.match(own.text, /it is yours/);
        return { refused: result.text, own: own.text };
    });

    await step('collecting wheat takes only the ripe plants', async () => {
        await reset();
        const progress = [];
        const onProgress = m => progress.push(`${((Date.now() - since) / 1000).toFixed(1)}s ${m.message}`);
        bot.on('mining_progress', onProgress);
        // The ticks the bot spent in the field's water. A drop lying on the farmland beside the water is within
        // reach from the farmland, so fetching it is no reason to go in.
        let wet = 0;
        const onTick = () => { if (bot.entity.isInWater) wet++; };
        bot.on('physicsTick', onTick);
        const result = await act('test:collect', () => skills.collectBlockResult(bot, 'wheat', X1 - X0 + 1));
        bot.off('mining_progress', onProgress);
        bot.off('physicsTick', onTick);
        const text = `${result.text ?? result.message ?? String(result)} [${progress.join(' | ')}]${motionText()}`;
        for (let x = X0; x <= X1; x++) assert.equal(ageAt(x, Y + 1, -1), 2, `the young wheat at ${x} is untouched (there: ${raw(x, Y + 1, -1)?.name} on ${raw(x, Y, -1)?.name}): ${text}`);
        const left = [];
        for (let x = X0; x <= X1; x++) if (raw(x, Y + 1, -2)?.name === 'wheat') left.push(x);
        assert.deepEqual(left, [], `ripe wheat left standing: ${text}`);
        assert.ok(have('wheat') >= X1 - X0 + 1, `got ${have('wheat')} wheat: ${text}`);
        assert.equal(wet, 0, `the bot kept out of the field's water (${wet} ticks in it): ${text}`);
        return { text };
    });

    await step('a drop lying on the farmland beside the water is fetched from the farmland', async () => {
        await reset();
        // A ripe plant beside the water, broken by the game: what it drops lies on the farmland, which is a
        // sixteenth short of a full block, so in whole cells the drop is a cell under a bot standing by it.
        await cmd(`setblock ${WATER.x} ${Y + 1} -1 ${block('wheat', { age: 7 })}`);
        await cmd(`setblock ${WATER.x} ${Y + 1} -1 air destroy`);
        await waitFor(() => items().length > 0, 5000, () => 'the plant dropped nothing');
        const drops = lying();
        // The ticks the bot spent in the water, and whether a drop bounced into it: that one is fetched from
        // the water, and the step then says nothing about keeping out of it.
        let wet = 0, afloat = false;
        const inTheWater = e => Math.floor(e.position.x) === WATER.x && Math.floor(e.position.z) === WATER.z && e.position.y < Y + 0.9;
        const onTick = () => { if (bot.entity.isInWater) wet++; if (items().some(inTheWater)) afloat = true; };
        bot.on('physicsTick', onTick);
        // The routes the walks were given, for a failure to show: how each search ended, its cost, the item's
        // cell, and the cells of the route (wet: in the water).
        const routes = [];
        const onRoute = r => {
            const g = bot.pathfinder.goal;
            const cells = r.path.map(n => `${n.x.toFixed(1)},${n.y.toFixed(2)},${n.z.toFixed(1)}${raw(Math.floor(n.x), Math.floor(n.y), Math.floor(n.z))?.name === 'water' ? ' wet' : ''}`);
            const line = `${r.status} cost ${r.cost?.toFixed?.(1)} for ${g?.x},${g?.y},${g?.z}: ${cells.join(' > ')}`;
            if (routes.at(-1) !== line && routes.length < 12) routes.push(line);
        };
        bot.on('path_update', onRoute);
        await act('test:pickup', () => skills.pickupNearbyItems(bot));
        bot.off('physicsTick', onTick);
        bot.off('path_update', onRoute);
        const where = `drops at ${JSON.stringify(drops)}, left: ${JSON.stringify(lying())}, the bot at ${bot.entity.position}, dead ends: ${JSON.stringify(fairLegsOf(bot)?.deadEnds())}, routes: ${JSON.stringify(routes)}`;
        assert.ok(have('wheat') >= 1, `the wheat was picked up (${where})`);
        if (!afloat) {
            assert.equal(wet, 0, `the bot kept out of the field's water (${wet} ticks in it; ${where})`);
            assert.equal(farmlandLeft(), FARMLAND, `farmland trampled (${trampled()}; ${where})`);
        }
        return { drops, afloat, wet, routes };
    });

    await step('collecting sugar cane cuts the stalk above its bottom block, and leaves a lone bottom block', async () => {
        // On the grass beside a strip of water west of the bot: a stalk three high at z 4 and a single block
        // at z 2. Random ticks are off, so neither grows. Collecting takes the edition's own name for the
        // block, so that is what the model asks for; the item is sugar_cane on both.
        await reset();
        await cmd(`fill -4 ${Y} 1 -4 ${Y} 5 water`);
        await cmd(`fill -3 ${Y + 1} 4 -3 ${Y + 3} 4 ${CANE}`);
        await cmd(`setblock -3 ${Y + 1} 2 ${CANE}`);
        await delay(800);
        // When each cane dropped, from the start of the collecting, and where: the stalk's top block breaks a
        // moment after the one cut, and its drop falls from higher.
        const began = Date.now(), drops = [];
        const onDrop = entity => drops.push(`${entity.getDroppedItem?.()?.name ?? '?'} after ${Date.now() - began} ms at ${entity.position.x.toFixed(1)},${entity.position.y.toFixed(1)},${entity.position.z.toFixed(1)}`);
        bot.on('itemDrop', onDrop);
        // Each walk the collecting asked for, for a failure to show: when, to what (a drop, with where it was
        // then), from where, and how it ended.
        const walks = [];
        const spot = p => `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`;
        const goto = bot.pathfinder.goto;
        bot.pathfinder.goto = async (goal, ...rest) => {
            const drop = goal?.entity?.name === 'item' ? goal.entity : null;
            const walk = `${Date.now() - began} ms: to ${drop ? `drop ${drop.id} at ${spot(drop.position)}` : goal?.constructor?.name} from ${spot(bot.entity.position)}`;
            const ended = how => walks.push(`${walk}; ${how} after ${Date.now() - began} ms at ${spot(bot.entity.position)}${drop ? `, the drop ${bot.entities[drop.id] ? `at ${spot(drop.position)}` : 'gone'}` : ''}`);
            try { const done = await goto.call(bot.pathfinder, goal, ...rest); ended('arrived'); return done; }
            catch (error) { ended(`failed (${error?.message})`); throw error; }
        };
        let result;
        try { result = await act('test:collect', () => skills.collectBlockResult(bot, CANE, 2)); }
        finally { bot.off('itemDrop', onDrop); bot.pathfinder.goto = goto; }
        const took = Date.now() - began;
        const said = String(result.text ?? result.message ?? result).replace(/\n/g, ' | ');
        // Every drop still on the ground, however far, with the block it is in and the one the bot takes it to be, and
        // where the bot ended.
        const left = () => {
            const still = items().map(e => { const p = e.position.floored(); return `${e.getDroppedItem?.()?.name ?? '?'} at ${spot(e.position)} in ${raw(p.x, p.y, p.z)?.name}, taken for ${worldQueries(bot).believedAt(bot, p)?.name}`; });
            const b = bot.entity.position;
            return ` drops: ${drops.join('; ')}; collecting took ${took} ms; walks: ${walks.join(' / ') || 'none'}; still lying: ${still.join('; ') || 'nothing'}; the bot at ${b.x.toFixed(1)},${b.y.toFixed(1)},${b.z.toFixed(1)}; ${String(bot.output ?? '').replace(/\n/g, ' | ')}`;
        };
        assert.equal(raw(-3, Y + 1, 4)?.name, CANE, `the stalk's bottom block stays: ${said}`);
        assert.equal(raw(-3, Y + 2, 4)?.name, 'air', `the stalk above it is cut: ${said}`);
        assert.equal(raw(-3, Y + 1, 2)?.name, CANE, `the lone bottom block stays: ${said}`);
        assert.ok(have('sugar_cane') >= 2, `the cane reached the bag (${have('sugar_cane')}): ${said}${motionText()}${left()}`);
        assert.match(said, /only the bottom block of each plant/);
        return { text: said };
    });

    await step('a piece of cane that fell in the water beside it is fetched out of the water', async () => {
        // A cut cane often drops into the water it grows by, sinks to the bottom and floats up from there over some
        // seconds. The console drops one low in the strip, at its far end. The bot stands at the water's edge, where it
        // sees all of the strip's bed: from a step back the bank hides a piece that lies against it.
        await reset({ x: -2.5, z: 2.5, facing: 90 });
        await cmd(`fill -4 ${Y} 1 -4 ${Y} 5 water`);
        await cmd(`setblock -3 ${Y + 1} 1 ${CANE}`);
        await cmd(`setblock -3 ${Y + 1} 4 ${CANE}`);
        await delay(800);
        const before = have('sugar_cane');
        await cmd(`loot spawn -3.5 ${Y + 0.1} 5.9 mine -3 ${Y + 1} 1`);
        await waitFor(() => items().length > 0, 5000, () => 'no cane was dropped');
        const lay = items()[0], from = `${lay.position.x.toFixed(1)},${lay.position.y.toFixed(1)},${lay.position.z.toFixed(1)}`;
        // The bot looks at it once it has sunk, as it does at the cane it has just cut: through a player's screen it knows
        // only of what it has seen, and the water at its feet is below the screen of one looking straight ahead.
        await delay(500);
        await bot.lookAt(lay.position, true);
        await waitFor(() => have('sugar_cane') > before || worldQueries(bot).entities(bot).some(e => e.id === lay.id), 3000,
            () => `the bot sees no cane at ${lay.position} from ${bot.entity.position}`);
        const fetched = await act('test:pickup', () => skills.pickupNearbyItems(bot));
        const now = items().map(e => `${e.position.x.toFixed(1)},${e.position.y.toFixed(1)},${e.position.z.toFixed(1)}`);
        assert.equal(have('sugar_cane') - before, 1, `the cane that lay at ${from} reached the bag; still lying: ${now.join('; ') || 'nothing'}; the bot at ${bot.entity.position}: ${String(fetched.text ?? '').trim()}`);
        return { from };
    });

    // New farmland the test finds after making a field: every farmland cell near the field that isn't part of it.
    const newFarmland = () => {
        const out = [];
        for (let x = -12; x <= 16; x++) for (let z = -12; z <= 12; z++) if (!inField(x, z) && raw(x, Y, z)?.name === 'farmland') out.push({ x, y: Y, z });
        return out;
    };
    const wetFrom = (cell, water) => Math.abs(cell.x - water.x) <= 4 && Math.abs(cell.z - water.z) <= 4;

    await step('a field is made by water: as many cells as there are seeds, all wet and sown, none on the path, none trampled', async () => {
        await reset({ kit: ['stone_hoe 1', 'wheat_seeds 6'] });
        // No field here this time: only grass, the water at 6, 69, 0, a path across, and wild grass to cut.
        // The crops first: farmland taken from under them would pop them off as drops, seeds for the bot to
        // pick up. And whatever did drop is cleared last.
        await cmd(`fill ${X0} ${Y + 1} -2 ${X1} ${Y + 1} 2 air`);
        await cmd(`fill ${X0} ${Y} -2 ${X1} ${Y} 2 grass_block`);
        await cmd(`setblock ${WATER.x} ${Y} ${WATER.z} water`);
        await cmd('kill @e[type=item]');
        await cmd(`fill 4 ${Y} -6 4 ${Y} 6 ${PATH}`);
        await cmd(`fill 5 ${Y + 1} 1 8 ${Y + 1} 3 short_grass`);
        await delay(1500);
        const book = createFieldBook({ scope: 'live' });
        const result = await act('test:sow', () => sowField(bot, { size: 9, book, behind: { asked: false }, name: NAME }));
        // Farmland anywhere: where the field used to be, and round it.
        const made = newFarmland();
        const tilled = [];
        for (let x = X0; x <= X1; x++) for (let z = -2; z <= 2; z++) if (raw(x, Y, z)?.name === 'farmland') tilled.push({ x, y: Y, z });
        const all = made.concat(tilled);
        assert.equal(all.length, 6, `six cells, one for each seed: ${result.text} ${bot.output ?? ''}`);
        for (const c of all) {
            assert.ok(wetFrom(c, WATER), `${c.x}, ${c.z} is kept wet by the water`);
            assert.equal(raw(c.x, Y + 1, c.z)?.name, 'wheat', `${c.x}, ${c.z} is sown: ${result.text}`);
            assert.equal(book.whose([c]).owner, ME, 'and is the bot\'s own');
        }
        for (let z = -6; z <= 6; z++) assert.equal(raw(4, Y, z)?.name, PATH, `the path at z ${z} is left as it was`);
        // Seeds left over come only from the wild grass it cut (grass drops a wheat seed now and then).
        assert.ok(have('wheat_seeds') <= 2, `the seeds went into the ground: ${have('wheat_seeds')} left`);
        assert.match(result.text, /Made a field of 6 farmland/);
        return { text: result.text };
    });

    await step('the bot\'s own field is made bigger from its edge, and none of it is trampled', async () => {
        await reset({ kit: ['stone_hoe 1', 'carrot 4'] });
        const book = createFieldBook({ scope: 'live' });
        const field = fieldCells();
        book.mark(field, { owner: ME });
        const result = await act('test:sow', () => sowField(bot, { seed: 'carrot', size: 4, book, behind: { asked: false }, name: NAME }));
        const made = newFarmland();
        assert.equal(made.length, 4, `four new cells: ${result.text} ${bot.output ?? ''}`);
        for (const c of made) {
            assert.ok(field.some(f => Math.abs(f.x - c.x) <= 2 && Math.abs(f.z - c.z) <= 2), `${c.x}, ${c.z} grows from the field`);
            assert.equal(raw(c.x, Y + 1, c.z)?.name, 'carrots', `${c.x}, ${c.z} is sown with carrots`);
            assert.equal(book.whose([c]).owner, ME);
        }
        assert.equal(farmlandLeft(), FARMLAND, `the field itself is whole (${trampled()}): ${result.text}`);
        assert.match(result.text, /Made the field beside you bigger by 4 farmland/);
        return { text: result.text };
    });

    await step('on its own idea the bot keeps clear of a field nobody said it may tend', async () => {
        await reset({ kit: ['stone_hoe 1', 'wheat_seeds 4'] });
        const book = createFieldBook({ scope: 'live' });
        const field = fieldCells();
        book.mark(field, { owner: 'Alex' });
        const result = await act('test:sow', () => sowField(bot, { size: 4, book, behind: { asked: false }, name: NAME }));
        const made = newFarmland();
        assert.equal(made.length, 4, `four cells: ${result.text} ${bot.output ?? ''}`);
        for (const c of made) {
            assert.ok(!field.some(f => Math.abs(f.x - c.x) <= 1 && Math.abs(f.z - c.z) <= 1), `${c.x}, ${c.z} does not touch Alex's field`);
            assert.equal(book.whose([c]).owner, ME, 'the new field is the bot\'s');
        }
        assert.equal(book.whose(field).owner, 'Alex', 'Alex\'s field is still Alex\'s');
        assert.equal(farmlandLeft(), FARMLAND, `farmland trampled (${trampled()}): ${result.text}`);
        return { text: result.text };
    });

    await step('with good-neighbor rules on, a stranger\'s wheat is not collected, and a field the bot is asked to tend is tended', async () => {
        await reset({ kit: ['wheat_seeds 2'] });
        const { installGoodNeighbor } = await import('../../src/agent/neighbor/install.js');
        const { getCommand } = await import('../../src/agent/commands/index.js');
        const config = { ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true, farming: true,
            good_neighbor: { protect_builds: true, protect_chests: true, protect_animals: true, protected_areas: [] } };
        // As a start does it: good-neighbor rules first, then farming, which answers them about crops.
        farming.stop();
        const neighbor = installGoodNeighbor(agent, { config });
        farming = setUpFarming();
        assert.ok(neighbor && farming, 'both installed');
        try {
            farming.book().mark(fieldCells(), { owner: 'Alex' });
            // Alex's field, tended only when asked: the bot's own idea to collect wheat leaves it standing.
            const refused = await act('test:collect', () => skills.collectBlockResult(bot, 'wheat', 3));
            const refusedText = refused.text ?? refused.message ?? String(refused);
            for (let x = X0; x <= X1; x++) assert.equal(ageAt(x, Y + 1, -2), 7, `Alex's ripe wheat at ${x} stands: ${refusedText}`);
            assert.equal(have('wheat'), 0, refusedText);
            // A round of tending, as a command, with nobody to tell it was the bot's own idea: it is tended,
            // beetroot and all.
            const tendedText = String(await getCommand('!tendField', agent).perform(agent, 'any') ?? '');
            assert.equal(farmlandLeft(), FARMLAND, `farmland trampled (${trampled()}): ${tendedText}`);
            checked(checkRound, tendedText);
            return { refused: refusedText.trim().slice(-200), tended: tendedText.trim().slice(-300), dropped, ...(motion.length ? { motion } : {}) };
        } finally {
            // And farming alone again, for the steps after this one.
            farming.stop();
            neighbor.stop();
            farming = setUpFarming();
        }
    });

    await step('idle, on its own idea, the bot tends its own field that it remembers as mostly ripe, and only once', async () => {
        // The field as built: half the wheat ripe, all the carrots and beetroot. The bot looks at it, so world
        // memory holds it, and is told it is its own. Then the mode's turn comes, as it does when the bot is idle.
        await reset({ kit: ['wheat_seeds 2'] });
        // Set up afresh: the mode remembers which fields it went to lately.
        farming.stop();
        farming = setUpFarming();
        farming.book().mark(fieldCells(), { owner: ME });
        await bot.lookAt(new Vec3(6.5, Y + 1, 0.5), true);
        const remembered = () => agent.worldMemory.fieldsNear(bot.entity.position, { maxDistance: 48 }) ?? [];
        await waitFor(() => remembered().some(f => f.ripe > 0), 10000, () => `memory holds no ripe field: ${JSON.stringify(remembered())}`);
        bot.modes.flushBehaviorLog();
        // Every action begun and ended while the mode has its turn, and every reflex: a round that stops
        // half-way was stopped by one of them, and a failure names it.
        const ran = [];
        const onStart = event => ran.push(`start ${event.action}`);
        const onEnd = event => ran.push(`end ${event.result?.status}${event.result?.interrupted ? ' interrupted' : ''}: ${String(event.result?.message ?? '').slice(0, 300)}`);
        const onReflex = event => ran.push(`reflex ${event.event} ${event.mode ?? ''}`);
        bot.on('action_start', onStart); bot.on('action_complete', onEnd); bot.on('threat_reflex', onReflex);
        try { await farming.mode.update(agent); }
        finally { bot.off('action_start', onStart); bot.off('action_complete', onEnd); bot.off('threat_reflex', onReflex); }
        const log = bot.modes.flushBehaviorLog();
        assert.match(log, /Tending my field at .*: it was mostly ripe/, `the mode said what it was doing: ${log}`);
        try { checkRound(log); } catch (error) { error.message += ` (${log} ${bot.output ?? ''}; ran: ${ran.join(' | ')})${motionText()}`; throw error; }
        assert.equal(farmlandLeft(), FARMLAND, `farmland trampled (${trampled()})`);
        // Its next turn, once the wait between looks is past: the field was just tended, so it stays put.
        await delay(5500);
        const before = have('wheat');
        await farming.mode.update(agent);
        assert.equal(bot.modes.flushBehaviorLog(), '', 'it did not go again');
        assert.equal(have('wheat'), before);
        return { log: log.trim(), ...(motion.length ? { motion } : {}) };
    });

    await step('melons and pumpkins: the fruit beside each stem is picked, the stems stay, a gap among melon stems is sown with melon seed', async () => {
        // The bot is given melon seed only: the gap among the melon stems is what it sows with it.
        await reset({ kit: ['melon_seeds 3'] });
        // Melon stems at 7 and 9 on the empty row (z 2), their melons to the south on the grass beside the
        // field, and a young one at 8 on the row before, round a gap at 8, 2. A pumpkin at 4, its fruit south.
        await cmd(`fill ${X0} ${Y + 1} 1 ${X1} ${Y + 1} 2 air`);
        await cmd(`fill ${X0} ${Y + 1} 1 5 ${Y + 1} 1 ${block('beetroots', { age: 3 })}`);
        for (const x of [7, 9]) await cmd(`setblock ${x} ${Y + 1} 2 ${block('attached_melon_stem', { facing: 'south' })}`);
        await cmd(`setblock 8 ${Y + 1} 1 ${block('melon_stem', { age: 7 })}`);
        await cmd(`setblock 4 ${Y + 1} 2 ${block('attached_pumpkin_stem', { facing: 'south' })}`);
        for (const x of [7, 9]) await cmd(`setblock ${x} ${Y + 1} 3 ${block('melon')}`);
        await cmd(`setblock 4 ${Y + 1} 3 pumpkin`);
        await delay(800);
        for (const x of [7, 9]) assert.match(raw(x, Y + 1, 2)?.name ?? '', /melon_stem$/, `a melon stem was set at ${x}`);
        const book = createFieldBook({ scope: 'live' });
        const result = await act('test:tend', () => tendField(bot, { book, behind: { asked: true, by: 'Alex' }, name: NAME, memory: agent.worldMemory }));
        const said = String(result.text ?? '').replace(/\n/g, ' | ');
        assert.ok(['ok', 'partial'].includes(result.status), said);
        assert.equal(farmlandLeft(), FARMLAND, `farmland trampled (${trampled()}): ${said}`);
        for (const x of [7, 9]) assert.equal(raw(x, Y + 1, 3)?.name, 'air', `the melon at ${x} was picked: ${said}`);
        assert.equal(raw(4, Y + 1, 3)?.name, 'air', `the pumpkin was picked: ${said}`);
        for (const x of [7, 9]) assert.match(raw(x, Y + 1, 2)?.name ?? '', /melon_stem$/, `the melon stem at ${x} stands`);
        assert.equal(raw(8, Y + 1, 1)?.name, 'melon_stem', 'the young melon stem stands');
        assert.match(raw(4, Y + 1, 2)?.name ?? '', /pumpkin_stem$/, 'the pumpkin stem stands');
        assert.equal(raw(8, Y + 1, 2)?.name, 'melon_stem', `the gap among the melon stems is sown with melon seed: ${said}`);
        assert.ok(have('melon_slice') >= 6, `the melons' slices reached the bag (${have('melon_slice')}): ${said}`);
        assert.equal(have('pumpkin'), 1, `so did the pumpkin: ${said}`);
        assert.match(result.text, /Harvested[^.]*2 melon/, said);
        assert.match(result.text, /Harvested[^.]*1 pumpkin/, said);
        return { text: said, dropped, ...(motion.length ? { motion } : {}) };
    });

    await step('asked to, the bot makes bone meal at a composter and ripens young wheat with it, cutting nothing', async () => {
        // A composter behind the bot, out of a narrowed view; 64 seeds fill it about twice (each has a 30% chance
        // to raise it a level, and 7 levels fill it). Then 8 bone meal more for the young wheat.
        await reset({ kit: ['wheat_seeds 64'] });
        const BIN = { x: -2, y: Y + 1, z: 0 };
        await cmd(`setblock ${BIN.x} ${BIN.y} ${BIN.z} composter`);
        await delay(500);
        const { composting } = await import('../../src/agent/farming/compost.js');
        const { boneMealField } = await import('../../src/agent/farming/bone_meal.js');
        // The times the bot was in the composter or on its rim while composting, and for how long: fetching the
        // bone meal can take it there, and it has to be back on the ground when the composting is done.
        const visits = [], began = Date.now();
        let where = null;
        const whereNow = () => {
            const p = bot.entity.position;
            if (Math.floor(p.x) !== BIN.x || Math.floor(p.z) !== BIN.z) return null;
            return Math.floor(p.y) === BIN.y ? 'inside' : Math.floor(p.y) === BIN.y + 1 ? 'on top' : null;
        };
        const watchBin = setInterval(() => {
            const now = whereNow();
            if (now !== where) {
                if (where) visits.at(-1).ms = Date.now() - began - visits.at(-1).at;
                if (now) visits.push({ where: now, at: Date.now() - began });
                where = now;
            }
        }, 50);
        let made;
        try { made = await act('test:compost', () => composting().compost(bot, 'wheat_seeds', 64, { behind: { asked: true, by: 'Alex' } })); }
        finally { clearInterval(watchBin); }
        const madeText = String(made.text ?? '').replace(/\n/g, ' | ');
        assert.equal(whereNow(), null, `the composting left the bot ${whereNow()} the composter: ${JSON.stringify(visits)}; ${madeText}`);
        assert.equal(made.status, 'ok', madeText);
        assert.equal(have('wheat_seeds'), 0, `all 64 went in: ${madeText}`);
        const fromCompost = have('bone_meal');
        assert.ok(fromCompost >= 1, `the full composter gave bone meal: ${madeText}`);
        const level = Number(raw(BIN.x, BIN.y, BIN.z)?.getProperties()[COMPOSTER_LEVEL]);
        assert.match(madeText, new RegExp(`took ${fromCompost} bone_meal out. It is at level ${level} of 7`), `the report says what the server has (level ${level})`);

        await cmd(`give ${NAME} bone_meal 8`);
        await delay(500);
        const book = createFieldBook({ scope: 'live' });
        const before = have('bone_meal');
        bot.output = '';
        // The walks, as the pathfinder tells them: each goal, each change in what it reports, where the bot stands
        // each second. Listeners only, nothing that turns or asks the bot anything; printed if the step fails.
        const walks = [], t0 = Date.now();
        const at = () => { const p = bot.entity.position; return `${((Date.now() - t0) / 1000).toFixed(1)} ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`; };
        let lastPath = '';
        const onGoal = g => walks.push(`${at()} goal ${g ? `${g.constructor?.name} ${g.x},${g.y},${g.z}` : 'none'}`);
        const onPath = r => { const t = `path ${r.status} ${r.path?.length}`; if (t !== lastPath) walks.push(`${at()} ${t}`); lastPath = t; };
        const onReached = () => walks.push(`${at()} reached`);
        const onReset = why => walks.push(`${at()} reset ${why}`);
        const walkEvents = [['goal_updated', onGoal], ['path_update', onPath], ['goal_reached', onReached], ['path_reset', onReset]];
        for (const [event, listener] of walkEvents) bot.on(event, listener);
        const ticker = setInterval(() => walks.push(at()), 1000);
        let result;
        try {
            result = await act('test:bonemeal', () => boneMealField(bot, { count: 8, book, behind: { asked: true, by: 'Alex' }, memory: agent.worldMemory }));
        } finally {
            clearInterval(ticker);
            for (const [event, listener] of walkEvents) bot.off(event, listener);
        }
        const said = String(result.text ?? '').replace(/\n/g, ' | ');
        // A failure says what the bot's own log says of the walks, and the walks themselves.
        assert.equal(result.status, 'ok', `${said} [log: ${String(bot.output ?? '').replace(/\n/g, ' | ').slice(-1500)}] walks: ${walks.slice(0, 300).join(' | ')} replans: ${JSON.stringify(handle.legs?.replanWhy ?? null)}`);
        assert.equal(before - have('bone_meal'), 8, `it used the eight it was asked to: ${said}`);
        const ripened = [];
        for (let x = X0; x <= X1; x++) if (ageAt(x, Y + 1, -1) === 7) ripened.push(x);
        // Each bone meal grows wheat two to five stages, so eight ripen at least two plants from stage 2.
        assert.ok(ripened.length >= 2, `young wheat ripened at ${ripened.join(', ')}: ${said}`);
        assert.match(said, new RegExp(`${ripened.length} plants? (is|are) ripe now`), said);
        for (let x = X0; x <= X1; x++) {
            assert.equal(ageAt(x, Y + 1, -2), 7, `the ripe wheat at ${x} is not cut`);
            assert.equal(raw(x, Y + 1, -1)?.name, 'wheat', `the wheat at ${x} is not cut`);
        }
        assert.equal(farmlandLeft(), FARMLAND, `farmland trampled (${trampled()}): ${said}`);
        return { compost: madeText, boneMeal: said, ...(visits.length ? { visits } : {}), ...(motion.length ? { motion } : {}) };
    });

    await step('a round takes the harvest to the chests by the field that are for it, keeping seed and food, and tramples nothing', async () => {
        // Carrots to start with, so that there is more food than the bot keeps.
        await reset({ kit: ['wheat_seeds 2', 'carrot 20'] });
        // What the bag held when the scene began, for a failure to show whether the last scene left anything.
        const bagAtStart = JSON.stringify(Object.fromEntries(bot.inventory.items().map(i => [i.name, have(i.name)])));
        // Beside the field, off the farmland: a chest for plants, one for food, and one for anything.
        const PLANTS = { x: 4, y: Y + 1, z: 4 }, FOOD = { x: 6, y: Y + 1, z: 4 }, ANYTHING = { x: 8, y: Y + 1, z: 4 };
        for (const c of [PLANTS, FOOD, ANYTHING]) await cmd(`setblock ${c.x} ${c.y} ${c.z} ${block('chest', { facing: 'north' })}`);
        // The test's own way to open a chest, as it was before chest storage took the bot's over.
        const rawOpen = bot.openContainer;
        const { installStorage } = await import('../../src/agent/storage/install.js');
        const { ask } = await import('../../src/agent/framework/index.js');
        const { STORER } = await import('../../src/agent/storage/points.js');
        const { getCommand } = await import('../../src/agent/commands/index.js');
        const storage = installStorage(agent, { config: { ...rootSettings, ...stage.settings, chest_sorting: true, store_and_fetch: true },
            bookDir: tempDir('farming-chests-') });
        assert.ok(storage && ask(bot, STORER), 'chest storage is on, with putting away');
        // A player puts the chests by the field and says what they are for. The bot has looked at them.
        await bot.lookAt(new Vec3(6.5, Y + 1.5, 4.5), true);
        await delay(1500);
        for (const [c, what] of [[PLANTS, 'plants'], [FOOD, 'food'], [ANYTHING, null]]) {
            assert.match(String(await agent.handleMessage('Alex', () => getCommand('!markChest', agent).perform(agent, c.x, c.y, c.z, NAME, 'same'))), /is now|was already/);
            if (what) assert.match(String(await agent.handleMessage('Alex', () => getCommand('!chestFor', agent).perform(agent, c.x, c.y, c.z, what))), new RegExp(`For ${what}`));
        }
        await bot.lookAt(new Vec3(9.5, Y + 1, 0.5), true);

        const book = createFieldBook({ scope: 'live' });
        const cells = fieldCells();
        book.mark(cells, { owner: ME });
        // Every meal the bot eats while the scene runs (the auto-eat plugin eats when it is hungry): a carrot
        // eaten after the round would read as one the round didn't keep.
        const meals = [];
        const consume = bot.consume.bind(bot);
        bot.consume = (...args) => { meals.push(`${bot.heldItem?.name} at food ${bot.food}`); return consume(...args); };
        bot.output = '';
        const result = await act('test:tend', () => tendField(bot, { book, behind: { asked: false }, name: NAME, memory: agent.worldMemory, store: ask(bot, STORER) }));
        bot.consume = consume;
        // The report on one line: a failure message keeps only its first. A failure also says what the bag held
        // at the start, what dropped and what still lies about, and the bot's own log of the round.
        const said = String(result.text ?? '').replace(/\n/g, ' | ')
            + ` [bag at start: ${bagAtStart};${motionText()}; log: ${String(bot.output ?? '').replace(/\n/g, ' | ').slice(-1500)}]`;
        assert.ok(['ok', 'partial'].includes(result.status), said);
        assert.equal(farmlandLeft(), FARMLAND, `farmland trampled (${trampled()}): ${said}`);
        assert.match(result.text, /The harvest, to the field's chest: Put away/, said);

        // What is really in each chest: opened by the test's own hands from in front of it, off the field.
        const kept = { wheat: have('wheat'), wheat_seeds: have('wheat_seeds'), carrot: have('carrot'), beetroot: have('beetroot'), eat: have('carrot') + have('beetroot') };
        const growing = name => cells.filter(c => raw(c.x, Y + 1, c.z)?.name === name).length;
        const wheatCells = growing('wheat'), carrotCells = growing('carrots');
        const holds = async chest => {
            if (bot.currentWindow) bot.closeWindow(bot.currentWindow);
            await cmd(`tp ${NAME} ${chest.x + 0.5} ${chest.y} ${chest.z + 2.5} 180 0`);
            await delay(800);
            const open = () => rawOpen(bot.blockAt(new Vec3(chest.x, chest.y, chest.z)));
            const window = await open().catch(async () => { await delay(1000); return open(); });
            try {
                const out = {};
                for (let i = 0; i < window.inventoryStart; i++) { const item = window.slots[i]; if (item?.name) out[item.name] = (out[item.name] ?? 0) + item.count; }
                return out;
            } finally { window.close(); await delay(400); }
        };
        const plants = await holds(PLANTS), food = await holds(FOOD), anything = await holds(ANYTHING);
        assert.equal(plants.wheat, X1 - X0 + 1, `all the wheat went to the chest for plants: ${JSON.stringify(plants)} ${said}`);
        assert.equal(kept.wheat, 0, 'none of it kept');
        assert.equal(kept.wheat_seeds, Math.min(wheatCells, kept.wheat_seeds + (plants.wheat_seeds ?? 0)),
            `seed kept for each cell of wheat, the rest stored: ${JSON.stringify(plants)} ${said}`);
        assert.equal(food.wheat ?? 0, 0, 'no wheat in the chest for food');
        assert.equal(plants.carrot ?? 0, 0, 'carrots are food, not plants');
        const stored = (food.carrot ?? 0) + (food.beetroot ?? 0);
        const bag = `carrot ${kept.carrot}, beetroot ${kept.beetroot} then; carrot ${have('carrot')}, beetroot ${have('beetroot')}, food ${bot.food} now; meals: ${meals.join(', ') || 'none'}`;
        // Food: 16 in all, or a carrot for each carrot cell when there are more (seed to sow the field again),
        // as far as the carrots go: with fewer carrots than cells, all are kept and other food tops them up to 16.
        const carrotsHeld = kept.carrot + (food.carrot ?? 0);
        const meant = Math.min(kept.eat + stored, Math.max(16, Math.min(carrotCells, carrotsHeld)));
        assert.equal(kept.eat, meant, `food kept, 16 in all or a carrot for each of ${carrotCells} carrot cells, the rest stored: kept ${kept.eat} (${bag}), stored ${JSON.stringify(food)}: ${said}`);
        assert.ok(stored > 0, `the food the bot doesn't keep went to the chest for food: ${JSON.stringify(food)}`);
        assert.deepEqual(anything, {}, 'the chest for anything is left alone');
        return { text: result.text, dropped, ...(motion.length ? { motion } : {}) };
    });

    await step('a ripe crop whose first dig fails is cut on a later pass of the round, and replanted', async () => {
        await reset({ kit: ['wheat_seeds 2'] });
        // The dig of one ripe wheat fails once, as a dig the server cuts short does.
        const FAILS = { x: 5, y: Y + 1, z: -2 };
        const dig = bot.dig;
        let failed = 0;
        bot.dig = function (target, ...rest) {
            const { x, y, z } = target?.position ?? {};
            if (!failed && x === FAILS.x && y === FAILS.y && z === FAILS.z) {
                failed++;
                return Promise.reject(new Error('Digging aborted'));
            }
            return dig.call(this, target, ...rest);
        };
        try {
            const book = createFieldBook({ scope: 'live' });
            const result = await act('test:tend', () => tendField(bot, { book, behind: { asked: true, by: 'Alex' }, name: NAME, memory: agent.worldMemory }));
            assert.equal(failed, 1, 'the dig of that wheat failed once');
            assert.ok(['ok', 'partial'].includes(result.status), result.text);
            checkWheatRow(result.text, 2);
            return { text: result.text };
        } finally {
            bot.dig = dig;
        }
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
    bot?.quit();
    await stage.stop();
    process.exit(process.exitCode ?? 0);
}
