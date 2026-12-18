// SPDX-License-Identifier: CC0-1.0
// Live scenarios for danger zones (no model calls, free to run).
//   node tests/live/danger_scenarios.js [--edition=java|bedrock] [--port=55933] [--only=<part of a scene's name>]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker and the `bedrock` branch's libraries (stage.js).
//
// The bot runs under strict fair play with world memory and the threat reflexes, as an agent does, with no
// model behind it. Mobs are summoned with commands; the bot notes zones from what it sees and hears, and
// then walks with the travel skill a command would call. What is measured:
//   - a walk across an arena, with no zone and then with one where illagers were seen: how close the
//     walk comes to where they stood, and how much longer it takes;
//   - a walk out of the middle of a zone: straight, and no slower;
//   - the zones an evoker in view, a skeleton aiming at the bot and an explosion heard leave, and where they are;
//   - the lines the model gets: none from a zone. The behavior log says once that the bot saw illagers.
// The test peeks at raw world data to check; the bot never may.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor } from './stage.js';
import { fairPlaySettings, faceExactly } from '../helpers/live_view.js';
import { tempDir } from '../helpers/temp_dir.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const port = Number(arg('port') || 55933);
const NAME = 'Careful';
const ONLY = arg('only');
const results = [];
const step = async (name, fn) => {
    if (ONLY && !new RegExp(ONLY).test(name)) return null;
    const started = Date.now();
    const details = await fn();
    const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
    results.push(result);
    console.log(JSON.stringify(result));
    return result;
};
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const round1 = v => Math.round(v * 10) / 10;

