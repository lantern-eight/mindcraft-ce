// SPDX-License-Identifier: CC0-1.0
// Live scenarios for the mob reflex (`mob_safety`), the fight (`self_defense`) and the enderman gaze guard
// (no model calls, free to run).
//   node tests/live/mob_scenarios.js [--edition=java|bedrock] [--port=55932] [--only=<part of a scene's name>] [--repeat=10] [--stock] [--story]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// The bot runs under strict fair play with world memory, its reflexes ticking as an agent's do, and no
// model behind it. Each scene summons mobs with commands and checks what the bot does and what it costs:
// the time from the threat to the first step away, how far it ends up, the damage it takes, and in a night
// full of mobs, how often it is interrupted and how many path searches its reflexes ask for. The first
// scenes check what the edition seam reads off a real server: a mob's target and aim, and the side a hit
// came from. The test peeks at raw world data to check; the bot never may.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, EDITION, GROUND_Y } from './stage.js';
import { traceOf } from './trace.js';
import { repeated } from '../helpers/step_repeat.js';
import { fairPlaySettings, faceToward, lookRound, LIVE_VIEW, LIVE_FAIR, faceExactly } from '../helpers/live_view.js';
import { recorderOf } from '../../src/agent/memory/handle.js';
import { tempDir } from '../helpers/temp_dir.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const port = Number(arg('port') || 55932);
const NAME = 'Wary';
const results = [];
const ONLY = arg('only');
// --stock: no threat reflexes, Mindcraft's own; only the night and standing-by scenes run, to compare.
const STOCK = process.argv.includes('--stock');
// --story: what happened, moment by moment, is told of a scene that passes too.
const STORY = process.argv.includes('--story');
// Every scene runs, and the failures are listed at the end: each one is its own question.
// `skip`, for a scene of its own reason not to run (a mob this game doesn't have): why, or nothing.
const step = async (name, fn, { skip = null } = {}) => {
    if (ONLY && !new RegExp(ONLY).test(name)) return null;
    if (STOCK && !/^(nuisance|standing by)/.test(name)) return null;
    // A hit from something unseen needs a bot that doesn't know what is behind a wall: with fair play off it knows.
    const why = skip ? skip : LIVE_FAIR !== 'off' ? null
        : /by something unseen/.test(name) ? 'with fair play off nothing is unseen' : null;
    if (why) {
        const skipped = { name, status: 'skipped', why };
        results.push(skipped);
        console.log(JSON.stringify(skipped));
        return skipped;
    }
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
    return result;
};
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// A mob's metadata for a message: a Bedrock mob's holds numbers too big for JSON as they are.
const shown = value => JSON.stringify(value, (key, v) => (typeof v === 'bigint' ? Number(v) : v));

// What the two editions do differently here, each with its reason.
const BY_EDITION = {
    // A Java server shows when a mob has picked a target (the aggressive bit of its flags), so a zombie that
    // has none is seen to have none.
    java: { showsTarget: true, throwsFromOverhead: true, griefing: 'mob_griefing' },
    // A Bedrock server shows no mob's target: a mob that always attacks players counts as having come for
    // the bot by its kind, whether it has or not (docs/edition-seam.md, `isAggressive`).
    // It shows no bow drawn either: the shield keeps the beat of the shots heard instead (shot_beat.js).
    // And its frostbite never throws at a target less than three blocks off across the floor, however high it stands.
    bedrock: { showsTarget: false, throwsFromOverhead: false, griefing: 'mobgriefing' },
}[EDITION];

