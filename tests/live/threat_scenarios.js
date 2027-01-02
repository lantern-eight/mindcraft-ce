// SPDX-License-Identifier: CC0-1.0
// Live scenarios for the creeper reflex (no model calls, free to run).
//   node tests/live/threat_scenarios.js [--edition=java|bedrock] [--port=55931] [--runs=5] [--only=<part of a scene's name>] [--repeat=10]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// The bot runs under strict fair play with world memory, its reflexes ticking as an agent's do, and no
// model behind it. Each scene summons creepers with commands and checks what the bot does: that it reads a
// lit fuse off the server, how fast it takes its first step away, how far it is when the creeper goes off,
// that it takes no damage, that a creeper that keeps following is dealt with in a few rounds and the model is
// told once, and that other mobs don't set it off. The last scenes are the fight's, not a creeper's: a mob goes for the
// second bot, standing in as another player, and the bot stands up for them (`defend_friends`) or has reason not to. The test peeks at raw world data to check (where the
// creeper really is, when it explodes); the bot never may.
//
// A lit creeper is summoned through the stage, which says what each edition's console can make of one. On
// Java it stands without its wits, with a blast that reaches nothing, so a blast that catches the bot does
// it no harm; a scene counts it as a failure all the same, by how far off the bot was. Where a scene needs
// it, it is silent, or burns for 10 s. On Bedrock every lit creeper is the game's own: it hisses, burns for
// 1.5 s and blasts at full strength, so there the bot is in real danger in every scene.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { traceOf } from './trace.js';
import { openStage, delay, waitFor, EDITION } from './stage.js';
import { repeated } from '../helpers/step_repeat.js';
import { fairPlaySettings, faceToward, lookRound, LIVE_VIEW, LIVE_TURN, faceExactly } from '../helpers/live_view.js';
import { recorderOf } from '../../src/agent/memory/handle.js';
import { tempDir } from '../helpers/temp_dir.js';
import { TOO_HUNGRY } from '../../src/agent/fairplay/hungry_legs.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const port = Number(arg('port') || 55931);
const RUNS = Number(arg('runs') || 5);
const NAME = 'Wary';
const OTHER = 'Neighbor';
const results = [];
const ONLY = arg('only'); // run only the scenes whose name has this in it
// Every scene runs, and the failures are listed at the end: each one is its own question.
const step = async (name, fn) => {
    if (ONLY && !new RegExp(ONLY).test(name)) return null;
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
    return result;
};
const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// What the two editions do differently here, each with its reason.
const BY_EDITION = {
    java: {
        // How far ahead of a walking bot a creeper is summoned to stand 2 blocks before it: the console's
        // line is in the world within a tick.
        ahead: 2,
        piglin: 'zombified_piglin',
    },
    bedrock: {
        // A console line takes a few tenths of a second to reach the world, and the bot walks on meanwhile.
        ahead: 4,
        piglin: 'zombie_pigman',
    },
}[EDITION];