const defaultModes = JSON.parse(readFileSync('profiles/defaults/_default.json', 'utf8')).modes;
const stage = await openStage({ port });
let bot, running = true;
try {
    setSettings({ ...rootSettings, ...stage.settings,
        ...fairPlaySettings(), world_memory: true, threat_reflexes: true, narrate_behavior: false });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { installFairPlay } = await import('../../src/agent/fairplay/install.js');
    const { installWorldMemory } = await import('../../src/agent/memory/index.js');
    const { memoryLinks } = await import('../../src/agent/library/memory_links.js');
    const { installThreatReflexes } = await import('../../src/agent/reflexes/install.js');
    const { placeCostAt } = await import('../../src/agent/library/place_costs.js');
    const skills = await import('../../src/agent/library/skills.js');
    const world = await import('../../src/agent/library/world.js');
    const { editionOf } = await import('../../src/agent/edition/index.js');

    bot = initBot(NAME);
    // The reflexes on the physics tick, as agent.start installs them right after initBot.
    (await import('../../src/agent/reflexes.js')).installReflexes(bot);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    const cmd = stage.cmd;

    // The parts of a CE agent that skills, fair play and the reflexes use, without a model behind them.
    const messages = [];
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [],
        prompter: { profile: {}, getInitModes: () => defaultModes },
        self_prompter: { isActive: () => false, stopLoop: () => {} },
        openChat: () => {}, handleMessage: (role, text) => messages.push(text),
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    installWorldMemory(agent, { memoryDir: tempDir('danger-memory-'), links: memoryLinks });
    const fair = installFairPlay(agent);
    assert.ok(fair, 'fair play installed');
    // Standing orders given in a scene are kept in a folder of its own, never the bot's real one.
    const reflexes = installThreatReflexes(agent, { ordersDir: tempDir('danger-orders-') });
    assert.ok(reflexes?.zones, 'threat reflexes installed, with danger zones');
    const zones = reflexes.zones;
    bot.on('idle', () => { bot.clearControlStates(); bot.pathfinder.stop(); bot.modes.unPauseAll(); });
    // The agent's update loop: a round of reflexes every 300 ms.
    (async () => {
        while (running) {
            const started = Date.now();
            try { await bot.modes.update(); } catch (error) { console.error('mode update failed:', error); }
            await delay(Math.max(0, 300 - (Date.now() - started)));
        }
    })().catch(error => console.error('the update loop stopped:', error));

    let damage = 0, lastHealth = 20;
    bot.on('health', () => { if (bot.health < lastHealth) damage += lastHealth - bot.health; lastHealth = bot.health; });
    const act = (label, fn) => agent.actions.runAction(label, fn, { timeout: 3 });

    await cmd('difficulty normal');
    await stage.noSpawning();
    await stage.freezeDay();
    // Clear skies for as long as the script runs: a storm dims the daylight routes are priced by, keeps
    // skeletons from burning, and strikes where it likes.
    await cmd('weather clear 1000000');
    await stage.keepLoaded(-40, -40, 40, 40);

    // A flat stone floor with its top at y 69, a wall round the edge, open air above, nothing alive but the bot.
    async function reset({ x = -36.5, z = 0.5, facing = -90, clearZones = true } = {}) {
        await stage.clearEntities();
        await stage.clearEntities();
        await cmd('fill -40 66 -40 40 69 40 stone');
        for (const y of [70, 74, 78]) await cmd(`fill -40 ${y} -40 40 ${y + 3} 40 air`);
        for (const [a, b] of [['-40 70 -40', '40 72 -40'], ['-40 70 40', '40 72 40'], ['-40 70 -40', '-40 72 40'], ['40 70 -40', '40 72 40']])
            await cmd(`fill ${a} ${b} stone`);
        stage.fillsFit();
        await cmd('time set noon');
        await stage.giveEffect(NAME, 'instant_health', 1, 5);
        await stage.giveEffect(NAME, 'saturation', 1, 20);
        await cmd(`tp ${NAME} ${x} 70 ${z} ${facing} 0`);
        await waitFor(() => !agent.actions.executing, 20000, () => `still running ${agent.actions.currentActionLabel}`);
        await agent.actions.stop();
        await delay(2000);
        // Facing the way the scene asks again: the stock idle look-around may have turned the bot meanwhile,
        // and through a player's screen which way it faces decides what it sees.
        await faceExactly(bot, (180 - facing) * Math.PI / 180, 0);
        if (clearZones) zones.clear();
        messages.length = 0;
        bot.modes.behavior_log = '';
        lastHealth = bot.health; damage = 0;
    }

    /** Walks with the travel skill, and says how it went: the time, the track, how close it came to a spot. */
    async function walk(to, { near = null, deadlineMs = 90000 } = {}) {
        const track = [];
        const onMove = () => track.push(bot.entity.position.clone());
        bot.on('move', onMove);
        const started = Date.now();
        let timer;
        const deadline = new Promise(resolve => { timer = setTimeout(() => { agent.requestInterrupt(); resolve({ message: 'deadline' }); }, deadlineMs); });
        const result = await Promise.race([act('test:walk', () => skills.goToPosition(bot, to.x, to.y, to.z, 1)), deadline]);
        clearTimeout(timer);
        bot.off('move', onMove);
        const ms = Date.now() - started;
        const end = bot.entity.position;
        return {
            ms, reached: flat(end, to) <= 2, end: { x: round1(end.x), z: round1(end.z) },
            closest: near ? round1(Math.min(...track.map(p => flat(p, near)))) : null,
            widest: round1(Math.max(...track.map(p => Math.abs(p.z - to.z)))),
            length: round1(track.slice(1).reduce((sum, p, i) => sum + flat(track[i], p), 0)),
            said: (result.message ?? result.text ?? '').trim().slice(0, 200),
        };
    }

    const MIDDLE = { x: 0.5, y: 70, z: 0.5 };
    const ACROSS = { x: 36.5, y: 70, z: 0.5 };
    let control = null;

    // ---- Illagers ----

    await step('with no zone, the walk across the arena goes straight', async () => {
        await reset();
        control = await walk(ACROSS, { near: MIDDLE });
        assert.ok(control.reached, `got there: ${JSON.stringify(control)}`);
        assert.ok(control.closest < 3, `straight past the middle: ${JSON.stringify(control)}`);
        return control;
    });

    await step('illagers in view make a zone, said once in the behavior log and never to the model', async () => {
        await reset();
        await stage.summonStill('pillager', 0.5, 70, 0.5);
        await stage.summonStill('vindicator', 2.5, 70, 3.5);
        const started = Date.now();
        await waitFor(() => zones.list().some(z => z.kind === 'illagers'), 8000, () => JSON.stringify(zones.list()));
        const noticedMs = Date.now() - started;
        await delay(2500);
        const kept = zones.list();
        assert.equal(kept.length, 1, `one zone for both: ${JSON.stringify(kept)}`);
        assert.ok(flat(kept[0], MIDDLE) < 4, 'where they stood');
        assert.equal(bot.modes.behavior_log.match(/keeping away from there/g)?.length, 1, bot.modes.behavior_log);
        assert.equal(messages.length, 0, 'no line to the model');
        // The zone's middle is whichever illager was in view first, which way the bot happened to be looking
        // decides; routes pay most there, and nearly as much where the other one stood.
        const middle = placeCostAt(bot, kept[0].x, kept[0].y, kept[0].z);
        const atEach = [[0, 70, 0], [2, 70, 3]].map(([x, y, z]) => placeCostAt(bot, x, y, z));
        assert.ok(middle > 60 && atEach.every(cost => cost > 50),
            `routes pay to go in (${middle} at its middle, ${atEach.join(' and ')} where they stood; the zone: ${JSON.stringify(kept[0])})`);
        await stage.clearEntities();
        return { noticedMs, zone: { x: round1(kept[0].x), z: round1(kept[0].z), radius: kept[0].radius }, log: bot.modes.behavior_log.trim() };
    });

    await step('the walk across goes round where the illagers were', async () => {
        await reset({ clearZones: false });
        assert.ok(zones.list().some(z => z.kind === 'illagers'), 'the zone is still remembered');
        const round = await walk(ACROSS, { near: MIDDLE });
        assert.ok(round.reached, `got there: ${JSON.stringify(round)}`);
        assert.ok(round.closest >= 16, `kept away from where they stood: ${JSON.stringify(round)}`);
        assert.equal(messages.length, 0, 'no line to the model');
        return { ...round, slower: control ? round1(round.ms / control.ms) : null, longer: control ? round1(round.length / control.length) : null };
    });

    await step('from the middle of the zone, the bot walks straight out', async () => {
        await reset({ x: 4.5, clearZones: false });
        assert.ok(placeCostAt(bot, 4, 70, 0) > 50, 'it stands well inside');
        const out = await walk(ACROSS);
        assert.ok(out.reached, `got out: ${JSON.stringify(out)}`);
        // The way out may join the last of the way round, where that came back in to the far side: a few
        // cells off the line, against the twenty of going round.
        assert.ok(out.widest <= 5, `straight out, not round: ${JSON.stringify(out)}`);
        return out;
    });

    // ---- What else makes a zone ----

    await step('an evoker in view makes a zone, under either edition\'s name for it, and the behavior log calls it an evoker', async () => {
        await reset();
        await stage.giveEffect(NAME, 'resistance', 30, 4); // nothing it conjures can hurt the bot here
        await stage.summonStill('evoker', 0.5, 70, 0.5);
        await waitFor(() => zones.list().some(z => z.kind === 'illagers'), 8000, () => JSON.stringify(zones.list()));
        const zone = zones.list().find(z => z.kind === 'illagers');
        const log = bot.modes.behavior_log.trim();
        await stage.clearEntities();
        assert.ok(flat(zone, MIDDLE) < 4, `where it stood: ${JSON.stringify(zone)}`);
        assert.match(log, /Saw an evoker \(/);
        assert.equal(messages.length, 0, 'no line to the model');
        return { zone: { x: round1(zone.x), z: round1(zone.z), radius: zone.radius }, log };
    });

    await step('a skeleton aiming at the bot leaves a zone where it stood', async () => {
        await reset({ x: -20.5 });
        await stage.summonArcher(-6.5, 70, 0.5);
        const started = Date.now();
        // Said when no zone comes: whether the skeleton is there, in view, and aiming, and where the bot is
        // and faces, so a skeleton out of view can be told apart from one that never drew its bow.
        const why = () => {
            const skeleton = Object.values(bot.entities).find(e => e.name === 'skeleton');
            const eye = bot.entity.position.offset(0, bot.entity.eyeHeight ?? 1.62, 0);
            return JSON.stringify({
                zones: zones.list(), skeleton: skeleton?.position ?? null,
                inView: world.getNearbyEntities(bot, 48).some(e => e.name === 'skeleton' && e.lastSeenAt === undefined),
                aiming: skeleton ? editionOf(bot.registry).isAiming(bot.registry, skeleton, eye) : null,
                bot: bot.entity.position, yaw: Number(bot.entity.yaw.toFixed(2)), health: bot.health, damage,
                action: agent.actions.currentActionLabel ?? null, log: bot.modes.behavior_log.trim().slice(-300),
            });
        };
        await waitFor(() => zones.list().some(z => z.kind === 'archer'), 15000, why);
        const zone = zones.list().find(z => z.kind === 'archer');
        const skeleton = Object.values(bot.entities).find(e => e.name === 'skeleton');
        const off = skeleton ? round1(flat(zone, skeleton.position)) : null;
        await stage.clearEntities();
        assert.ok(off !== null && off < 4, `at the skeleton: ${off} blocks off`);
        return { noticedMs: Date.now() - started, off, damage };
    });

    await step('an explosion heard leaves a zone where it was heard, wide enough to hold where it was', async () => {
        await reset({ x: -20.5 });
        // 13 blocks east: inside fair play's hearing (16 blocks), and what hearing calls "near" (10 to 20).
        const spot = { x: -7.5, y: 70, z: 0.5 };
        await stage.blast(spot.x, 70, spot.z);
        await waitFor(() => zones.list().some(z => z.kind === 'explosion'), 6000, () => `no zone: ${JSON.stringify(zones.list())}`);
        const zone = zones.list().find(z => z.kind === 'explosion');
        const off = round1(flat(zone, spot));
        assert.ok(off < zone.radius, `the real spot is inside the zone: ${off} blocks off, radius ${zone.radius}`);
        return { off, radius: zone.radius, messages: messages.length };
    });

    await step('after all of that, the bot issued no command of its own', () => {
        stage.sentNoCommand(bot);
    });
    console.log(JSON.stringify({ status: 'passed', steps: results.length }));
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: results.length }));
    process.exitCode = 1;
} finally {
    running = false;
    bot?.quit();
    await stage.stop();
    process.exit(process.exitCode ?? 0);
}