const defaultModes = JSON.parse(readFileSync('profiles/defaults/_default.json', 'utf8')).modes;
const stage = await openStage({ port });
let bot, trace, running = true;
try {
    setSettings({ ...rootSettings, ...stage.settings,
        ...fairPlaySettings(), world_memory: true, threat_reflexes: !STOCK, narrate_behavior: false });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { installThreatReflexes } = await import('../../src/agent/reflexes/install.js');
    const { installGoodNeighbor } = await import('../../src/agent/neighbor/install.js');
    const { editionOf } = await import('../../src/agent/edition/index.js');
    const skills = await import('../../src/agent/library/skills.js');
    const world = await import('../../src/agent/library/world.js');
    const { looksOf } = await import('../../src/agent/perception/look_around.js');
    const { ask } = await import('../../src/agent/framework/index.js');
    const { IN_FLIGHT } = await import('../../src/agent/tick/points.js');
    const { worldQueries } = await import('../../src/agent/library/world_queries.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    trace = traceOf(bot);
    const cmd = stage.cmd;

    const messages = [];
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [],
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
    // The bot's own look, before anything wraps it (fair play paces turns, and a paced turn's steps go
    // through the gaze guard), for the enderman scene's comparison.
    const unguardedLook = bot.look;
    const fair = fairPlayAsAtStart(agent, { memoryDir: tempDir('mob-memory-') });
    assert.ok(LIVE_FAIR === 'off' ? !fair : fair, 'fair play installed as asked');
    // Standing orders given in a scene are kept in a folder of its own, never the bot's real one.
    const reflexes = installThreatReflexes(agent, { ordersDir: tempDir('mob-orders-') });
    assert.ok(STOCK ? !reflexes : reflexes, 'threat reflexes installed, unless --stock');
    // Every path search the reflexes ask for (isClearPath gives the pathfinder 100 ms), counted.
    let pathSearches = 0;
    const getPathTo = bot.pathfinder.getPathTo.bind(bot.pathfinder);
    bot.pathfinder.getPathTo = (movements, goal, timeout) => { if (timeout === 100) pathSearches++; return getPathTo(movements, goal, timeout); };
    bot.on('idle', () => { bot.clearControlStates(); bot.pathfinder.stop(); bot.modes.unPauseAll(); });
    // The agent's update loop: a round of reflexes every 300 ms. How long each round takes is kept.
    const roundMs = [];
    (async () => {
        while (running) {
            const started = Date.now();
            try { await bot.modes.update(); } catch (error) { console.error('mode update failed:', error); }
            roundMs.push(Date.now() - started);
            await delay(Math.max(0, 300 - (Date.now() - started)));
        }
    })().catch(error => console.error('the update loop stopped:', error));

    const events = [];
    bot.on('threat_reflex', event => {
        events.push(event);
        // A failure's account leaves out each step of a move, and where the mobs were.
        if (event.event !== 'step') trace.note(shown({ ...event, at: undefined, from: undefined }));
    });
    bot.on('entitySpawn', entity => { if (entity.name === 'ice_ball' || entity.name === 'arrow') trace.note(`${entity.name} loosed`); });
    let lowestHealth = 20, damage = 0, lastHealth = 20;
    bot.on('health', () => {
        if (bot.health < lastHealth) damage += lastHealth - bot.health;
        lastHealth = bot.health; lowestHealth = Math.min(lowestHealth, bot.health);
    });
    const act = (label, fn) => agent.actions.runAction(label, fn, { timeout: 2 });
    const raw = name => Object.values(bot.entities).filter(e => e.name === name);
    const edition = editionOf(bot.registry);
    // Hits the bot's shield stopped, counted once each.
    let blocked = 0, lastBlock = 0;
    const blocks = []; // when each was heard (performance.now), for a scene's account of its arrows
    await stage.onShieldBlock(bot, () => { if (Date.now() - lastBlock > 100) { lastBlock = Date.now(); blocked++; blocks.push(performance.now()); trace.note('blocked'); } });

    await cmd('difficulty normal');
    await stage.noSpawning();
    await stage.freezeDay();
    // Clear skies for as long as the script runs: a storm dims the daylight routes are priced by, keeps
    // skeletons from burning, and strikes where it likes.
    await cmd('weather clear 1000000');
    await stage.keepLoaded(-40, -40, 40, 40);

    // A flat stone floor with its top at y 69, a wall round the edge, open air above, nothing alive but the bot.
    // A look all round, recorded: through a player's screen world memory would otherwise keep what was
    // there before a scene built or cleared something behind the bot, a wall that is gone or one that is new,
    // and the reflexes would plan by it. Seeing all around, the bot sees it all at once anyway.
    const lookAbout = async () => {
        if (LIVE_VIEW !== 'all') await lookRound(bot, () => recorderOf(agent).tick({ budgetMs: Infinity }));
    };
    async function reset({ x = 0.5, z = 0.5, facing = -90 } = {}) {
        await stage.clearEntities();
        await stage.clearEntities();
        await cmd('fill -40 66 -40 40 69 40 stone');
        for (const y of [70, 74, 78]) await cmd(`fill -40 ${y} -40 40 ${y + 3} 40 air`);
        for (const [a, b] of [['-40 70 -40', '40 72 -40'], ['-40 70 40', '40 72 40'], ['-40 70 -40', '-40 72 40'], ['40 70 -40', '40 72 40']])
            await cmd(`fill ${a} ${b} stone`);
        stage.fillsFit();
        await cmd('time set noon');
        await cmd(`clear ${NAME}`);
        await stage.clearEffects(NAME);
        await stage.giveEffect(NAME, 'instant_health', 1, 5);
        await stage.giveEffect(NAME, 'saturation', 1, 20);
        // What the last scene left running (a reflex backing away, say) is stopped before the bot is put in
        // place: stopped after, it walked on from the new spot, once out past where this scene's walls go up.
        await agent.actions.stop();
        await waitFor(() => !agent.actions.executing, 20000, () => `still running ${agent.actions.currentActionLabel}`);
        await cmd(`tp ${NAME} ${x} 70 ${z} ${facing} 0`);
        await delay(2000);
        await lookAbout();
        const off = Math.hypot(bot.entity.position.x - x, bot.entity.position.z - z);
        assert.ok(off < 1.5, `the bot is where the scene put it (${x}, ${z}), not at (${bot.entity.position.x.toFixed(1)}, ${bot.entity.position.z.toFixed(1)}): `
            + `running ${agent.actions.currentActionLabel || 'nothing'}, ${JSON.stringify(events.slice(-5))}`);
        // Facing the way the scene asks again: the stock idle look-around may have turned the bot meanwhile,
        // and through a player's screen which way it faces decides what it sees.
        await faceExactly(bot, (180 - facing) * Math.PI / 180, 0);
        events.length = 0; messages.length = 0;
        if (reflexes) { reflexes.mob.clear(); reflexes.fight.clear(); reflexes.frost.clear(); reflexes.claims.clear(); reflexes.creeper.picture.clear(); reflexes.glance?.clear(); }
        lowestHealth = lastHealth = bot.health; damage = 0;
    }
    const firstStepAfter = from => events.find(e => e.event === 'step' && e.at >= from);
    const decided = mode => events.filter(e => e.event === 'decided' && (!mode || e.mode === mode));

    // ---- What the edition seam reads off a real server ----

    // Only watching: the reflexes that would deal with a scene's mob are off while it runs.
    const watching = async fn => {
        reflexes.mob.mode.on = false; reflexes.fight.mode.on = false;
        try { return await fn(); } finally { reflexes.mob.mode.on = true; reflexes.fight.mode.on = true; }
    };

    await step(`seam: a zombie that has come for the bot is aggressive; one that can't ${BY_EDITION.showsTarget ? 'is not' : 'counts as aggressive too, by its kind: this server shows no target'}`, () => watching(async () => {
        await reset();
        await stage.giveEffect(NAME, 'resistance', 30, 4);
        // The one held still first: where a console can only slow a mob, it slows every one of the kind there is.
        await stage.summonStill('zombie', 0.5, 70, 12.5);
        await stage.summon('zombie', -6.5, 70, 0.5);
        await waitFor(() => raw('zombie').length === 2, 5000);
        const still = raw('zombie').find(z => z.position.z > 10), coming = raw('zombie').find(z => z !== still);
        const started = Date.now();
        await waitFor(() => edition.isAggressive(bot.registry, coming), 8000, () => shown(coming.metadata));
        assert.equal(edition.isAggressive(bot.registry, still), !BY_EDITION.showsTarget);
        return { aggressiveAfterMs: Date.now() - started };
    }));

    await step('seam: a skeleton taking aim at the bot is seen aiming', () => watching(async () => {
        await reset();
        await stage.summonArcher(0.5, 70, 12.5);
        await stage.giveEffect(NAME, 'resistance', 30, 4);
        await waitFor(() => raw('skeleton').length === 1, 5000);
        const skeleton = raw('skeleton')[0];
        const eye = () => bot.entity.position.offset(0, 1.62, 0);
        const started = Date.now();
        await waitFor(() => edition.isAiming(bot.registry, skeleton, eye()), 10000,
            () => `it was never seen aiming: yaw ${skeleton.yaw}, head ${skeleton.headYaw}, ${shown(skeleton.metadata)}`);
        return { aimingAfterMs: Date.now() - started };
    }));

    await step('seam: a hit from a zombie to the south is felt from the south, whichever way the bot faces', () => watching(async () => {
        const rounds = [];
        for (const facing of [180, -90, 0]) { // the game's yaw: north, east, south
            await reset({ facing });
            await cmd(`tp ${NAME} 0.5 70 0.5 ${facing} 0`);
            await delay(500);
            await stage.summonStill('zombie', 0.5, 70, 3.5);
            await delay(500);
            const felt = [];
            const listener = event => { if (event.event === 'felt') felt.push(event.direction); };
            bot.on('threat_reflex', listener);
            try {
                await stage.hitBy(NAME, 'zombie');
                await waitFor(() => felt.length > 0, 3000, () => 'no hit felt');
            } finally {
                bot.off('threat_reflex', listener);
            }
            const d = felt[0];
            rounds.push({ facing, direction: d && { x: Number(d.x.toFixed(2)), z: Number(d.z.toFixed(2)) } });
            assert.ok(d && d.z > 0.9, `facing ${facing}: felt from ${JSON.stringify(d)}, the zombie is south (+z)`);
        }
        return { rounds };
    }));

    // ---- The mob reflex ----

    await step('two zombies coming: the bot backs away from both, ends 12 or more from each (10 through a player\'s screen), takes little damage', async () => {
        await reset({ facing: 135 }); // facing north-west, between where the two zombies will be
        // Both come for the bot at once (stage.summonTogether). Left to themselves, each zombie picks its target
        // on its own random clock, and one that comes a few seconds after the other finds the first a lone
        // zombie the bot rightly fights. Even set on the bot together, a server that shows a mob's target shows
        // one as having come for the bot a round or more before the other, now and then. So the reflexes and
        // the stock idle look (which turns the bot a random way every few seconds) wait until both are coming,
        // the bot facing between them.
        // They stand 22 degrees either side of where the bot faces, not 45: a player's screen reaches 51 each
        // way, and a zombie that wandered a little off the straight line in from 45 was out of it, so the bot
        // saw one, and rightly fought it. And 6.5 blocks off, inside the 8 within which zombies make a crowd
        // with room to spare: the hit that sets them on the bot knocks them back, and one knocked to 8.1 was no
        // crowd yet. Nearer than that, they reached the bot before it was away.
        // What the bot saw as it first decided: which zombies were in view, and where they and it were.
        let atDecision = null;
        const onDecided = event => {
            if (event.event !== 'decided' || atDecision) return;
            const seen = new Set(world.getNearbyEntities(bot, 48).filter(e => e.lastSeenAt === undefined).map(e => e.id));
            atDecision = { mode: event.mode, yaw: Number(bot.entity.yaw.toFixed(3)), pitch: Number(bot.entity.pitch.toFixed(3)), bot: bot.entity.position.clone(),
                zombies: raw('zombie').map(z => ({ id: z.id, at: z.position.clone(), seen: seen.has(z.id), aggressive: edition.isAggressive(bot.registry, z) })) };
        };
        bot.on('threat_reflex', onDecided);
        reflexes.mob.mode.on = false; reflexes.fight.mode.on = false;
        bot.modes.setOn('idle_staring', false);
        // When the reflexes came on (ms after the zombies were set on the bot), how far each zombie was then, and
        // how many times the scene was set up.
        let spawned, ready;
        try {
            for (let setUps = 1; ; setUps++) {
                await stage.summonTogether('zombie', [[-5.5, 70, -2], [-2, 70, -5.5]], NAME);
                spawned = performance.now();
                // And both inside the crowd's 8 blocks, with a little to spare: a hit that sets them on the bot
                // knocks them back, and one still out past 8 as the reflexes come on is a lone zombie coming with
                // another behind it.
                // Now and then the server doesn't show one of them as coming at all, while it walks up and hits the
                // bot. That is no scene to measure either, and is set up again (below).
                try {
                    await waitFor(() => raw('zombie').length === 2 && raw('zombie').every(z => edition.isAggressive(bot.registry, z) && flat(bot.entity.position, z.position) <= 7.5), 5000,
                        () => JSON.stringify(raw('zombie').map(z => ({ at: z.position, aggressive: edition.isAggressive(bot.registry, z) }))));
                } catch (error) {
                    if (setUps === 3) throw error;
                    await reset({ facing: 135 });
                    continue;
                }
                // Facing between them where they are now, not where they were summoned: a zombie wanders a little
                // on its way in, and one 8 degrees further round is out of a player's screen.
                const bearing = z => { const dx = z.position.x - bot.entity.position.x, dz = z.position.z - bot.entity.position.z, d = Math.hypot(dx, dz); return { x: dx / d, z: dz / d }; };
                const [a, b] = raw('zombie').map(bearing);
                await faceExactly(bot, Math.atan2(-(a.x + b.x), -(a.z + b.z)), 0);
                ready = { afterMs: Math.round(performance.now() - spawned), from: raw('zombie').map(z => Number(flat(bot.entity.position, z.position).toFixed(1))), setUps };
                // Now and then the server shows the second zombie coming three seconds after the first, which
                // meanwhile walks up to the bot with the reflexes still off: it reached the bot before they came
                // on, and the bot took its hits however fast it decided. Once the reflexes are on, a decision
                // takes 30 to 300 ms (40 runs, 2026-12-20). So a scene where a zombie is already within 3 blocks
                // is not the one to measure: it is set up again, at most twice.
                if (Math.min(...ready.from) >= 3 || setUps === 3) break;
                await reset({ facing: 135 });
            }
        } finally {
            reflexes.mob.mode.on = true; reflexes.fight.mode.on = true;
            bot.modes.setOn('idle_staring', true);
        }
        await waitFor(() => decided('mob_safety').length > 0, 10000, () => JSON.stringify(events));
        await waitFor(() => events.some(e => e.event === 'done' && e.mode === 'mob_safety'), 15000, () => JSON.stringify(events));
        const first = firstStepAfter(decided('mob_safety')[0].at);
        bot.off('threat_reflex', onDecided);
        const zombies = raw('zombie');
        const nearest = Math.min(...zombies.map(z => flat(bot.entity.position, z.position)));
        const told = () => `${JSON.stringify(events.filter(e => e.event !== 'step').map(e => ({ ...e, at: Math.round(e.at - spawned) })))}; as it first decided: ${JSON.stringify(atDecision)}`;
        assert.equal(decided('mob_safety')[0].key, 'crowd', told());
        assert.equal(decided('self_defense').length, 0, `it did not fight two: ${told()}`);
        // Through a player's screen the bot backs away facing the way out and goes by where it last saw them,
        // while they come on: it ends nearer than it knows, looks back, and backs away again if they come
        // within the crowd's 8 blocks. All around it sees them the whole way.
        const least = LIVE_VIEW === 'all' ? 12 : 10;
        assert.ok(nearest >= least, `ended ${nearest.toFixed(1)} from the nearest: ${JSON.stringify(events.filter(e => e.event !== 'step').map(e => ({ ...e, at: Math.round(e.at - spawned) })))}`);
        assert.ok(damage <= 4, `${damage} damage, deciding ${Math.round(decided()[0].at - spawned)} ms after the zombies were set on the bot; as it first decided: ${JSON.stringify(atDecision)}; the reflexes came on: ${JSON.stringify(ready)}`);
        return { ready, decidedAfterMs: Math.round(decided('mob_safety')[0].at - spawned), firstStepMs: first ? Math.round(first.at - decided('mob_safety')[0].at) : null,
            how: first?.how, endedFromNearest: Number(nearest.toFixed(1)), damage };
    });

    await step('while walking to a spot, two zombies: the walk is stopped, the bot backs away, the model is told once', async () => {
        await reset({ x: -20.5 });
        const walk = act('action:goToPosition', () => skills.goToPosition(bot, 25, 70, 0.5, 1));
        await waitFor(() => bot.entity.position.x > -12, 8000);
        const p = bot.entity.position;
        await stage.summon('zombie', Number((p.x + 6).toFixed(1)), 70, Number((p.z + 2).toFixed(1)));
        await stage.summon('zombie', Number((p.x + 6).toFixed(1)), 70, Number((p.z - 2).toFixed(1)));
        await waitFor(() => events.some(e => e.event === 'done' && e.mode === 'mob_safety'), 15000, () => JSON.stringify(events));
        const walked = await walk;
        assert.equal(walked.interrupted, true, 'the walk was stopped');
        assert.equal(messages.length, 1, messages.join('\n---\n'));
        assert.match(messages[0], /interrupted by mob_safety: Two zombies are coming at me/);
        return { message: messages[0].split('\n')[0], damage };
    });

    await step('a skeleton aiming, a wall nearby: the bot gets behind it and is not hit again there', async () => {
        await reset();
        // The bot stands in the open; a wall 3 wide and 3 high is 3 blocks east and 3 south of it, so the
        // skeleton to the east sees the bot, and the shadow of the wall is a few steps away.
        await cmd('fill 3 70 3 3 72 5 cobblestone');
        await stage.giveEffect(NAME, 'resistance', 60, 2);
        // The bot sees the wall: it looks at it, as a player in a new place looks about, and world memory keeps
        // it. Through a player's screen it is just past the edge of a look east. Then it faces east again. The
        // recorder looks a few milliseconds at a time, with the facing of the moment, so the look is held.
        await faceToward(bot, { x: 3.5, y: 71, z: 4 });
        await delay(3000);
        await faceToward(bot, { x: 14.5, y: 71.6, z: 0.5 });
        await delay(500);
        // It stands near the end of the 16 blocks from which a skeleton notices a player, and now and then strolls off first.
        await stage.summonArcher(14.5, 70, 0.5, { noticesFrom: 32 });
        await waitFor(() => decided('mob_safety').some(e => e.stance === 'take_cover'), 15000, () => JSON.stringify(events));
        await waitFor(() => events.some(e => e.event === 'done' && e.mode === 'mob_safety'), 15000, () => JSON.stringify(events));
        const done = events.find(e => e.event === 'done' && e.mode === 'mob_safety');
        const cover = events.find(e => e.event === 'cover');
        const at = bot.entity.position.clone();
        const damageAtCover = damage;
        await delay(5000);
        assert.equal(cover?.ended, 'covered', `took cover: ${JSON.stringify(events.filter(e => e.mode === 'mob_safety'))} at ${at}`);
        assert.ok(at.x < 3 && at.z > 2 && at.z < 7, `in the wall's shadow: ${at}`);
        return { ended: done.ended, at: at.floored().toString(), damageBeforeCover: damageAtCover, damageInTheNext5s: damage - damageAtCover,
            reflexMovesAfter: decided('mob_safety').length - 1 };
    });

    // Blocks that hide a body only in part. Counted as whole ones, the bot took itself for covered where it stood, with the
    // skeleton still aiming at it, and started and stopped there without a step for as long as that lasted.
    for (const [what, z, build] of [
        // The line from the bow to the bot goes through the post's own block, past the post.
        ['a fence post beside its line to the bot', 0.95, () => cmd(`fill 2 70 0 2 71 0 ${stage.block('oak_fence')}`)],
        // Block and a half high: it hides the chest, and the head looks over it.
        ['a wall topped with slabs in front of the bot', 0.5, async () => { await cmd('fill 2 70 -2 2 70 2 cobblestone'); await cmd('fill 2 71 -2 2 71 2 cobblestone_slab'); }],
    ]) {
        await step(`a skeleton aiming, ${what}, a full wall nearby: the bot goes behind the wall, and isn't held where it stands`, async () => {
            await reset({ z });
            await build();
            await cmd('fill 3 70 3 3 72 6 cobblestone');
            await stage.giveEffect(NAME, 'resistance', 60, 2);
            await faceToward(bot, { x: 3.5, y: 71, z: 4 }); // it looks at the wall, and world memory keeps it, as above
            await delay(3000);
            await faceToward(bot, { x: 12.5, y: 71.6, z });
            await delay(500);
            await stage.summonArcher(12.5, 70, z, { still: true });
            const covers = () => decided('mob_safety').filter(e => e.stance === 'take_cover');
            await waitFor(() => covers().length > 0, 15000, () => JSON.stringify(events));
            await waitFor(() => bot.entity.position.x < 3 && bot.entity.position.z > 2.5, 8000,
                () => `in the wall's shadow: at ${bot.entity.position}, ${covers().length} moves, damage ${damage.toFixed(1)}: ${JSON.stringify(events.slice(-6))}`);
            await delay(3000);
            const ends = events.filter(e => e.event === 'cover').map(e => e.ended);
            assert.ok(ends.includes('covered') && ends.length <= 3, `covered, and not over and over: ${ends}`);
            return { moves: covers().length, ends: ends.join(), at: bot.entity.position.floored().toString(), damage: Number(damage.toFixed(1)) };
        });
    }

    await step('an archer with its weapon up behind leaves, which the bot sees through and no arrow passes: what the bot is doing goes on', async () => {
        await reset();
        await cmd(`fill 3 70 -6 3 73 6 ${stage.block('oak_leaves', { persistent: true })}`);
        await delay(1000);
        await lookAbout();
        await faceToward(bot, { x: 8.5, y: 71.6, z: 0.5 });
        const kind = await stage.summonAiming(8.5, 70, 0.5, 90);
        await waitFor(() => raw(kind).length === 1, 5000);
        let seen = 0, aiming = 0;
        const faced = new Set(); // for a failure's message: which way the bot faced, and where the archer was
        const watch = setInterval(() => {
            const archer = raw(kind)[0];
            faced.add(`${Math.round(bot.entity.yaw * 180 / Math.PI)}° ${archer?.position.floored() ?? 'no archer'}`);
            if (!archer || !(fair?.perception.seesEntity(archer) ?? true)) return;
            seen++;
            if (edition.isAiming(bot.registry, archer, bot.entity.position.offset(0, 1.62, 0))) aiming++;
        }, 100);
        const turning = setInterval(() => stage.keepAiming(8.5, 70, 0.5, 90), 500);
        let waited;
        try { waited = await act('action:wait', () => skills.wait(bot, 5000)); } finally { clearInterval(watch); clearInterval(turning); }
        assert.ok(aiming >= 10, `the bot sees it aim: seen ${seen} times, aiming ${aiming}, facing ${[...faced].join(', ')}`);
        assert.equal(waited.interrupted, false, `the wait went on to its end: ${JSON.stringify(events.slice(-6))}`);
        assert.equal(decided('mob_safety').length, 0, JSON.stringify(events));
        return { seen, aiming, damage };
    });

    // No cover near, and no getting out of range: a pen walled 8 blocks out on every side, as in the fight
    // arena, where backing away from skeletons came near death. Unarmed, so the fight doesn't rush it. With
    // a shield the bot stops behind it while the bow is drawn and until the arrow lands. (On open ground the
    // bot outruns a skeleton's first shot, and there is nothing to block.)
    for (const shield of [false, true]) {
        await step(`a skeleton aiming in a walled pen with no cover, the bot unarmed${shield ? ' with a shield it is given: it blocks the shots' : ', no shield: the damage it takes'}`, async () => {
            await reset();
            for (const [a, b] of [['-8 70 -8', '8 73 -8'], ['-8 70 8', '8 73 8'], ['-8 70 -8', '-8 73 8'], ['8 70 -8', '8 73 8']])
                await cmd(`fill ${a} ${b} stone`);
            if (shield) await cmd(`give ${NAME} shield`);
            await delay(1500);
            await lookAbout(); // the bot sees its pen
            const blocksBefore = blocked, damageBefore = damage;
            // An account of the arrows, for a shield raised with nothing stopped: when each was shot and from
            // where, where it was last seen and how far from the bot, when the shield was up (sampled every 50 ms),
            // and when a block was heard or a hit felt. Times are seconds
            // from the skeleton's summoning, all on one clock.
            const t0 = performance.now(), since = at => Number(((at - t0) / 1000).toFixed(2));
            const spot = p => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
            const shots = [], flying = new Map(), hurts = [], shieldTimes = [];
            const onArrow = entity => {
                if (entity.name !== 'arrow') return;
                const shot = { shot: since(performance.now()), from: spot(entity.position) };
                shots.push(shot);
                flying.set(entity.id, { shot, entity });
            };
            const lastSeen = ({ shot, entity }, still) => {
                shot.at = `${spot(entity.position)}${still ? ', still there' : ''}`;
                shot.fromBot = Number(entity.position.distanceTo(bot.entity.position).toFixed(1));
            };
            const onGone = entity => {
                const record = flying.get(entity.id);
                if (!record) return;
                record.shot.gone = since(performance.now());
                lastSeen(record, false);
                flying.delete(entity.id);
            };
            const onHurt = () => { if (bot.health < lastHealth) hurts.push(since(performance.now())); };
            let shieldUp = false;
            const sampler = setInterval(() => {
                if (Boolean(reflexes.shield.up) === shieldUp) return;
                shieldUp = !shieldUp;
                shieldTimes.push(`${shieldUp ? 'up' : 'down'} ${since(performance.now())}`);
            }, 50);
            const account = () => {
                for (const record of flying.values()) lastSeen(record, true);
                const heard = blocks.filter(at => at >= t0).map(since);
                return `arrows ${JSON.stringify(shots)}; shield ${shieldTimes.join(', ')}; blocks heard ${JSON.stringify(heard)}; hurt ${JSON.stringify(hurts)}`;
            };
            const stopWatching = () => {
                clearInterval(sampler);
                bot.off('entitySpawn', onArrow);
                bot.off('entityGone', onGone);
                bot.off('health', onHurt);
            };
            bot.on('entitySpawn', onArrow);
            bot.on('entityGone', onGone);
            bot.prependListener('health', onHurt);
            let told;
            try {
                await stage.summonArcher(5.5, 70, 0.5);
                // When no cover is ever looked for: where the bot is and faces, where the skeleton is, and whether the
                // bot sees it, beside what the reflexes did.
                const skeletons = () => Object.values(bot.entities).filter(e => e.name === 'skeleton')
                    .map(e => `(${e.position.x.toFixed(1)}, ${e.position.z.toFixed(1)}${fair?.perception.seesEntity(e) ?? true ? ', in view' : ', not in view'})`);
                await waitFor(() => decided('mob_safety').some(e => e.stance === 'take_cover'), 15000, () => `the bot at (${bot.entity.position.x.toFixed(1)}, ${bot.entity.position.z.toFixed(1)}) facing ${Math.round(bot.entity.yaw * 180 / Math.PI)}, skeletons at ${skeletons().join(', ') || 'none'}, damage ${damage.toFixed(1)}: ${JSON.stringify(events)}`);
                await delay(12000);
                // A skeleton misses often: its arrows fly past the bot into the pen's wall as well as into the
                // shield, and a few shots can all miss. With a shield, the watch goes on for more shots until one
                // is stopped.
                if (shield) await waitFor(() => blocked > blocksBefore, 15000).catch(() => {});
            } finally {
                told = account();
                stopWatching();
            }
            const raised = events.filter(e => e.event === 'shield').length;
            const fell = events.filter(e => e.event === 'cover').map(e => e.ended);
            assert.ok(fell.every(ended => ended === 'no cover' || ended === 'no way there'), `no cover was found: ${fell}`);
            if (shield) assert.ok(raised > 0 && blocked > blocksBefore, `the shield went up (${raised}) and stopped arrows (${blocked - blocksBefore}); `
                + `damage ${(damage - damageBefore).toFixed(1)}; ${told}`);
            else assert.equal(raised, 0);
            return { damage: Number(damage.toFixed(1)), raised, blocked: blocked - blocksBefore, arrows: shots.length, moves: decided('mob_safety').length };
        });
    }

    await step('hit twice from behind a wall by something unseen: the bot gets away from that side', async () => {
        await reset();
        await cmd('fill 2 70 -3 2 73 3 stone');
        await stage.summonStill('zombie', 4.5, 70, 0.5);
        await delay(1500);
        const start = bot.entity.position.clone();
        await stage.hitBy(NAME, 'zombie');
        await delay(800);
        await stage.hitBy(NAME, 'zombie');
        await waitFor(() => events.some(e => e.event === 'done' && e.mode === 'mob_safety'), 10000, () => JSON.stringify(events));
        assert.equal(decided('mob_safety')[0].key, 'unseen hits');
        assert.ok(bot.entity.position.x < start.x - 5, `went west, away from the hits: ${bot.entity.position} ${JSON.stringify(events.filter(e => e.event !== 'step'))}`);
        return { movedWest: Number((start.x - bot.entity.position.x).toFixed(1)) };
    });

    await step('badly hurt with a zombie in view: the bot runs, it doesn\'t fight', async () => {
        await reset({ facing: 90 }); // facing west, where the zombie will be
        await cmd(`give ${NAME} stone_sword`);
        // Fed and rested, a player heals half a heart every half second: from 5 back over half health (where
        // the bot may fight) in a few seconds, before the zombie is near. Badly hurt has to stay badly hurt.
        await stage.healing(false);
        try {
            await stage.hurt(NAME, 15);
            await waitFor(() => bot.health <= 5, 3000, () => `health ${bot.health}`);
            // West again: through a player's screen the idle look turns the bot every second or two, and the wait
            // for its health is long enough for it to face away. Once the zombie is on screen, the idle look holds still.
            await faceExactly(bot, Math.PI / 2, 0);
            await stage.summon('zombie', -8.5, 70, 0.5);
            await waitFor(() => events.some(e => e.event === 'done' && e.mode === 'mob_safety'), 15000, () => JSON.stringify(events));
            assert.ok(['flee', 'retreat'].includes(decided('mob_safety')[0].stance), JSON.stringify(decided()));
            assert.equal(decided('self_defense').length, 0);
            const zombie = raw('zombie')[0];
            const away = zombie ? flat(bot.entity.position, zombie.position) : null;
            return { stance: decided('mob_safety')[0].stance, endedAway: away && Number(away.toFixed(1)), health: bot.health };
        } finally {
            await stage.healing(true);
        }
    });

    // ---- The fight ----

    await step('a lone zombie, the bot with a stone sword at full health: it fights and kills it', async () => {
        await reset({ facing: 90 }); // facing west, where the zombie will be
        await cmd(`give ${NAME} stone_sword`);
        await stage.summon('zombie', -6.5, 70, 0.5);
        await waitFor(() => raw('zombie').length === 0, 30000, () => JSON.stringify(events));
        assert.ok(decided('self_defense').length >= 1, JSON.stringify(events));
        // Hurt under half health part way, the bot backs away from it for a moment (rule 5b): that is allowed.
        assert.ok(decided('mob_safety').every(e => e.key.startsWith('id:')), `only that zombie was backed away from: ${JSON.stringify(decided())}`);
        assert.ok(lowestHealth >= 6, `lowest health ${lowestHealth}`);
        return { damage, fights: decided('self_defense').length, backedAway: decided('mob_safety').length };
    });

    // A wall goes up between the two in the middle of the fight, and is gone again in under a second: a zombie knocked back
    // round a corner. The bot keeps after it, and says it beat it only once it has.
    await step('a zombie out of view for a moment in the middle of a fight: the bot keeps after it, and it is not called beaten while it lives', async () => {
        await reset({ facing: 90 });
        await cmd(`give ${NAME} stone_sword`);
        await stage.summon('zombie', -7.5, 70, 0.5);
        const ends = [], fallen = new Set();
        const onFall = entity => fallen.add(entity.id);
        const onDone = event => { if (event.event === 'done' && event.mode === 'self_defense') ends.push({ ended: event.ended, at: performance.now(), lives: raw('zombie').some(z => !fallen.has(z.id)) }); };
        bot.on('threat_reflex', onDone); bot.on('entityDead', onFall);
        try {
            await waitFor(() => decided('self_defense').length > 0, 15000, () => JSON.stringify(events));
            const between = Math.floor((bot.entity.position.x + raw('zombie')[0].position.x) / 2);
            await cmd(`fill ${between} 70 -2 ${between} 72 3 stone`, 0);
            await delay(500);
            await cmd(`fill ${between} 70 -2 ${between} 72 3 air`, 0);
            const gone = performance.now();
            await waitFor(() => raw('zombie').length === 0, 30000, () => JSON.stringify(events));
            await waitFor(() => ends.length > 0, 3000, () => JSON.stringify(events));
            const outcome = { between, fights: ends.length, ends: ends.map(end => ({ ...end, at: Math.round(end.at - gone) })), damage };
            assert.ok(ends.every(end => end.ended !== 'gone' || !end.lives), `called beaten alive: ${JSON.stringify(outcome)}`);
            assert.ok(outcome.ends[0].at > 0, `the fight outlasts the wall: ${JSON.stringify(outcome)}`);
            return outcome;
        } finally { bot.off('threat_reflex', onDone); bot.off('entityDead', onFall); }
    });

    // ---- Waiting ----

    // A bot that stands and waits has one side in view. It looks about, so that nothing comes up behind it unseen, but
    // never away from a mob it has in view.
    await step('told to stay, the bot looks every way in turn, and keeps its eyes on a zombie behind glass', async () => {
        await reset({ facing: -90 });
        const faced = () => Math.round(bot.entity.yaw * 180 / Math.PI), ways = new Set(), from = Date.now();
        const watch = setInterval(() => ways.add(((Math.round(faced() / 45) % 8) + 8) % 8), 100);
        await act('action:stay', () => skills.stay(bot, 14));
        clearInterval(watch);
        const left = looksOf(bot)?.unseen({ since: from }) ?? [];
        assert.equal(left.length, 0, `it never looked ${left.join(', ')} (of eight, from north by west); it faced ${[...ways].join(', ')}`);
        if (LIVE_VIEW !== 'all') assert.ok(ways.size >= 3, `it faced ${[...ways].join(', ')}`);
        await cmd('fill 7 70 -1 9 72 1 glass');
        await cmd('fill 8 70 0 8 71 0 air');
        await faceExactly(bot, -Math.PI / 2, 0);
        await stage.summon('zombie', 8.5, 70, 0.5);
        await waitFor(() => world.getNearbyEntities(bot, 16).some(mob => mob.name === 'zombie' && mob.lastSeenAt === undefined), 5000, () => 'the zombie is not in view');
        const off = [];
        const looks = setInterval(() => { if (!world.getNearbyEntities(bot, 16).some(mob => mob.name === 'zombie' && mob.lastSeenAt === undefined)) off.push(faced()); }, 100);
        await act('action:stay', () => skills.stay(bot, 8));
        clearInterval(looks);
        assert.deepEqual(off, [], 'it looked away from the zombie');
        return { ways: [...ways] };
    });

    // ---- The frostbite and the Freezing effect ----

    // Java Edition has them from 26.4 on, Bedrock from 1.26.70. An older game has nothing to summon and no effect to
    // give: these scenes are skipped there, and the rules they watch can't fire (they go by the mob's name and the
    // effect's).
    const noFrostbite = bot.registry.entitiesByName.frostbite ? null : 'this game has no frostbite';
    const noFreezing = bot.registry.effectsByName.Freezing ? null : 'this game has no Freezing effect';
    const frostNow = () => edition.frostOf(bot)?.read() ?? 0;

    await step('seam: a frostbite holding ice balls that has taken the bot as its target is seen aiming; one with empty hands never is', () => watching(async () => {
        await reset();
        await stage.giveEffect(NAME, 'resistance', 30, 4);
        // One-high fences round the thrower: it stays where it is, and sees over them (two high, it sees nothing).
        await cmd('fill 9 70 -1 11 70 1 oak_fence hollow');
        await stage.summonFrostbite(10.5, 70, 0.5, { iceBalls: true });
        await stage.summonFrostbite(-6.5, 70, 0.5);
        await waitFor(() => raw('frostbite').length === 2, 5000);
        const thrower = raw('frostbite').find(f => f.position.x > 0), fighter = raw('frostbite').find(f => f !== thrower);
        const eye = () => bot.entity.position.offset(0, 1.62, 0);
        const started = Date.now();
        let fighterAimed = false;
        const sampler = setInterval(() => { fighterAimed ||= edition.isAiming(bot.registry, fighter, eye()) || edition.isDrawing(bot.registry, fighter, eye()); }, 50);
        try {
            await waitFor(() => edition.isAiming(bot.registry, thrower, eye()) && edition.isDrawing(bot.registry, thrower, eye()), 10000,
                () => `it was never seen aiming: held ${thrower.equipment?.[0]?.name}, ${shown(thrower.metadata)}`);
            const aimingAfterMs = Date.now() - started;
            await waitFor(() => edition.isAggressive(bot.registry, fighter), 8000, () => shown(fighter.metadata));
            await delay(1000);
            assert.equal(fighterAimed, false, 'the one with empty hands was never seen aiming');
            return { aimingAfterMs };
        } finally {
            clearInterval(sampler);
        }
    }), { skip: noFrostbite });

    await step('a frostbite throwing ice balls in a walled pen with no cover, the bot unarmed with a shield it is given: it blocks the ice balls', async () => {
        await reset();
        for (const [a, b] of [['-8 70 -8', '8 73 -8'], ['-8 70 8', '8 73 8'], ['-8 70 -8', '-8 73 8'], ['8 70 -8', '8 73 8']])
            await cmd(`fill ${a} ${b} stone`);
        // The thrower behind one-high fences, as in the seam scene: an unarmed bot is not walked down, so the
        // scene is about its ice balls alone.
        await cmd('fill 5 70 -1 7 70 1 oak_fence hollow');
        await cmd(`give ${NAME} shield`);
        await delay(1500);
        await lookAbout();
        const blocksBefore = blocked, damageBefore = damage;
        // Many of its throws miss, and against one that comes no nearer the shield is down for a few seconds in every
        // eight or so (shield.js): how many are stopped in a given time is luck. That none gets past the shield
        // while it is up is not. It blocks from a quarter of a second after it is raised.
        let balls = 0, through = 0, before = bot.health;
        const onHealth = () => {
            const { shield } = reflexes;
            if (bot.health < before && shield.up && Date.now() - shield.raisedAt > 500) through++;
            before = bot.health;
        };
        bot.on('health', onHealth);
        const onBall = entity => { if (entity.name === 'ice_ball') balls++; };
        bot.on('entitySpawn', onBall);
        try {
            await stage.summonFrostbite(6.5, 70, 0.5, { iceBalls: true });
            await waitFor(() => events.some(e => e.event === 'shield'), 15000, () => `no shield raised: ${JSON.stringify(events.slice(-8))}`);
            await waitFor(() => blocked - blocksBefore >= 3, 60000).catch(() => {});
        } finally {
            bot.off('entitySpawn', onBall);
            bot.off('health', onHealth);
        }
        const raised = events.filter(e => e.event === 'shield').length;
        assert.ok(raised > 0 && blocked - blocksBefore >= 3, `the shield went up (${raised}) and stopped ice balls (${blocked - blocksBefore} of ${balls} thrown); `
            + `damage ${(damage - damageBefore).toFixed(1)}; ${JSON.stringify(decided())}`);
        assert.equal(through, 0, `${through} got past the shield while it was up`);
        return { damage: Number((damage - damageBefore).toFixed(1)), raised, blocked: blocked - blocksBefore, balls,
            stances: [...new Set(decided('mob_safety').map(e => e.stance))] };
    }, { skip: noFrostbite });

    await step('a lone frostbite with empty hands, the bot with a stone sword at full health: it fights and kills it, as it does a zombie', async () => {
        await reset({ facing: 90 });
        await cmd(`give ${NAME} stone_sword`);
        await stage.summonFrostbite(-6.5, 70, 0.5);
        let coldest = 0;
        const sampler = setInterval(() => { coldest = Math.max(coldest, frostNow()); }, 100);
        try {
            await waitFor(() => raw('frostbite').length === 1, 5000);
            await waitFor(() => raw('frostbite').length === 0, 30000, () => JSON.stringify(events));
        } finally {
            clearInterval(sampler);
        }
        assert.ok(decided('self_defense').length >= 1, JSON.stringify(events));
        assert.ok(lowestHealth >= 6, `lowest health ${lowestHealth}`);
        return { damage, fights: decided('self_defense').length, backedAway: decided('mob_safety').length, coldest: Number(coldest.toFixed(2)) };
    }, { skip: noFrostbite });

    await step('a lone frostbite throwing ice balls, the bot bare-handed at full health: it fights it as it comes, and kills it', async () => {
        await reset({ facing: 90 });
        await stage.summonFrostbite(-10.5, 70, 0.5, { iceBalls: true });
        await waitFor(() => raw('frostbite').length === 1, 5000);
        await waitFor(() => raw('frostbite').length === 0, 50000, () => JSON.stringify(events.filter(e => e.event === 'decided' || e.event === 'done')));
        assert.ok(decided('self_defense').length >= 1, JSON.stringify(events));
        assert.ok(lowestHealth >= 6, `lowest health ${lowestHealth}`);
        return { damage, lowestHealth, fights: decided('self_defense').length, stances: decided('mob_safety').map(e => e.stance) };
    }, { skip: noFrostbite });

    // A pillar one block wide, six high and less than three blocks from the bot across the floor: the frostbite on it
    // can't take a step, or it would walk off the edge to the bot, and throws from where it stands. Across the floor it is within the three blocks at which one
    // fights by hand; from feet to feet it is more than six off, and that is what the game goes by.
    const onPillar = async (x, y) => {
        await cmd(`fill ${x} 70 0 ${x} ${y - 1} 0 stone`);
        await stage.summonFrostbite(x + 0.5, y, 0.5, { iceBalls: true, still: true });
        await waitFor(() => raw('frostbite').length === 1, 5000);
        const thrower = raw('frostbite')[0];
        await bot.lookAt(thrower.position.offset(0, 1.6, 0), true);
        return thrower;
    };
    const noThrowDown = noFrostbite ?? (BY_EDITION.throwsFromOverhead ? null : 'a frostbite of this edition throws nothing down at a target right under it');
    await step('seam: a frostbite throwing ice balls from a pillar nearly over the bot is seen aiming', () => watching(async () => {
        // A block at its back: an ice ball knocks the bot two blocks away, which would put it out from under.
        await reset({ x: 0.3 });
        await cmd('fill -1 70 -1 -1 72 1 stone');
        await stage.giveEffect(NAME, 'resistance', 30, 4);
        let balls = 0, aimed = 0, looks = 0, farthest = 0;
        const onBall = entity => { if (entity.name === 'ice_ball') balls++; };
        bot.on('entitySpawn', onBall);
        const thrower = await onPillar(2, 76);
        const across = () => Math.hypot(thrower.position.x - bot.entity.position.x, thrower.position.z - bot.entity.position.z);
        const sampler = setInterval(() => {
            if (!edition.isAggressive(bot.registry, thrower)) return;
            looks++;
            farthest = Math.max(farthest, across());
            if (edition.isAiming(bot.registry, thrower, bot.entity.position.offset(0, 1.62, 0))) aimed++;
        }, 50);
        try {
            await waitFor(() => balls >= 3, 15000, () => `${balls} ice balls thrown; ${shown(thrower.metadata)}`);
        } finally {
            clearInterval(sampler);
            bot.off('entitySpawn', onBall);
        }
        assert.ok(thrower.position.y >= 75.9, `it is still up there (y ${thrower.position.y})`);
        assert.ok(looks > 0 && aimed === looks, `aiming all the while it had its target: ${aimed} of ${looks} looks, ${farthest.toFixed(1)} across at most`);
        assert.ok(farthest < 3, `the bot was under it all the while: ${farthest.toFixed(1)} across`);
        return { balls, aimed, looks, farthest: Number(farthest.toFixed(1)) };
    }), { skip: noThrowDown });

    await step('a frostbite throwing ice balls down from a pillar nearly over the bot, a wall near by: the bot takes cover from it', async () => {
        await reset({ x: 0.7 });
        await cmd('fill -5 70 -3 -5 75 3 stone');
        await lookAbout();
        const thrower = await onPillar(3, 76);
        // Through a player's screen, one overhead is out of view as soon as the bot looks about: kept in view until
        // the bot has made up its mind.
        const watch = setInterval(() => { if (!agent.actions.executing) bot.lookAt(thrower.position.offset(0, 1.6, 0), true).catch(() => {}); }, 200);
        try {
            await waitFor(() => decided('mob_safety').some(e => e.reason === 'aiming'), 30000,
                () => `never taken for a thrower: ${JSON.stringify(events.slice(-8))}`);
        } finally {
            clearInterval(watch);
        }
        await waitFor(() => !agent.actions.executing && events.some(e => e.event === 'done'), 20000, () => JSON.stringify(events.slice(-8)));
        const hurt = damage, seen = bot.world.raycast(thrower.position.offset(0, 1.74, 0),
            bot.entity.position.offset(0, 1.62, 0).minus(thrower.position.offset(0, 1.74, 0)).normalize(), 40);
        const far = thrower.position.distanceTo(bot.entity.position);
        assert.ok(far > 16 || (seen && seen.position.distanceTo(thrower.position) < far - 1), `out of its sight or its range (${far.toFixed(1)} off)`);
        assert.ok(lowestHealth >= 6, `lowest health ${lowestHealth}`);
        return { damage: hurt, stances: [...new Set(decided('mob_safety').map(e => `${e.stance}: ${e.reason}`))], fights: decided('self_defense').length, far: Number(far.toFixed(1)) };
    }, { skip: noThrowDown });

    await step('two frostbites throwing ice balls, the bot with a stone sword and a shield: it blocks some, and kills both', async () => {
        await reset({ facing: 90 });
        await cmd(`give ${NAME} stone_sword`);
        await cmd(`give ${NAME} shield`);
        await delay(1000);
        const blocksBefore = blocked;
        await stage.summonFrostbite(-11.5, 70, -2.5, { iceBalls: true });
        await stage.summonFrostbite(-11.5, 70, 3.5, { iceBalls: true });
        await waitFor(() => raw('frostbite').length === 2, 5000);
        const started = Date.now();
        await waitFor(() => raw('frostbite').length === 0, 70000, () => `${raw('frostbite').length} left, health ${bot.health}, ${damage} lost: ${JSON.stringify(events.filter(e => e.event === 'decided' || e.event === 'done').slice(-8))}`);
        assert.ok(decided('self_defense').length >= 1, JSON.stringify(events));
        assert.ok(blocked > blocksBefore, `no ice ball blocked: ${JSON.stringify(events.filter(e => e.event === 'done'))}`);
        assert.ok(lowestHealth > 0, `lowest health ${lowestHealth}`);
        return { seconds: Math.round((Date.now() - started) / 1000), damage, lowestHealth, blocked: blocked - blocksBefore,
            fights: decided('self_defense').length, stances: decided('mob_safety').map(e => `${e.stance}: ${e.reason}`) };
    }, { skip: noFrostbite });

    // Powder snow freezes on both editions. A drift two deep, as a player falls into: sunk to its floor the bot is
    // in it over its head.
    await step('sunk in powder snow with iron boots on and leather boots in the bag: the leather goes on and it thaws, a walk gets it out, and the iron ones go back', async () => {
        await reset();
        await waitFor(() => frostNow() === 0, 8000, () => `frost ${frostNow()}`);
        await stage.wear(NAME, 'feet', 'iron_boots');
        await cmd(`give ${NAME} leather_boots`);
        await delay(500);
        const feet = () => bot.inventory.slots[bot.getEquipmentDestSlot('feet')]?.name ?? null;
        assert.equal(feet(), 'iron_boots');
        await cmd(`fill 5 70 -1 7 71 1 ${stage.block('powder_snow')}`);
        await lookAbout();
        let coldest = 0;
        const sampler = setInterval(() => { coldest = Math.max(coldest, frostNow()); }, 50);
        try {
            await cmd(`tp ${NAME} 6.5 70 0.5 -90 0`);
            const started = Date.now();
            await waitFor(() => feet() === 'leather_boots', 8000, () => `wearing ${feet()}, frost ${frostNow()}, at ${bot.entity.position}: ${JSON.stringify(events)}`);
            const wornAfterMs = Date.now() - started;
            await waitFor(() => events.some(e => e.event === 'done' && e.stance === 'wear' && e.item === 'leather_boots' && e.worn), 2000, () => `not the reflex's doing: ${JSON.stringify(events)}`);
            await waitFor(() => frostNow() === 0, 5000, () => `frost ${frostNow()}`);
            // Still in the snow, the leather on: no frost comes back.
            await delay(3000);
            assert.equal(bot.blockAt(bot.entity.position)?.name, 'powder_snow', `it is still in the snow (${bot.entity.position})`);
            assert.equal(frostNow(), 0, 'no frost with leather on');
            assert.equal(feet(), 'leather_boots');
            const walk = await act('test:walkOut', () => skills.goToPosition(bot, 14.5, 70, 0.5, 1));
            const off = Math.hypot(bot.entity.position.x - 14.5, bot.entity.position.z - 0.5);
            assert.ok(off <= 2, `it walked out: ${off.toFixed(1)} short, ${walk?.message}`);
            await waitFor(() => feet() === 'iron_boots', 15000, () => `wearing ${feet()}: ${JSON.stringify(events)}`);
            assert.ok(bot.inventory.items().some(item => item.name === 'leather_boots'), 'the leather boots are back in the bag');
            assert.ok(coldest < 0.5, `it never froze far: ${coldest}`);
            assert.equal(damage, 0, 'and lost no health');
            return { wornAfterMs, coldest: Number(coldest.toFixed(2)) };
        } finally {
            clearInterval(sampler);
        }
    });

    await step('the Freezing effect and nothing about, no leather: the bot runs from nothing, and the model is told once what it is and what stops it', async () => {
        await reset();
        bot.modes.flushBehaviorLog();
        await stage.giveEffect(NAME, 'freezing', 14, 0);
        // Frost for seven seconds, then health goes every two: two such losses are waited for.
        await waitFor(() => damage >= 3, 13000, () => `frost ${frostNow()}, damage ${damage}`);
        const told = events.filter(e => e.event === 'told' && e.reason === 'freezing');
        const log = bot.modes.flushBehaviorLog();
        assert.equal(told.length, 1, JSON.stringify(events));
        assert.match(log, /I am freezing \(the Freezing effect\).*leather armor stops it/s);
        // A freeze's damage is no hit: nothing is felt from any side, and nothing is backed away from.
        assert.equal(events.filter(e => e.event === 'felt' && e.direction).length, 0, JSON.stringify(events));
        assert.equal(decided().length, 0, JSON.stringify(decided()));
        assert.equal(messages.length, 0, 'nothing the bot was doing was interrupted');
        return { damage, toldAtFrost: Number(told[0].frost.toFixed(2)) };
    }, { skip: noFreezing });

    await step('the Freezing effect with iron boots on and leather boots in the bag: the leather goes on and the frost stops; thawed, the iron ones go back', async () => {
        await reset();
        // The scene before leaves the bot frozen through, which takes three and a half seconds to thaw: with frost
        // still on it, it puts the leather on as soon as it has it, before this scene's freeze begins.
        await waitFor(() => frostNow() === 0, 8000, () => `frost ${frostNow()}`);
        await stage.wear(NAME, 'feet', 'iron_boots');
        await cmd(`give ${NAME} leather_boots`);
        await delay(500);
        const feet = () => bot.inventory.slots[bot.getEquipmentDestSlot('feet')]?.name ?? null;
        assert.equal(feet(), 'iron_boots');
        await stage.giveEffect(NAME, 'freezing', 12, 0);
        const started = Date.now();
        await waitFor(() => feet() === 'leather_boots', 5000, () => `wearing ${feet()}: ${JSON.stringify(events)}`);
        const wornAfterMs = Date.now() - started;
        // The frost it had gathered thaws, and none comes back while the effect lasts.
        await waitFor(() => frostNow() === 0, 3000, () => `frost ${frostNow()}`);
        const damageBefore = damage;
        await delay(9000);
        assert.equal(frostNow(), 0);
        assert.equal(damage, damageBefore, 'no health lost with leather on');
        assert.equal(feet(), 'leather_boots', 'the leather stays on while the effect lasts');
        // The effect over and five seconds thawed: the iron boots go back on.
        await waitFor(() => feet() === 'iron_boots', 12000, () => `wearing ${feet()}: ${JSON.stringify(events)}`);
        assert.ok(bot.inventory.items().some(item => item.name === 'leather_boots'), 'the leather boots are back in the bag');
        return { wornAfterMs, damage };
    }, { skip: noFreezing });

    // ---- Standing orders ----

    // The health the bot had at each reflex's decision, to tell a crowd retreat the order allowed (under its
    // minimum) from one it should have prevented.
    const healthAtDecisions = [];
    // With, for a decision to back away, what the bot was doing and which zombies it could see: a retreat while
    // fit says whether the bot was chasing, glancing, or blind to the one behind it.
    bot.on('threat_reflex', event => {
        if (event.event !== 'decided') return;
        const decision = { mode: event.mode, key: event.key, health: bot.health };
        if (event.mode === 'mob_safety') Object.assign(decision, {
            yaw: Math.round(bot.entity.yaw * 180 / Math.PI), pathing: Boolean(bot.pathfinder.isMoving?.()), action: agent.actions.currentActionLabel ?? null,
            zombies: raw('zombie').map(z => `${z.id} ${z.position.distanceTo(bot.entity.position).toFixed(1)} off${fair?.perception.seesEntity(z) ?? true ? ', in view' : ''}`),
            glances: events.filter(e => e.event === 'glance').map(e => e.why),
        });
        healthAtDecisions.push(decision);
    });
    const { getCommand } = await import('../../src/agent/commands/index.js');
    const order = (...args) => getCommand('!setThreatRule', agent).perform(agent, ...args);

    await step('armed with a stone sword, two zombies coming: the built-in order fights them instead of backing away, while health holds', async () => {
        await reset({ facing: 135 }); // facing north-west, between where the two zombies will be
        await cmd(`give ${NAME} stone_sword`);
        healthAtDecisions.length = 0;
        await stage.summon('zombie', -6.5, 70, 0.5);
        await stage.summon('zombie', 0.5, 70, -6.5);
        const started = Date.now();
        // Over when both are dead, or when the bot has backed away (the order lapsed under half health).
        // Said when neither comes: where each zombie left is against the bot, whether it is in view, and what the
        // bot is doing, so a zombie out of sight can be told apart from a fight that stalled.
        await waitFor(() => raw('zombie').length === 0 || events.some(e => e.event === 'done' && e.mode === 'mob_safety'), 60000, () => JSON.stringify({
            events: events.filter(e => e.event !== 'step').map(e => ({ ...e, at: Math.round(e.at - started) })),
            zombies: raw('zombie').map(z => ({ id: z.id, at: z.position, off: Number(z.position.distanceTo(bot.entity.position).toFixed(1)),
                inView: world.getNearbyEntities(bot, 48).some(e => e.id === z.id && e.lastSeenAt === undefined), health: z.health ?? null })),
            bot: bot.entity.position, yaw: Number(bot.entity.yaw.toFixed(2)), health: bot.health, action: agent.actions.currentActionLabel ?? null,
        }));
        const crowdWhileFit = healthAtDecisions.filter(d => d.mode === 'mob_safety' && d.health >= 10);
        assert.ok(decided('self_defense').length >= 1, `it fought: ${JSON.stringify(decided())}`);
        assert.equal(crowdWhileFit.length, 0, `no retreat at half health or more: ${JSON.stringify(healthAtDecisions)}`);
        assert.ok(lowestHealth >= 4, `lowest health ${lowestHealth}`);
        return { killed: 2 - raw('zombie').length, seconds: Math.round((Date.now() - started) / 1000), fights: decided('self_defense').length,
            retreatsAfterLapse: decided('mob_safety').length, damage, lowestHealth };
    });

    await step('told by command to back away from zombies: a lone zombie coming is backed away from, to the order\'s distance, and the line says why', async () => {
        await reset({ facing: 90 }); // facing west, where the zombie will be
        assert.match(await order('zombies', 'flee', 0, 20), /back away from zombies to 20 blocks/);
        try {
            act('action:stay', () => skills.stay(bot, -1));
            await delay(500);
            await stage.summon('zombie', -6.5, 70, 0.5);
            await waitFor(() => events.some(e => e.event === 'done' && e.mode === 'mob_safety'), 20000, () => JSON.stringify(events));
            const zombie = raw('zombie')[0];
            const away = zombie ? flat(bot.entity.position, zombie.position) : null;
            assert.equal(decided('mob_safety')[0].reason, 'ordered', JSON.stringify(decided()));
            assert.equal(decided('self_defense').length, 0, 'not fought');
            assert.ok(away >= 14, `ended ${away?.toFixed(1)} from it`);
            assert.match(messages[0] ?? '', /backing away, as I was told to\./);
            return { endedAway: Number(away.toFixed(1)), message: messages[0].split('\n')[0], damage };
        } finally {
            await agent.actions.stop();
            await order('zombies', 'default', 0, 0);
        }
    });

    // How a run away went, by where the bot was each tenth of a second from its first step to its end: a player
    // sprints 5.6 blocks a second on the flat, and a zombie comes on at 2.3.
    const runOver = async ground => {
        await reset({ facing: 90 });
        for (const line of ground) await cmd(line);
        await lookAbout();
        await faceExactly(bot, Math.PI / 2, 0); // west, where the zombie will be
        assert.match(await order('zombies', 'flee', 0, 16), /back away from zombies to 16 blocks/);
        const track = [];
        let goals = 0;
        const aimed = goal => { if (goal) goals++; };
        const sampling = setInterval(() => track.push({ at: performance.now(), position: bot.entity.position.clone() }), 100);
        bot.on('goal_updated', aimed);
        try {
            act('action:stay', () => skills.stay(bot, -1));
            await delay(500);
            await stage.summon('zombie', -5.5, 70, 0.5);
            await waitFor(() => events.some(e => e.event === 'done' && e.mode === 'mob_safety'), 20000, () => JSON.stringify(events));
            const from = events.find(e => e.event === 'step' && e.mode === 'mob_safety').at, done = events.find(e => e.event === 'done' && e.mode === 'mob_safety');
            const run = track.filter(({ at }) => at >= from && at <= done.at);
            const strides = run.slice(1).map((t, i) => flat(t.position, run[i].position)), seconds = (done.at - from) / 1000;
            const zombie = raw('zombie')[0];
            return { ended: done.ended, seconds: Number(seconds.toFixed(1)), speed: Number((strides.reduce((sum, d) => sum + d, 0) / seconds).toFixed(1)),
                standing: Number((strides.filter(d => d < 0.1).length / strides.length).toFixed(2)), goals, damage,
                off: zombie ? Number(flat(bot.entity.position, zombie.position).toFixed(1)) : null, climbed: Number((Math.max(...run.map(t => t.position.y)) - 70).toFixed(1)) };
        } finally {
            clearInterval(sampling);
            bot.off('goal_updated', aimed);
            await agent.actions.stop();
            await order('zombies', 'default', 0, 0);
        }
    };

    await step('running from a zombie over hills, steps up and down every few blocks, the bot gets clear of it', async () => {
        // Patches of ground three blocks wide, each at most two higher or lower than the next, as a hillside is, all
        // about but for a lane from where the bot stands to where the zombie comes.
        const hill = (i, j) => Math.max(0, Math.min(4, Math.round(1.4 + 1.3 * Math.sin(i * 1.1 + 0.4 * j) + 1.1 * Math.cos(j * 1.3 - 0.5 * i))));
        const patches = [];
        for (let i = -5; i < 12; i++) for (let j = -8; j <= 8; j++) {
            const [x, z, high] = [i * 3 - 1, j * 3 - 1, hill(i, j)];
            if (high && !(j === 0 && i <= 0)) patches.push(`fill ${x} 70 ${z} ${x + 2} ${69 + high} ${z + 2} grass_block`);
        }
        const run = await runOver(patches);
        // By where the two are, not by what the bot believes: out of its sight, the zombie is taken to come on behind it.
        assert.ok(run.off >= 16, `it got ${run.off} blocks off: ${JSON.stringify(run)}`);
        assert.ok(run.speed >= 3.5, `it ran ${run.speed} blocks a second: ${JSON.stringify(run)}`);
        assert.ok(run.goals <= 5, `it stopped for ${run.goals} plans: ${JSON.stringify(run)}`);
        return run;
    });

    await step('running from a zombie with walls and trees in the way, the bot goes round them and gets clear of it', async () => {
        const run = await runOver(['fill 5 70 -2 5 71 2 stone', 'fill 10 70 1 10 74 1 oak_log', 'fill 12 70 -4 12 71 0 stone', 'fill 17 70 -1 18 71 4 stone', 'fill 22 70 -3 22 74 -3 oak_log', 'fill 23 70 0 23 71 1 stone']);
        assert.equal(run.ended, 'far enough', JSON.stringify(run));
        assert.ok(run.speed >= 3.5, `it ran ${run.speed} blocks a second: ${JSON.stringify(run)}`);
        return run;
    });

    await step('told to ignore skeletons: one aiming at the bot sends it nowhere', async () => {
        await reset();
        await order('skeletons', 'ignore', 0, 0);
        try {
            await stage.giveEffect(NAME, 'resistance', 60, 4);
            await stage.summonArcher(12.5, 70, 0.5);
            await delay(10000);
            assert.equal(decided().length, 0, JSON.stringify(decided()));
            return { arrowsTakenAsDamage: damage };
        } finally {
            await order('skeletons', 'default', 0, 0);
        }
    });

    await step('told to fight skeletons, with a stone sword: the bot goes for an aiming skeleton instead of taking cover', async () => {
        await reset();
        await cmd(`give ${NAME} stone_sword`);
        await order('skeletons', 'fight', 0, 0);
        const trace = [];
        let watch;
        try {
            await stage.giveEffect(NAME, 'resistance', 60, 2);
            await stage.summonArcher(10.5, 70, 0.5);
            // The fight twice a second, for a failure's message: where the two stood, how far apart, what the
            // bot was running, and whether the fight had given up on the skeleton.
            const began = performance.now();
            watch = setInterval(() => {
                const skeleton = raw('skeleton')[0], p = bot.entity.position;
                if (skeleton) trace.push(`${((performance.now() - began) / 1000).toFixed(1)}s bot ${p.x.toFixed(1)},${p.z.toFixed(1)} skeleton ${skeleton.position.x.toFixed(1)},${skeleton.position.z.toFixed(1)} `
                    + `${flat(p, skeleton.position).toFixed(1)} off, ${agent.actions.currentActionLabel || 'idle'}${reflexes.fight.gaveUpOn(skeleton.id) ? ', given up on' : ''}`);
            }, 500);
            const told = () => `${JSON.stringify(events.filter(e => e.event === 'decided' || e.event === 'done').map(e => [Math.round(e.at - began), e.event, e.mode, e.stance, e.ended]))}; ${trace.join(' | ')}`;
            // Until the skeleton is dead or the fight lets it go. A skeleton backs away as it shoots, and each
            // hit knocks it farther: now and then it is past the fight's leash with a hit still to take, and the
            // fight lets it go there (melee.js). What the order changes is where the bot starts: at the
            // skeleton, not behind cover.
            const fightOver = () => events.find(e => e.event === 'done' && e.mode === 'self_defense');
            await waitFor(() => raw('skeleton').length === 0 || fightOver(), 45000, told);
            assert.equal(decided()[0]?.mode, 'self_defense', `it went for the skeleton first: ${told()}`);
            const before = fightOver()?.at ?? Infinity;
            assert.equal(decided('mob_safety').filter(e => e.stance === 'take_cover' && e.at < before).length, 0, `no cover while the fight was on: ${told()}`);
            return { fights: decided('self_defense').length, fightEnded: fightOver()?.ended ?? null, damage, lowestHealth,
                seconds: Number(((performance.now() - began) / 1000).toFixed(1)) };
        } finally {
            clearInterval(watch);
            await order('skeletons', 'default', 0, 0);
        }
    });

    // ---- The gaze guard ----

    await step('the bot looks straight at an enderman\'s head: the look is lowered, and it never turns on the bot; the same look unguarded, and it does', async () => {
        await reset();
        // On the world's own ground, not the floor in the sky the other scenes use: an enderman a console can't
        // root to the spot goes where it likes, a few dozen blocks at a time, and comes down on whatever ground
        // lies under the place it picked. On the flat ground that is always in view of the bot.
        await cmd(`tp ${NAME} 0.5 ${GROUND_Y} 0.5 180 0`);
        await delay(1500);
        await cmd('time set midnight');
        await stage.giveEffect(NAME, 'resistance', 90, 4);
        // An enderman twelve blocks north of the bot, with its wits and no legs. Called again, this puts another
        // in the place of one that has gone too far off.
        const near = e => e.isValid !== false && Math.abs(e.position.y - GROUND_Y) < 2 && flat(e.position, bot.entity.position) < 30;
        let enderman = null;
        // One can teleport off before it is seen to stand there: then another is summoned, a few times over.
        const summon = async () => {
            for (let tries = 1; ; tries++) {
                await cmd('kill @e[type=enderman]');
                await delay(300);
                const here = bot.entity.position;
                await stage.summonStill('enderman', Number(here.x.toFixed(1)), GROUND_Y, Number((here.z - 12).toFixed(1)), { wits: true });
                try {
                    await waitFor(() => raw('enderman').some(near), 5000, () => `no enderman near after ${tries} summons: endermen at [${raw('enderman').map(e => e.position.floored()).join('; ')}]`);
                    break;
                } catch (error) { if (tries >= 3) throw error; }
            }
            enderman = raw('enderman').find(near);
        };
        await summon();
        // Java shows an enderman stared at as `creepy`; either edition shows one that has turned on a player.
        const creepy = bot.registry.entitiesByName.enderman.metadataKeys?.indexOf('creepy') ?? -1;
        const angry = () => (creepy >= 0 && enderman.metadata[creepy] === true) || edition.isAggressive(bot.registry, enderman);
        const eyes = () => enderman.position.offset(0, 2.55, 0);
        const straight = () => Math.atan2(eyes().y - bot.entity.position.y - 1.62, flat(bot.entity.position, enderman.position));
        // Six seconds of looks at its eyes. A look counts when the enderman stood where it was all through it:
        // one that went elsewhere meanwhile was not looked in the eye.
        let looks = 0, pitch = 0, headPitch = 0;
        const started = Date.now();
        while (Date.now() - started < 6000 || (looks < 20 && Date.now() - started < 60000)) {
            if (!near(enderman)) { await summon(); continue; }
            const stood = enderman.position.clone();
            await bot.lookAt(eyes(), true);
            await delay(100);
            if (!near(enderman) || enderman.position.distanceTo(stood) > 0.5) continue;
            looks++;
            pitch = bot.entity.pitch; headPitch = straight();
            assert.equal(angry(), false, 'it turned on the bot');
        }
        assert.ok(looks >= 20, `the bot looked at the enderman's eyes with it standing there (${looks} looks)`);
        assert.ok(pitch < headPitch - 0.01, `the look was lowered: pitch ${pitch.toFixed(3)}, its eyes at ${headPitch.toFixed(3)}`);
        // The same look without the guard: the game's rule is real, the enderman turns on the bot.
        const unguarded = Date.now();
        while (!angry()) {
            if (Date.now() - unguarded > 30000) throw new Error('it never turned on the bot, stared at with no guard');
            if (!near(enderman)) await summon();
            const to = eyes(), dx = to.x - bot.entity.position.x, dz = to.z - bot.entity.position.z;
            unguardedLook.call(bot, Math.atan2(-dx, -dz), straight(), true);
            await delay(50);
        }
        const angryAfterMs = Date.now() - unguarded;
        await cmd('kill @e[type=enderman]');
        await cmd('time set noon');
        return { looks, lookedPitch: Number(pitch.toFixed(3)), headPitch: Number(headPitch.toFixed(3)), unguardedAngryAfterMs: angryAfterMs };
    });

    // ---- Beside someone it must not hurt ----

    await step('three zombies come between tamed wolves, the bot with a stone sword: it kills them and no blow of its reaches a wolf', async () => {
        await reset({ facing: 90 }); // facing west, where the zombies come from
        // A lane three blocks wide with a wall behind the bot, and wolves along both its sides, clear of the walls: wherever
        // a zombie comes to blows with the bot, one stands beside it, and within three blocks of the bot.
        for (const z of [-2, 2]) await cmd(`fill -14 70 ${z} 2 72 ${z} stone`);
        await cmd('fill 2 70 -1 2 72 1 stone');
        for (const x of [-1.5, -3.5, -5.5, -7.5]) for (const z of [-0.6, 1.6]) await stage.summonOwned('wolf', x, 70, z, { tamed: true });
        await cmd(`give ${NAME} stone_sword`);
        await waitFor(() => raw('wolf').length === 8, 10000, () => 'the wolves came');
        const neighbor = installGoodNeighbor(agent, { config: { ...rootSettings, good_neighbor: { protect_players: true, protect_animals: true } } });
        let wolvesHurt = 0;
        const hurt = entity => { if (entity.name === 'wolf') { wolvesHurt++; trace.note('a wolf hurt'); } };
        bot.on('entityHurt', hurt);
        // Each blow with what the server had been told of the bot's feet by then, for a failure's story: from the ground, a
        // blow sweeps, and it does a tick or two before the bot lands.
        const { write } = bot._client;
        const told = [];
        bot._client.write = function (name, packet, ...rest) {
            const ground = packet?.flags?.onGround ?? packet?.onGround;
            if (ground !== undefined) told.push(`${packet.y?.toFixed(2) ?? ''} ${ground ? 'on the ground' : 'in the air'}`);
            if (name === 'attack' || (name === 'use_entity' && packet.mouse === 1)) trace.note(`a blow, after ${told.slice(-3).join(', ')}`);
            return write.call(this, name, packet, ...rest);
        };
        let started;
        try {
            await delay(2000);
            assert.equal(wolvesHurt, 0, 'nothing but a blow hurts the wolves');
            started = Date.now();
            for (let n = 0; n < 3; n++) {
                await stage.summon('zombie', -10.5, 70, 0.5);
                await waitFor(() => raw('zombie').length === 1, 10000, () => 'the zombie came');
                await waitFor(() => raw('zombie').length === 0, 30000, () => `zombie ${n + 1} still stands: ${JSON.stringify(events)}`);
            }
        } finally {
            bot.off('entityHurt', hurt);
            bot._client.write = write;
            neighbor.stop();
        }
        const cost = { damage, lowestHealth, seconds: Number(((Date.now() - started) / 1000).toFixed(1)) };
        assert.equal(wolvesHurt, 0, `the wolves were hurt ${wolvesHurt} times: ${JSON.stringify(cost)}`);
        assert.equal(raw('wolf').length, 8, 'the wolves still stand');
        return cost;
    });

    // ---- A ghast's fireballs ----

    // A real ghast that can't drift off, 20 blocks away at the bot's own height, for 45 s. Every ball whose flight ends in that
    // time counts; it is sent back when the server has it going west, where it came from, or when its ghast falls to it. The server
    // says where a ball is only twice a second, so how near it came is not to be told from here.
    await step('a ghast shoots at the bot, which holds nothing: it bats most of its fireballs back', async () => {
        await reset({ facing: 90 }); // facing west, where the ghast is
        await cmd(`gamerule ${BY_EDITION.griefing} false`);
        await stage.giveEffect(NAME, 'resistance', 120, 4);
        await stage.giveEffect(NAME, 'regeneration', 120, 2);
        reflexes.mob.mode.on = false; // only the reflex that bats a ball back, not a walk out of the ghast's sight
        const balls = new Map(); // entity id -> { entity, east, back, gone, story }: how far east it was seen to come
        // What became of each ball, tick by tick of the bot's from when it came: where the server put it, whether it
        // was in view, and each swing.
        let tick = 0;
        const tell = (ball, what) => ball?.story.push(`${tick - ball.born} ${what}`);
        const ticked = () => {
            tick++;
            for (const ball of balls.values()) {
                const { x, z } = ball.entity.position;
                if (!ball.gone && x !== ball.x) { ball.x = x; tell(ball, `at ${x.toFixed(1)}, ${z.toFixed(1)}`); }
                if (ball.gone) continue;
                const view = worldQueries(bot).entities(bot).some(e => e.id === ball.entity.id);
                if (view !== ball.view) { ball.view = view; tell(ball, `${view ? 'in' : 'out of'} view, facing ${Math.round(bot.entity.yaw * 57.3)}`); }
            }
        };
        const attack = bot.attack;
        bot.attack = (entity, ...rest) => {
            const by = IN_FLIGHT && ask(bot, IN_FLIGHT)?.(entity);
            try {
                const answer = attack.call(bot, entity, ...rest);
                tell(balls.get(entity.id), `swung${by ? ` at ${by.x.toFixed(1)}` : ''}, facing ${Math.round(bot.entity.yaw * 57.3)}`);
                return answer;
            } catch (error) {
                tell(balls.get(entity.id), `not let swing${by ? ` at ${by.x.toFixed(1)}` : ''}: ${error.message.slice(0, 60)}`);
                throw error;
            }
        };
        const came = entity => { if (entity.name === 'fireball') balls.set(entity.id, { entity, east: entity.position.x, back: false, gone: false, born: tick, story: [] }); };
        const went = entity => { const ball = balls.get(entity.id); if (ball) { ball.gone = true; tell(ball, 'gone'); } };
        const fell = entity => {
            if (entity.name !== 'ghast') return;
            const last = [...balls.values()].at(-1);
            if (last) last.back = true;
        };
        const look = setInterval(() => {
            for (const ball of balls.values()) {
                if (ball.gone) continue;
                const { x } = ball.entity.position;
                if (x < ball.east - 1.5 || ball.entity.velocity?.x < -0.05) ball.back = true;
                ball.east = Math.max(ball.east, x);
            }
        }, 25);
        bot.on('physicsTick', ticked);
        bot.on('entitySpawn', came);
        bot.on('entityGone', went);
        bot.on('entityDead', fell);
        try {
            const started = Date.now();
            while (Date.now() - started < 45000) {
                if (!raw('ghast').length) { await stage.summonGhast(-19.5, 70, 0.5); await delay(1500); }
                // Back to its spot after a blast, facing the ghast.
                if (flat(bot.entity.position, { x: 0.5, z: 0.5 }) > 2) await cmd(`tp ${NAME} 0.5 70 0.5 90 0`);
                await delay(250);
            }
        } finally {
            clearInterval(look);
            bot.off('physicsTick', ticked);
            bot.attack = attack;
            bot.off('entitySpawn', came);
            bot.off('entityGone', went);
            bot.off('entityDead', fell);
            reflexes.mob.mode.on = true;
            await stage.clearEntities();
        }
        const over = [...balls.values()].filter(ball => ball.gone || ball.back);
        const result = { balls: over.length, back: over.filter(ball => ball.back).length };
        assert.ok(result.balls >= 5, `the ghast shot: ${JSON.stringify(result)}`);
        assert.ok(result.back >= result.balls * 0.7, `most came back: ${JSON.stringify(result)}. The others: ${over.filter(ball => !ball.back).map(ball => ball.story.join(', ')).join(' / ')}`);
        return result;
    });

    // ---- A night full of mobs ----

    await step('nuisance: a night of zombies, skeletons and a spider for 60 s: interruptions, path searches, round time', async () => {
        await reset();
        await cmd('time set midnight');
        await stage.giveEffect(NAME, 'resistance', 90, 4);
        await cmd(`give ${NAME} stone_sword`);
        roundMs.length = 0;
        pathSearches = 0;
        for (const [mob, x, z] of [['zombie', 14, 3], ['zombie', -13, 5], ['skeleton', 16, -12], ['spider', -15, -12], ['zombie', 3, 18], ['skeleton', -18, 14]]) {
            // Each skeleton is the archer a night brings, bow in hand.
            if (mob === 'skeleton') await stage.summonArcher(x + 0.5, 70, z + 0.5);
            else await stage.summon(mob, x + 0.5, 70, z + 0.5);
        }
        await delay(60000);
        await cmd('time set noon');
        const moves = decided().length;
        const byMode = Object.fromEntries(['mob_safety', 'self_defense', 'creeper_safety'].map(m => [m, decided(m).length]));
        const sorted = [...roundMs].sort((a, b) => a - b);
        if (!STOCK) assert.ok(moves <= 20, `${moves} reflex moves in a minute`);
        return { reflexes: STOCK ? 'stock' : 'threat', reflexMovesPerMinute: moves, byMode, messagesToModel: messages.length, pathSearches,
            roundMsMedian: sorted[Math.floor(sorted.length / 2)], roundMsP95: sorted[Math.floor(sorted.length * 0.95)], damage, lowestHealth };
    });

    await step('standing by: an item out of reach on a pillar, for 30 s: path searches and round time', async () => {
        await reset();
        await cmd('fill 4 70 0 4 72 0 stone');
        await stage.dropDiamond(4, 73, 0);
        roundMs.length = 0;
        pathSearches = 0;
        await delay(30000);
        const sorted = [...roundMs].sort((a, b) => a - b);
        return { reflexes: STOCK ? 'stock' : 'threat', pathSearches, roundMsMedian: sorted[Math.floor(sorted.length / 2)],
            roundMsP95: sorted[Math.floor(sorted.length * 0.95)], roundMsTotal: roundMs.reduce((a, b) => a + b, 0) };
    });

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
    await stage.stop();
    process.exit(process.exitCode ?? 0);
}