const defaultModes = JSON.parse(readFileSync('profiles/defaults/_default.json', 'utf8')).modes;
const stage = await openStage({ port });
let bot, other, trace, running = true;
try {
    setSettings({ ...rootSettings, ...stage.settings,
        ...fairPlaySettings(), world_memory: true, threat_reflexes: true, narrate_behavior: false });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { installThreatReflexes } = await import('../../src/agent/reflexes/install.js');
    const { installDefendFriends } = await import('../../src/agent/defend_friends/index.js');
    const { editionOf } = await import('../../src/agent/edition/index.js');
    const skills = await import('../../src/agent/library/skills.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    // Another player, for a creeper to light next to and for the bot to walk to. Nothing here is about its
    // health: no blast hurts it.
    trace = traceOf(bot);
    other = initBot(OTHER);
    other.on('error', error => console.error('Other bot error:', error.message));
    await stage.join(other);
    const cmd = stage.cmd;
    await stage.giveEffect(OTHER, 'resistance', 30000, 4);

    // The parts of an agent the reflexes use, without a model behind them. A message to the model is kept.
    const messages = [];
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [],
        // The reflexes a default profile turns on and off (cowardice off, self_defense on, and so on).
        prompter: { profile: {}, getInitModes: () => defaultModes },
        openChat: () => {}, handleMessage: (role, text) => messages.push(text),
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    // CE's reflexes on the physics tick, the module a start sets up before fair play.
    (await import('../../src/agent/tick_reflexes/index.js')).installTickReflexes(agent);
    const fair = fairPlayAsAtStart(agent, { memoryDir: tempDir('threat-memory-') });
    assert.ok(fair, 'fair play installed');
    // Standing orders given in a scene are kept in a folder of its own, never the bot's real one.
    const reflexes = installThreatReflexes(agent, { ordersDir: tempDir('threat-orders-') });
    assert.ok(reflexes, 'threat reflexes installed');
    bot.on('idle', () => { bot.clearControlStates(); bot.pathfinder.stop(); bot.modes.unPauseAll(); });
    // The agent's update loop: a round of reflexes every 300 ms.
    (async () => {
        while (running) {
            const started = Date.now();
            try { await bot.modes.update(); } catch (error) { console.error('mode update failed:', error); }
            await delay(Math.max(0, 300 - (Date.now() - started)));
        }
    })().catch(error => console.error('the update loop stopped:', error));

    // What the reflex reports, what the server really does, and how the bot's health goes.
    const events = [];
    bot.on('threat_reflex', event => {
        // With how far off the creeper really was at that moment, for a failure's message.
        const creeper = Object.values(bot.entities).find(e => e.name === 'creeper');
        events.push(creeper ? { ...event, creeperOff: Number(flat(bot.entity.position, creeper.position).toFixed(1)) } : event);
    });
    // Each blast: when, where the bot was, and where the creeper was (the blast's own middle once the creeper
    // is gone from the bot's world).
    const explosions = [];
    stage.onBlast(bot, middle => {
        const creeper = Object.values(bot.entities).find(e => e.name === 'creeper');
        explosions.push({ at: performance.now(), bot: bot.entity.position.clone(), creeper: creeper?.position.clone() ?? middle ?? null });
    });
    let lowestHealth = 20;
    // Each change of the bot's health in a scene: when, to what, and where the bot stood.
    const healthLog = [];
    bot.on('health', () => {
        lowestHealth = Math.min(lowestHealth, bot.health);
        const p = bot.entity.position;
        healthLog.push([Math.round(performance.now()), Number(bot.health.toFixed(1)), `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`]);
    });
    // A scene's story, for a failure's message: what the reflex reported, how the bot's health went, and each
    // blast with how far off the bot was.
    const story = () => JSON.stringify({
        events: events.filter(e => e.event !== 'step' || e === events.find(first => first.event === 'step')).map(e => [Math.round(e.at), e.event, e.stance ?? e.how ?? e.subject, e.ended, e.key].filter(v => v !== undefined)),
        health: healthLog,
        blasts: explosions.map(x => ({ at: Math.round(x.at), blocksOff: x.creeper ? Number(flat(x.bot, x.creeper).toFixed(1)) : null })),
        bot: bot.entity.position,
    });
    const creeperSpawns = [];
    bot.on('entitySpawn', entity => { if (entity.name === 'creeper') creeperSpawns.push({ at: performance.now(), id: entity.id }); });
    const rawCreeper = () => Object.values(bot.entities).find(e => e.name === 'creeper') ?? null;
    const act = (label, fn) => agent.actions.runAction(label, fn, { timeout: 2 });

    await cmd('difficulty easy');
    await stage.noSpawning();
    await stage.freezeDay();
    // Clear skies for as long as the script runs: a storm dims the daylight routes are priced by, keeps
    // skeletons from burning, and strikes where it likes.
    await cmd('weather clear 1000000');
    await stage.keepLoaded(-40, -40, 40, 40);

    // A flat stone floor with its top at y 69, open air above, nothing alive but the two players.
    // A look all round, recorded: through a player's screen world memory would otherwise keep what was
    // there before a scene built something behind the bot, open ground where a wall now stands, and the
    // reflexes would plan by it. Seeing all around, the bot sees it all at once anyway.
    const lookAbout = async () => {
        if (LIVE_VIEW !== 'all') await lookRound(bot, () => recorderOf(agent).tick({ budgetMs: Infinity }));
    };
    /** Too hungry to sprint (6 food or less), without starving, or fed. */
    async function setHunger(hungry) {
        const right = () => (hungry ? bot.food <= TOO_HUNGRY && bot.food > 0 : bot.food > 17);
        for (let tries = 0; !right(); tries++) {
            assert.ok(tries < 5, `its food stands at ${bot.food}`);
            if (!hungry || bot.food === 0) {
                await stage.giveEffect(NAME, 'saturation', 5, 10);
                await waitFor(() => bot.food === 20, 8000, () => `its food stands at ${bot.food}`);
            }
            if (hungry) {
                await stage.giveEffect(NAME, 'hunger', 60, 60);
                await waitFor(() => bot.food <= TOO_HUNGRY, 40000, () => `its food stands at ${bot.food}`);
            }
            await stage.clearEffects(NAME);
            await delay(500);
        }
    }

    async function reset({ x = 0.5, z = 0.5, facing = -90, hungry = false } = {}) {
        await stage.clearEntities();
        // Again, for the loot the mobs just killed dropped. Left lying, a creeper's gunpowder drew the bot over
        // to pick it up in the next scene (item_collecting), toward that scene's creeper.
        await stage.clearEntities();
        // A fill may change at most 32768 blocks, so the air goes in in slices.
        await cmd('fill -40 66 -40 40 69 40 stone');
        for (const y of [70, 74, 78]) await cmd(`fill -40 ${y} -40 40 ${y + 3} 40 air`);
        // A wall round the edge: past it the floor drops away, which no scene is about.
        for (const [a, b] of [['-40 70 -40', '40 72 -40'], ['-40 70 40', '40 72 40'], ['-40 70 -40', '-40 72 40'], ['40 70 -40', '40 72 40']])
            await cmd(`fill ${a} ${b} stone`);
        stage.fillsFit();
        await cmd(`clear ${NAME}`);
        await stage.clearEffects(NAME);
        await stage.giveEffect(NAME, 'instant_health', 1, 5);
        await setHunger(hungry);
        // Idle before the bot is put on its spot, and on it still once the last scene's hold has ended: a move
        // still running took it off again. Once the bot began a creeper scene against the arena's east wall,
        // 19 blocks from its spot and past where the creeper came in, so the creeper came at it from behind,
        // unseen, and hissed with no way left to run.
        await agent.actions.stop(); // what the last scene left the bot doing, if it ended part way
        await waitFor(() => !agent.actions.executing, 15000, () => `still running ${agent.actions.currentActionLabel}`);
        await cmd(`tp ${NAME} ${x} 70 ${z} ${facing} 0`);
        await cmd(`tp ${OTHER} 30.5 70 30.5`);
        await waitFor(() => !agent.actions.executing, 15000, () => `still running ${agent.actions.currentActionLabel}`);
        await delay(2000); // the hold from the last scene has ended, and the bot has looked around
        if (flat(bot.entity.position, { x, z }) > 1) {
            console.log(`The bot was off its spot after the reset, at ${bot.entity.position}: put back.`);
            await cmd(`tp ${NAME} ${x} 70 ${z} ${facing} 0`);
            await delay(500);
        }
        assert.ok(flat(bot.entity.position, { x, z }) <= 1, `the bot is on its spot: ${bot.entity.position}`);
        // Facing the way the scene asks again: the stock idle look-around may have turned the bot meanwhile,
        // and through a player's screen which way it faces decides what it sees.
        await faceExactly(bot, (180 - facing) * Math.PI / 180, 0);
        events.length = 0; explosions.length = 0; creeperSpawns.length = 0; messages.length = 0;
        reflexes.creeper.picture.clear();
        reflexes.zones?.clear(); // each scene starts with no danger remembered from the last one's blast
        reflexes.glance?.clear(); // nor a look back from the last one's back-off, which would turn the bot
        lowestHealth = bot.health;
        healthLog.length = 0;
    }
    // Waits for the reflex to finish, and then for 2 s more in which it starts nothing new.
    async function settle(ms = 10000) {
        await waitFor(() => events.some(e => e.event === 'done'), ms, () => JSON.stringify(events));
        let quietSince = Date.now(), seen = events.length;
        await waitFor(() => {
            if (events.length !== seen || agent.actions.currentActionLabel === 'mode:creeper_safety') { seen = events.length; quietSince = Date.now(); }
            return Date.now() - quietSince > 2000;
        }, ms + 10000, () => JSON.stringify(events));
    }
    const firstStepAfter = (from, kind) => {
        const stepEvent = events.find(e => e.event === 'step' && e.at >= from);
        return stepEvent ? { ms: Math.round(stepEvent.at - from), how: stepEvent.how, kind } : null;
    };
    // The bot's distance to a spot, kept up over a stretch of time: its lowest after a given moment.
    function watchDistance(spot) {
        const seen = [];
        const listener = () => seen.push({ at: Date.now(), d: flat(bot.entity.position, spot) });
        bot.on('move', listener);
        return { stop: () => bot.off('move', listener), seen };
    }

    await waitFor(() => fair.wiring && fair.wiring.status !== 'skipped', 12000, () => `the wiring check said: ${fair.wiring?.reason}`);

    await step('seam: a creeper lit 5 blocks away is seen lit, and the bot backs off from it', async () => {
        await reset({ facing: 90 }); // facing west, at where the creeper will be
        await stage.litCreeper(-4.5, 70, 0.5, { long: true });
        await waitFor(() => rawCreeper(), 5000, () => 'no creeper arrived');
        await waitFor(() => editionOf(bot.registry).isFusing(bot.registry, rawCreeper() ?? {}), 2000, () => `its fuse was never seen lit: ${JSON.stringify(rawCreeper()?.metadata)}`);
        await settle();
        const decided = events.find(e => e.event === 'decided');
        assert.equal(decided?.stance, 'back_off', JSON.stringify(events.filter(e => e.event !== 'step')));
        return { decidedOn: decided.key, heard: events.some(e => e.event === 'heard' && e.subject !== 'explosion') };
    });

    const sightTimes = [], hissTimes = [];

    // How far off the bot is when a creeper lit 2 blocks away goes off. A creeper's blast hurts up to 6 blocks
    // off. Turning at once, the bot sprints away at once, and ends 8 or 9 off. At a player's turning speed it
    // backs away while its head comes round (a second, most of the fuse) and sprints after: 7 to 8 off, and
    // now and then a little under 7.
    // Too hungry to sprint it walks the whole way, and has to be past the blast's reach all the same.
    const LIT_CLEAR = LIVE_TURN === 'instant' ? 7 : 6.5, WALKED_CLEAR = 6;
    for (const [run, hungry] of [...Array(RUNS).keys()].map(i => [i + 1, false]).concat([[1, true], [2, true]])) {
        const clear = hungry ? WALKED_CLEAR : LIT_CLEAR;
        await step(`${hungry ? 'too hungry to sprint, ' : ''}seen lit 2 blocks away (the game's fuse; silent, so seen only, where the console can make it so), run ${run}: first step within 600 ms, ${clear} or more blocks off when it goes off, no damage`, async () => {
            await reset({ facing: 90, hungry }); // facing west, at where the creeper will be
            const creeper = await stage.litCreeper(-1.5, 70, 0.5, { silent: true });
            await waitFor(() => explosions.length > 0, 6000, () => JSON.stringify(events));
            // From the moment the bot could know of it: the creeper's arrival, or its hiss if that came first.
            const hissed = events.find(e => e.event === 'heard' && e.subject !== 'explosion');
            const spawned = Math.min(creeperSpawns[0]?.at ?? Infinity, hissed?.at ?? Infinity);
            const first = firstStepAfter(spawned, 'sight');
            assert.ok(first, `it stepped away: it stood at ${bot.entity.position}, events ${JSON.stringify(events.filter(e => e.event !== 'step'))}`);
            // Its hiss isn't heard, where the console could take it away: there the bot goes by sight alone.
            // The blast is the world's sound, not the creeper's, and is heard.
            if (creeper.silent) assert.ok(!hissed, 'a silent creeper is not heard');
            const off = flat(explosions[0].bot, explosions[0].creeper ?? { x: -1.5, z: 0.5 });
            if (hungry) assert.ok(bot.food <= TOO_HUNGRY && !bot.getControlState('sprint'), `food ${bot.food}`);
            assert.ok(off >= clear, `it was ${off.toFixed(1)} blocks off when it went off`);
            await delay(1000); // what the blast did to the bot has reached it
            assert.equal(lowestHealth, 20, 'no damage');
            sightTimes.push(first.ms);
            return { firstStepMs: first.ms, how: first.how, blocksOffAtBlast: Number(off.toFixed(1)) };
        });
    }

    for (let run = 1; run <= RUNS; run++) {
        await step(`heard around a corner (never seen), run ${run}: first step within 300 ms of the hiss, no damage, and it doesn't walk back`, async () => {
            await reset();
            await cmd('fill 2 70 -6 2 73 6 stone'); // a wall between the bot and the creeper
            await delay(1500);
            await stage.litCreeper(4.5, 70, 0.5, { long: true });
            await waitFor(() => events.some(e => e.event === 'done'), 8000, () => JSON.stringify(events));
            const heard = events.find(e => e.event === 'heard' && e.subject !== 'explosion');
            assert.ok(heard, 'it heard the hiss');
            const first = firstStepAfter(heard.at, 'hiss');
            assert.ok(first, 'it stepped away');
            const decided = events.find(e => e.event === 'decided');
            assert.equal(decided.stance, 'back_off');
            assert.match(decided.key, /^heard:/, 'from the hiss alone: it never saw the creeper');
            // The bot must not walk back toward it, while it burns or once it has gone off.
            const creeperAt = { x: 4.5, z: 0.5 };
            const afterBackOff = flat(bot.entity.position, creeperAt);
            const watch = watchDistance(creeperAt);
            await delay(6000);
            watch.stop();
            const closest = Math.min(afterBackOff, ...watch.seen.map(s => s.d));
            assert.ok(closest >= afterBackOff - 1, `it came back to ${closest.toFixed(1)} blocks after backing off to ${afterBackOff.toFixed(1)}`);
            assert.ok(afterBackOff >= 7, `it backed off to ${afterBackOff.toFixed(1)} blocks`);
            assert.equal(lowestHealth, 20, 'no damage');
            hissTimes.push(first.ms);
            return { firstStepMs: first.ms, how: first.how, backedOffTo: Number(afterBackOff.toFixed(1)), closestAfter: Number(closest.toFixed(1)) };
        });
    }

    await step('reaction times over the runs (medians): from a hiss within 300 ms, from a sighting within 600 ms', () => {
        assert.ok(hissTimes.length && sightTimes.length, 'the timing runs passed');
        const hiss = median(hissTimes), sight = median(sightTimes);
        assert.ok(hiss <= 300, `median ${hiss} ms from a hiss`);
        assert.ok(sight <= 600, `median ${sight} ms from a sighting`);
        return { hissMedianMs: hiss, hissMs: hissTimes, sightMedianMs: sight, sightMs: sightTimes };
    });

    await step('a lit creeper on a 2-block ledge, with no path up to it: the bot backs off anyway', async () => {
        await reset();
        await cmd('fill 2 70 -1 4 71 1 stone');
        await delay(1000);
        await stage.litCreeper(3.5, 72, 0.5, { long: true });
        await settle();
        const away = flat(bot.entity.position, { x: 3.5, z: 0.5 });
        assert.ok(away >= 7, `it ended ${away.toFixed(1)} blocks away: ${JSON.stringify(events.filter(e => e.event !== 'step'))}`);
        return { endedBlocksAway: Number(away.toFixed(1)) };
    });

    await step('a creeper lit next to another player: the bot backs off from it', async () => {
        await reset();
        await cmd(`tp ${OTHER} 5.5 70 3.5`);
        await delay(1000);
        await stage.litCreeper(5.5, 70, 1.5, { long: true });
        await settle();
        const away = flat(bot.entity.position, { x: 5.5, z: 1.5 });
        assert.ok(away >= 7, `it ended ${away.toFixed(1)} blocks away: ${JSON.stringify(events.filter(e => e.event !== 'step'))}`);
        return { endedBlocksAway: Number(away.toFixed(1)), heard: events.some(e => e.event === 'heard' && e.subject !== 'explosion') };
    });

    await step('while walking to a player: the bot still backs off, and the model is told once', async () => {
        await reset();
        await cmd(`tp ${OTHER} 25.5 70 0.5`);
        await delay(1000);
        const walk = act('action:goToPlayer', () => skills.goToPlayer(bot, OTHER));
        await waitFor(() => bot.entity.position.x > 3, 8000);
        const ahead = bot.entity.position.offset(BY_EDITION.ahead, 0, 0);
        await stage.litCreeper(Number(ahead.x.toFixed(1)), 70, Number(ahead.z.toFixed(1)), { long: true, silent: true });
        await waitFor(() => events.some(e => e.event === 'done'), 8000, () => JSON.stringify(events));
        const walked = await walk;
        assert.equal(walked.interrupted, true, 'the walk was stopped');
        const away = flat(bot.entity.position, ahead);
        assert.ok(away >= 7, `it ended ${away.toFixed(1)} blocks away: ${JSON.stringify(events.filter(e => e.event !== 'step'))}`);
        assert.equal(messages.length, 1, messages.join('\n---\n'));
        // Seen lit, or heard first where the console can't silence it.
        assert.match(messages[0], /interrupted by creeper_safety: A creeper (is about to explode|hissed)/);
        return { endedBlocksAway: Number(away.toFixed(1)), message: messages[0].split('\n')[0] };
    });

    await step('during !stay: the bot still backs off', async () => {
        await reset({ facing: 90 }); // facing west, at where the creeper will be
        act('action:stay', () => skills.stay(bot, -1));
        await delay(500);
        await stage.litCreeper(-1.5, 70, 0.5, { long: true, silent: true });
        await settle();
        const away = flat(bot.entity.position, { x: -1.5, z: 0.5 });
        assert.ok(away >= 7, `it ended ${away.toFixed(1)} blocks away: ${JSON.stringify(events.filter(e => e.event !== 'step'))}`);
        return { endedBlocksAway: Number(away.toFixed(1)) };
    });

    await step('a command during a back-off: the back-off finishes first, then the command runs', async () => {
        await reset({ facing: 90 }); // facing west, at where the creeper will be
        await stage.litCreeper(-1.5, 70, 0.5, { long: true, silent: true });
        await waitFor(() => events.some(e => e.event === 'decided'), 4000);
        await delay(100);
        let commandStarted = null;
        const command = act('action:goToPosition', () => { commandStarted = performance.now(); return 'went nowhere'; });
        await waitFor(() => events.some(e => e.event === 'done'), 8000);
        const done = events.find(e => e.event === 'done');
        assert.equal(done.interrupted, false, 'the back-off was not stopped');
        assert.equal(done.ended, 'far enough', JSON.stringify({ events, bot: bot.entity.position }));
        const ran = await command;
        assert.equal(ran.success, true, ran.text);
        assert.ok(commandStarted > done.at, 'the command started after the back-off');
        return { commandWaitedMs: Math.round(commandStarted - done.at) };
    });

    await step('a creeper not lit yet, 5 blocks away, with self_defense on: the bot does not walk toward it', async () => {
        await reset({ facing: 90 }); // facing west, at where the creeper will be
        assert.equal(bot.modes.isOn('self_defense'), true);
        await stage.summonStill('creeper', -4.5, 70, 0.5);
        const watch = watchDistance({ x: -4.5, z: 0.5 });
        await delay(4000);
        watch.stop();
        const closest = Math.min(5, ...watch.seen.map(s => s.d));
        assert.ok(closest >= 4.5, `it came to ${closest.toFixed(1)} blocks`);
        assert.equal(events.filter(e => e.event === 'decided').length, 0, 'past 3 blocks and not lit: left alone');
        return { closest: Number(closest.toFixed(1)) };
    });

    await step('backing off with lava straight behind: it turns aside, never stands in lava, takes no damage', async () => {
        await reset({ facing: 90 }); // facing west, at where the creeper will be
        await cmd('fill 1 69 -1 4 69 1 lava');
        // The bot has seen the lava and the ground round it: it looks round, recorded (through a player's
        // screen the ground to either side is otherwise unknown, and no step aside is safe), looks at the lava,
        // and back to where the creeper will be.
        await lookAbout();
        await bot.look(-Math.PI / 2, -0.5, true);
        await delay(1000);
        await bot.look(Math.PI / 2, 0, true);
        let inLava = false;
        const check = () => { if (/lava/.test(bot.blockAt(bot.entity.position.floored())?.name ?? '')) inLava = true; };
        bot.on('move', check);
        // The creeper is lit 6.6 blocks off, past a blast's reach: what is checked is the way the bot takes, not how
        // fast it is, and where a console can't make a fuse long, the creeper goes off as the bot sets out. Its first
        // steps aside, on keys that go only eight ways, can bring it a little nearer.
        await stage.litCreeper(-6.1, 70, 0.5, { long: true, silent: true });
        await waitFor(() => events.some(e => e.event === 'done'), 8000, () => JSON.stringify(events));
        await delay(1000); // what a blast did to the bot has reached it
        bot.off('move', check);
        assert.equal(inLava, false, `it stepped into lava: ${story()}`);
        assert.equal(lowestHealth, 20, `no damage: ${story()}`);
        assert.equal(bot.modes.isOn('self_preservation'), true);
        const away = flat(bot.entity.position, { x: -6.1, z: 0.5 });
        assert.ok(away >= 7, `it ended ${away.toFixed(1)} blocks away: ${story()}`);
        const decidedAt = events.find(e => e.event === 'decided')?.at, steppedAt = events.find(e => e.event === 'step')?.at;
        return { endedBlocksAway: Number(away.toFixed(1)), firstStep: events.find(e => e.event === 'step')?.how, firstStepMs: Math.round(steppedAt - decidedAt) };
    });

    // Cornered: a dead end one block wide, walls to the north, south and east of the bot, and a lit creeper
    // in its mouth, a real blast. There is nowhere to run; with a shield the bot faces the blast behind it
    // (a shield faced at an explosion stops it), without one the damage is what cornering costs.
    const OFF_HAND_SLOT = 45; // mineflayer's slot for the off-hand, on both editions
    for (const shield of [false, true]) {
        await step(`cornered in a dead end by a lit creeper${shield ? ', with a shield it is given: it faces the blast behind the shield, no damage' : ', no shield: the damage it takes'}`, async () => {
            await reset({ facing: 90 }); // facing west, at where the creeper will be
            for (const wall of ['-2 70 -1 1 71 -1', '-2 70 1 1 71 1', '1 70 0 1 71 0']) await cmd(`fill ${wall} stone`);
            if (shield) await cmd(`give ${NAME} shield`);
            await delay(1500);
            await lookAbout(); // the bot sees the dead end it stands in
            // Facing the mouth again: the idle look-around may have turned the bot to the walls meanwhile, and
            // through a player's screen a silent creeper behind it is neither seen nor heard.
            await faceToward(bot, { x: -1.5, y: 71.6, z: 0.5 });
            await stage.litCreeper(-1.5, 70, 0.5, { silent: true, harmless: false });
            const facingAtSummon = [Math.round(bot.entity.yaw * 180 / Math.PI), Math.round(bot.entity.pitch * 180 / Math.PI)];
            await waitFor(() => explosions.length > 0, 6000, () => JSON.stringify(events));
            await delay(1000);
            const raised = events.filter(e => e.event === 'shield').length;
            const offHand = bot.inventory.slots[OFF_HAND_SLOT]?.name ?? null;
            if (shield) {
                assert.equal(offHand, 'shield', `the shield was put in the off-hand: it stood at ${bot.entity.position}, facing ${facingAtSummon} at the summon, events ${JSON.stringify(events.filter(e => e.event !== 'step'))}`);
                assert.ok(raised > 0, `the shield went up: ${JSON.stringify(events)}`);
                assert.equal(lowestHealth, 20, `no damage behind the shield (lowest health ${lowestHealth}): ${JSON.stringify(events.map(e => ({ ...e, at: Math.round(e.at) })))}`);
            } else {
                assert.equal(raised, 0);
            }
            return { damage: Number((20 - lowestHealth).toFixed(1)), raised };
        });
    }

    // A creeper with its own mind, following the bot. The bot is "busy" (staying), as if the model had
    // given it something to do; after each back-off the model is assumed to start it again.
    async function chase({ sword, hungry = false }) {
        await reset({ x: 20.5, hungry }); // with room to the west to leave it behind
        if (sword) await cmd(`give ${NAME} stone_sword`);
        await delay(500);
        let keepBusy = true;
        const busy = () => { if (keepBusy && !agent.actions.executing) act('action:stay', () => skills.stay(bot, -1)); };
        const restart = event => { if (event.event === 'done') setTimeout(busy, 1700); };
        bot.on('threat_reflex', restart);
        busy();
        // Facing east again, where the creeper will come from: in the moment before the bot was set to work, the
        // idle look-around may have turned it, and through a player's screen it then meets the creeper unseen.
        await bot.look(-Math.PI / 2, 0, true);
        await stage.summon('creeper', 30.5, 70, 0.5);
        const started = Date.now();
        // Over when the creeper is dead, when the bot has left it behind, or when it has stopped coming for 10 s with
        // the bot idle.
        let quietSince = Date.now();
        // Left behind: the bot has made its move to leave and stands, and the creeper isn't after it any more. One
        // that is comes straight on at 2.5 blocks a second; one that has lost the bot stands, or strolls about more
        // slowly. A stroll that happens to bring it back within its 16 blocks is a new meeting, not the same chase.
        const LOST_MS = 2000, AFTER_IT = 2;
        const gaps = []; // {at, off}: how far off the creeper was, while the bot has stood since leaving it
        const leftBehind = creeper => {
            const last = events.findLast(e => e.event === 'decided' || e.event === 'done');
            if (last?.event !== 'done' || last.stance !== 'leave') { gaps.length = 0; return false; }
            const at = Date.now(), off = flat(bot.entity.position, creeper.position);
            gaps.push({ at, off });
            while (gaps.length > 1 && at - gaps[1].at >= LOST_MS) gaps.shift();
            const seconds = (at - gaps[0].at) / 1000;
            return seconds * 1000 >= LOST_MS && (gaps[0].off - off) / seconds < AFTER_IT;
        };
        try {
            await waitFor(() => {
                const creeper = rawCreeper();
                if (!creeper || leftBehind(creeper)) return true;
                if (agent.actions.currentActionLabel === 'mode:creeper_safety') quietSince = Date.now();
                return Date.now() - quietSince > 10000 && flat(bot.entity.position, creeper.position) > 10;
            }, 90000, () => JSON.stringify(events.filter(e => e.event !== 'step')).slice(-1500));
        } finally {
            keepBusy = false;
            bot.off('threat_reflex', restart);
            await agent.actions.stop();
        }
        const rounds = events.filter(e => e.event === 'done').length;
        return { rounds, killed: !rawCreeper(), exploded: explosions.length, seconds: Math.round((Date.now() - started) / 1000),
            stances: events.filter(e => e.event === 'decided').map(e => e.stance) };
    }

    // At a player's turning speed a hit takes a turn back to the creeper, and the creeper, coming on meanwhile,
    // is often lit by the time the hit lands: the bot then backs off again until its fuse is out. So a kill of
    // 4 hits takes about a back-off a hit (8 rounds); turning at once, as mineflayer does, it took 5.
    const SWORD_ROUNDS = LIVE_TURN === 'instant' ? 5 : 9;
    // On foot the creeper is seldom outpaced by enough for its fuse to go out between two hits.
    const HUNGRY_SWORD_ROUNDS = SWORD_ROUNDS + 2;
    // A creeper left behind is left within 3 rounds.
    const LEAVE_ROUNDS = 3;
    // A chase's story, for a failure's message: what the reflex reported and heard, the creeper's distance at
    // each, the bot's health, and each blast.
    const told = () => JSON.stringify({
        events: events.filter(e => e.event !== 'step').map(e => [Math.round(e.at), e.event, e.stance ?? e.subject ?? e.why, e.ended, e.creeperOff].filter(v => v != null)),
        health: healthLog,
        blasts: explosions.map(x => ({ at: Math.round(x.at), blocksOff: x.creeper ? Number(flat(x.bot, x.creeper).toFixed(1)) : null })),
    });
    // What a creeper that keeps following comes to, with the bot armed for it: hit until it is dead.
    const metArmed = (outcome, most = SWORD_ROUNDS) => {
        assert.equal(outcome.killed, true, JSON.stringify(outcome));
        assert.ok(outcome.rounds <= most, `${outcome.rounds} rounds: ${told()}`);
    };
    for (const hungry of [false, true]) await step(`${hungry ? 'too hungry to sprint, ' : ''}a following creeper, with a stone sword (4 hits): finished within ${hungry ? HUNGRY_SWORD_ROUNDS : SWORD_ROUNDS} rounds, the model told once, no blast, no damage`, async () => {
        const outcome = await chase({ sword: true, hungry });
        assert.equal(outcome.exploded, 0, `it never went off: ${told()}`);
        metArmed(outcome, hungry ? HUNGRY_SWORD_ROUNDS : SWORD_ROUNDS);
        assert.equal(messages.length, 1, messages.join('\n---\n'));
        assert.equal(lowestHealth, 20, `no damage: ${told()}`);
        return outcome;
    });

    for (const hungry of [false, true]) await step(`${hungry ? 'too hungry to sprint, ' : ''}a following creeper, no weapon: left behind within ${LEAVE_ROUNDS} rounds, the model told once, no blast, no damage`, async () => {
        const outcome = await chase({ sword: false, hungry });
        assert.equal(outcome.exploded, 0, `it never went off: ${told()}`);
        assert.ok(outcome.rounds <= LEAVE_ROUNDS, `${outcome.rounds} rounds: ${told()}`);
        assert.ok(outcome.stances.includes('leave'), JSON.stringify(outcome.stances));
        assert.equal(messages.length, 1, messages.join('\n---\n'));
        assert.equal(lowestHealth, 20, `no damage: ${told()}`);
        return outcome;
    });

    // ---- Standing orders about creepers ----

    await step(`told to fight creepers, with a stone sword: one coming is met with a hit at the first meeting, killed within ${SWORD_ROUNDS} rounds, no blast, no damage`, async () => {
        assert.equal(reflexes.orders.give('creepers', 'fight').ok, true);
        try {
            const outcome = await chase({ sword: true });
            assert.equal(outcome.exploded, 0, `it never went off: ${told()}`);
            // As in the chase: at a player's turning speed, about a back-off a hit.
            metArmed(outcome);
            assert.equal(outcome.stances[0], 'hit_and_step_back', `met at once: ${JSON.stringify(outcome.stances)}, ${told()}`);
            assert.equal(lowestHealth, 20, `no damage: ${told()}`);
            return outcome;
        } finally {
            reflexes.orders.give('creepers', 'default');
        }
    });

    await step('told to flee creepers, though armed: one coming is left behind for good at the first meeting, no blast, no damage', async () => {
        assert.equal(reflexes.orders.give('creepers', 'flee').ok, true);
        try {
            const outcome = await chase({ sword: true });
            assert.equal(outcome.exploded, 0, `it never went off: ${JSON.stringify(events.filter(e => e.event !== 'step').map(e => ({ ...e, at: Math.round(e.at) })))}, blast at ${JSON.stringify(explosions.map(x => ({ at: Math.round(x.at), bot: x.bot, creeper: x.creeper })))}`);
            assert.equal(outcome.stances[0], 'leave', `left at once: ${JSON.stringify(outcome.stances)}`);
            assert.ok(!outcome.stances.includes('hit_and_step_back'), 'never went back in');
            assert.ok(outcome.rounds <= 2, `${outcome.rounds} rounds: ${JSON.stringify(events.filter(e => e.event !== 'step'))}`);
            assert.match(messages[0] ?? '', /leaving it behind, as I was told to\./);
            assert.equal(lowestHealth, 20, 'no damage');
            return outcome;
        } finally {
            reflexes.orders.give('creepers', 'default');
        }
    });

    await step('lightning strikes 12 blocks off: the bot hears no explosion, and the creeper reflex does nothing', async () => {
        await reset();
        await stage.summon('lightning_bolt', 12.5, 70, 0.5);
        await delay(5000);
        const heard = events.filter(e => e.event === 'heard').map(e => e.subject);
        assert.ok(!heard.includes('explosion'), story());
        assert.equal(events.filter(e => e.event === 'decided').length, 0, story());
        assert.equal(explosions.length, 0, 'a bolt is no blast');
        return { heard };
    });

    await step('nuisance: zombies, a skeleton and a spider at night, no creeper: the creeper reflex never interrupts', async () => {
        await reset();
        await cmd('time set midnight');
        await stage.giveEffect(NAME, 'resistance', 60, 4);
        for (const [mob, x, z] of [['zombie', 8, 3], ['zombie', -7, 5], ['skeleton', 12, -6], ['spider', -9, -8], ['zombie', 3, 10]]) {
            // The skeleton is the archer a night brings, bow in hand.
            if (mob === 'skeleton') await stage.summonArcher(x + 0.5, 70, z + 0.5);
            else await stage.summon(mob, x + 0.5, 70, z + 0.5);
        }
        await delay(30000);
        await cmd('time set noon');
        const interruptions = events.filter(e => e.event === 'decided' && e.mode === 'creeper_safety').length;
        assert.equal(interruptions, 0);
        // The other threat reflexes do deal with these mobs (mob_scenarios.js measures them).
        return { interruptionsIn30s: interruptions, otherReflexMoves: events.filter(e => e.event === 'decided' && e.mode !== 'creeper_safety').length };
    });

    // ---- Standing up for the other player (`defend_friends`) ----

    // The bot stands with the other player 12 blocks before it, at night, as a companion or without the setting. The other
    // player does nothing, so a mob's blows would push them across the arena: a nook a block high holds them, over which a mob sees them.
    async function besideOther(fn, { on = true } = {}) {
        await reset(); // facing east
        await cmd('fill 13 70 -1 13 70 1 stone');
        for (const z of [-1, 1]) await cmd(`setblock 12 70 ${z} stone`);
        await cmd(`tp ${OTHER} 12.5 70 0.5`);
        await cmd('time set midnight');
        await stage.giveEffect(NAME, 'resistance', 60, 4);
        const defending = installDefendFriends(agent, { config: { ...rootSettings, defend_friends: on, agent_mode: 'companion' } });
        const fights = () => events.filter(e => e.event === 'decided' && e.mode === 'self_defense').length;
        const mobs = kind => Object.values(bot.entities).filter(e => e.name === kind);
        // The bot, which looks about while it is idle, faces the other player as the mobs come.
        const came = async (kind, count = 1) => {
            await waitFor(() => mobs(kind).length === count, 10000, () => `${mobs(kind).length} of ${count} ${kind} came`);
            await faceExactly(bot, 3 * Math.PI / 2, 0);
        };
        const log = () => bot.modes.behavior_log;
        // Where the mobs are to the bot and to the other player, for a failure's story.
        const watch = setInterval(() => {
            const near = Object.values(bot.entities).filter(e => e.type !== 'player' && flat(e.position, bot.entity.position) < 30);
            if (near.length) trace.note(near.map(e => `${e.name} ${e.id} at ${e.position.x.toFixed(1)},${e.position.z.toFixed(1)}${defending?.of(e) ? ' after them' : ''}`).join(' ') + ` ${OTHER} at ${other.entity.position.x.toFixed(1)},${other.entity.position.z.toFixed(1)}`);
        }, 500);
        try {
            return await fn({ fights, mobs, came, log });
        } finally {
            clearInterval(watch);
            defending?.stop();
            await cmd('time set noon');
        }
    }
    const noFight = async (fights, ms = 10000) => {
        await delay(ms);
        assert.equal(fights(), 0, `it started a fight: ${story()}`);
        return { fights: 0 };
    };
    // For mobs that hit the other player: their blows can knock it along to the bot, and one that near is the bot's own fight.
    const leavesThem = async (kind, { fights, mobs }) => {
        const until = Date.now() + 10000;
        let atThem = false;
        while (Date.now() < until) {
            const about = mobs(kind);
            if (!about.length || about.some(mob => flat(mob.position, bot.entity.position) < 9)) break;
            atThem ||= about.some(mob => flat(mob.position, other.entity.position) < 2);
            assert.equal(fights(), 0, `it started a fight: ${story()}`);
            await delay(100);
        }
        assert.ok(atThem, `no ${kind} got to the other player: ${story()}`);
        return { fights: 0 };
    };

    await step('stand up: a zombie goes for the other player, 12 blocks off: the bot goes and kills it', () => besideOther(async ({ fights, mobs, came, log }) => {
        await cmd(`give ${NAME} stone_sword`);
        await stage.summon('zombie', 11.5, 70, 6.5);
        await came('zombie');
        const from = Date.now();
        await waitFor(() => fights() > 0, 10000, () => `no fight: ${JSON.stringify(mobs('zombie').map(e => [e.position, e.headYaw]))}`);
        const startedAfterMs = Date.now() - from;
        assert.match(log(), new RegExp(`Fighting the zombie .*, which is after ${OTHER}`));
        await waitFor(() => !mobs('zombie').length, 20000, () => `the zombie stands: ${story()}`);
        return { startedAfterMs, killedAfterMs: Date.now() - from };
    }));

    await step('stand up: with the setting off, the same zombie is left to the other player', () => besideOther(async ({ fights, mobs, came }) => {
        await cmd(`give ${NAME} stone_sword`);
        await stage.summon('zombie', 11.5, 70, 6.5);
        await came('zombie');
        return leavesThem('zombie', { fights, mobs });
    }, { on: false }));

    await step('stand up: a zombie goes for the other player behind a wall: out of sight, no fight', () => besideOther(async ({ fights, came }) => {
        await cmd('fill 6 70 -40 6 75 40 stone');
        await delay(4000); // whoever was seen before the wall stood is forgotten
        await cmd(`give ${NAME} stone_sword`);
        await stage.summon('zombie', 11.5, 70, 6.5);
        await came('zombie');
        return noFight(fights);
    }));

    await step('stand up: two zombies go for the other player and the bot has bare hands: more than it can win, no fight', () => besideOther(async ({ fights, mobs, came }) => {
        for (const z of [6.5, -5.5]) await stage.summon('zombie', 11.5, 70, z);
        await came('zombie', 2);
        return leavesThem('zombie', { fights, mobs });
    }));

    await step('stand up: the other player hits a zombified piglin and it hits back: their quarrel, no fight', () => besideOther(async ({ fights, mobs, came }) => {
        await cmd(`give ${NAME} stone_sword`);
        await stage.summon(BY_EDITION.piglin, 10.5, 70, 0.5);
        await came(BY_EDITION.piglin);
        // Both bots run in this one process, which keeps one account of what has turned on its bot (library/mobs.js): what the
        // other one hits would count as after this one.
        other.removeAllListeners('entityHurt');
        const piglin = () => Object.values(other.entities).find(e => e.name === BY_EDITION.piglin);
        await waitFor(piglin, 5000, () => 'the other player sees it');
        for (let i = 0; i < 3; i++) {
            if (!piglin()) break;
            await other.lookAt(piglin().position.offset(0, 1.2, 0), true);
            other.attack(piglin());
            await delay(700);
        }
        const result = await noFight(fights, 8000);
        assert.ok(mobs(BY_EDITION.piglin).length, 'it stands');
        return result;
    }));

    await step('after all of that, the bot sent no command', () => {
        stage.sentNoCommand(bot);
    });
    const failed = results.filter(result => result.status === 'failed');
    console.log(JSON.stringify({ status: failed.length ? 'failed' : 'passed', steps: results.length, failed: failed.map(result => result.name) }));
    if (failed.length) process.exitCode = 1;
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: results.length }));
    process.exitCode = 1;
} finally {
    running = false;
    bot?.quit();
    other?.quit();
    await stage.stop();
    process.exit(process.exitCode ?? 0);
}
