// SPDX-License-Identifier: CC0-1.0
// Live scenarios for what the bot does about enemies it can't simply walk up to and hit: archers out of
// reach, mobs in the air, a pack too big to fight on the ground, a slime underfoot (no model calls, free to run).
//   node tests/live/combat_scenarios.js [--edition=java|bedrock] [--port=55936] [--only=<part of a scene's name>] [--repeat=10] [--stock]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// The bot runs as an agent's modes run it, with no model behind it: under fair play (MC_TEST_FAIR=off for
// none, live_view.js), with world memory and good-neighbor rules on, and with the threat reflexes unless
// --stock, which leaves the fight to Mindcraft's own modes. Each scene sets up enemies with commands and
// checks what the bot did about them: whether it shot, what it hit, whom it spared, where it ended up. The
// test reads raw world data to check; the bot never may.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor } from './stage.js';
import { traceOf } from './trace.js';
import { repeated } from '../helpers/step_repeat.js';
import { fairPlaySettings, lookRound, LIVE_VIEW, LIVE_FAIR, faceExactly, faceToward } from '../helpers/live_view.js';
import { recorderOf } from '../../src/agent/memory/handle.js';
import { tempDir } from '../helpers/temp_dir.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const port = Number(arg('port') || 55936);
const NAME = 'Archer';
const OTHER = 'Passerby';
const results = [];
const ONLY = arg('only');
// --stock: no threat reflexes; Mindcraft's own modes decide every fight.
const STOCK = process.argv.includes('--stock');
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
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

const defaultModes = JSON.parse(readFileSync('profiles/defaults/_default.json', 'utf8')).modes;
const stage = await openStage({ port });
let bot, other, trace, running = true;
try {
    setSettings({ ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true, threat_reflexes: !STOCK, narrate_behavior: false });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { installTickReflexes } = await import('../../src/agent/tick_reflexes/index.js');
    const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
    const { installThreatReflexes } = await import('../../src/agent/reflexes/install.js');
    const { installGoodNeighbor } = await import('../../src/agent/neighbor/install.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    trace = traceOf(bot);
    // Another player, to stand in the way of a shot. It never moves by itself.
    other = initBot(OTHER);
    other.on('error', error => console.error('Other bot error:', error.message));
    await stage.join(other);
    const cmd = stage.cmd;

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
    // The modules a start sets up, in its order: CE's reflexes on the physics tick, then fair play with world
    // memory and routing (world memory alone when fair play is off).
    installTickReflexes(agent);
    const fair = fairPlayAsAtStart(agent, { memoryDir: tempDir('combat-memory-') });
    assert.ok(LIVE_FAIR === 'off' ? !fair : fair, 'fair play installed as asked');
    const neighbor = installGoodNeighbor(agent, { areasDir: tempDir('combat-areas-') });
    assert.ok(neighbor, 'good-neighbor rules installed');
    const reflexes = installThreatReflexes(agent, { ordersDir: tempDir('combat-orders-') });
    assert.ok(STOCK ? !reflexes : reflexes, 'threat reflexes installed, unless --stock');
    bot.on('idle', () => { bot.clearControlStates(); bot.pathfinder.stop(); bot.modes.unPauseAll(); });
    // The agent's update loop: a round of modes every 300 ms.
    (async () => {
        while (running) {
            const started = Date.now();
            try { await bot.modes.update(); } catch (error) { console.error('mode update failed:', error); }
            await delay(Math.max(0, 300 - (Date.now() - started)));
        }
    })().catch(error => console.error('the update loop stopped:', error));

    let damage = 0, lastHealth = 20;
    bot.on('health', () => {
        if (bot.health < lastHealth) damage += lastHealth - bot.health;
        lastHealth = bot.health;
    });
    let otherDamage = 0, otherHealth = 20;
    other.on('health', () => {
        if (other.health < otherHealth) otherDamage += otherHealth - other.health;
        otherHealth = other.health;
    });
    const raw = name => Object.values(bot.entities).filter(e => e.name === name);
    const count = name => bot.inventory.items().filter(item => item.name === name).reduce((sum, item) => sum + item.count, 0);
    const held = () => bot.heldItem?.name ?? 'nothing';
    // What the modes and the reflexes did in the scene, and the shots the good-neighbor guard held, for a
    // failure's message.
    let reflexEvents = [], sceneStart = Date.now();
    bot.on('threat_reflex', event => {
        if (event.event === 'decided' || event.event === 'done') reflexEvents.push(`${((Date.now() - sceneStart) / 1000).toFixed(1)}s ${event.event} ${event.stance ?? ''} ${event.ended ?? event.key ?? ''}`.trim());
    });
    let heldShots = 0;
    bot.on('shot_held', () => { heldShots++; });
    bot.on('shot_held', event => reflexEvents.push(`${((Date.now() - sceneStart) / 1000).toFixed(1)}s shot held (${event.entity?.name ?? 'something'} in the way)`));
    const did = () => [(bot.modes.behavior_log ?? '').trim().split('\n').slice(-12).join(' | '), reflexEvents.slice(-12).join('; ')].filter(Boolean).join(' || ');

    await cmd('difficulty normal');
    await cmd('gamerule mob_griefing false');
    await stage.noSpawning();
    await stage.freezeDay();
    await cmd('weather clear 1000000');
    await stage.keepLoaded(-40, -40, 40, 40);

    // A look all round, recorded, so world memory holds what the scene built behind the bot.
    const lookAbout = async () => {
        if (LIVE_VIEW !== 'all') await lookRound(bot, () => recorderOf(agent).tick({ budgetMs: Infinity }));
    };
    // A flat stone floor with its top at y 69, a wall round the edge, open air above, and the bot at the middle
    // facing east (+x), with the kit given.
    async function reset({ kit = [], aggression = false, facing = -90 } = {}) {
        await stage.clearEntities();
        await stage.clearEntities();
        await cmd('fill -40 66 -40 40 69 40 stone');
        for (const y of [70, 74, 78, 82]) await cmd(`fill -40 ${y} -40 40 ${y + 3} 40 air`);
        for (const [a, b] of [['-40 70 -40', '40 72 -40'], ['-40 70 40', '40 72 40'], ['-40 70 -40', '-40 72 40'], ['40 70 -40', '40 72 40']])
            await cmd(`fill ${a} ${b} stone`);
        stage.fillsFit();
        await cmd('time set noon');
        await cmd(`clear ${NAME}`);
        await stage.clearEffects(NAME);
        await stage.giveEffect(NAME, 'instant_health', 1, 5);
        await stage.giveEffect(NAME, 'saturation', 1, 20);
        await stage.giveEffect(OTHER, 'resistance', 600, 4);
        await cmd(`tp ${OTHER} -30.5 70 -30.5`);
        await agent.actions.stop();
        await waitFor(() => !agent.actions.executing, 20000, () => `still running ${agent.actions.currentActionLabel}`);
        bot.modes.setOn('aggression', aggression);
        for (const [item, n] of kit) await cmd(`give ${NAME} ${item} ${n}`);
        await cmd(`tp ${NAME} 0.5 70 0.5 ${facing} 0`);
        await delay(2000);
        await lookAbout();
        await faceExactly(bot, (180 - facing) * Math.PI / 180, 0);
        messages.length = 0;
        bot.modes.behavior_log = '';
        reflexEvents = []; sceneStart = Date.now(); heldShots = 0;
        damage = 0; lastHealth = bot.health; otherDamage = 0; otherHealth = other.health;
    }
    const BOW = [['bow', 1], ['arrow', 64]];
    // A skeleton in the noon sun burns to death by itself: each one summoned is kept from burning, so it is gone
    // only when the bot killed it.
    const noBurning = () => stage.giveEffect('@e[type=skeleton]', 'fire_resistance', 600, 0);

    // ---- The bow ----

    const shootsOffLedge = async (look = async () => {}) => {
        await reset({ kit: BOW });
        await stage.giveEffect(NAME, 'resistance', 60, 2);
        // Deep enough behind the skeleton that the arrows' knock back doesn't throw it off the far side, out of
        // sight behind the ledge.
        await cmd('fill 12 70 -2 20 72 2 stone');
        await look();
        await stage.summonStill('skeleton', 13.5, 73, 0.5, { wits: true });
        await waitFor(() => raw('skeleton').length === 1, 5000);
        await noBurning();
        const arrows = count('arrow');
        await waitFor(() => raw('skeleton').length === 0, 45000,
            () => `the skeleton still stands: ${arrows - count('arrow')} arrows shot, holding ${held()}, ${did()}`);
        assert.ok(arrows - count('arrow') > 0, 'it was shot down, not gone some other way');
        return { arrowsShot: arrows - count('arrow'), damage };
    };
    await step('a skeleton on a ledge with no way up: the bot shoots it down with its bow', () => shootsOffLedge());

    // Facing 40 degrees past it and a little down, a player's screen shows the skeleton's legs and not its head.
    await step('the same skeleton at the edge of the screen: the bot turns to it and shoots', async () => {
        bot.modes.setOn('idle_staring', false); // the idle look-around would turn the bot from where the scene has it look
        try { return await shootsOffLedge(() => faceExactly(bot, (40 - 90) * Math.PI / 180, -20 * Math.PI / 180)); }
        finally { bot.modes.setOn('idle_staring', true); }
    });

    // The skeletons in the next three have their wits, so each is one the bot would shoot at, but for what the
    // step puts in the way: a wall, a player, a name tag.
    await step('a skeleton behind a wall: no arrow is shot at it', async () => {
        await reset({ kit: BOW });
        await cmd('fill 8 70 -3 8 73 3 stone');
        await stage.summonStill('skeleton', 12.5, 70, 0.5, { wits: true });
        await waitFor(() => raw('skeleton').length === 1, 5000);
        await noBurning();
        const arrows = count('arrow');
        await delay(10000);
        assert.equal(arrows - count('arrow'), 0, `${arrows - count('arrow')} arrows shot at a skeleton behind a wall: ${did()}`);
        return {};
    });

    await step('another player in the line of fire: the bot holds its shot', async () => {
        await reset({ kit: BOW });
        await stage.giveEffect(NAME, 'resistance', 60, 4);
        // On the ground, straight ahead: an arrow at it flies level, through the player standing between.
        await stage.summonStill('skeleton', 12.5, 70, 0.5, { wits: true });
        await cmd(`tp ${OTHER} 6.5 70 0.5`);
        await waitFor(() => raw('skeleton').length === 1, 5000);
        await noBurning();
        // The bot's own arrows (the skeleton's may hit the player too): each one that spawns at the bot is
        // followed, and how near it came to the player's body kept. A shot lobbed over the player's head is let
        // go, as a player would; one that meets the player is not.
        const passerby = () => bot.players?.[OTHER]?.entity;
        const closest = new Map(); // arrow id -> nearest it came to the player's middle
        const follow = entity => {
            if (!closest.has(entity.id)) return;
            const body = passerby()?.position;
            if (body) closest.set(entity.id, Math.min(closest.get(entity.id), entity.position.distanceTo(body.offset(0, 0.9, 0))));
        };
        const onSpawn = entity => {
            if (entity.name !== 'arrow' || entity.position.distanceTo(bot.entity.position.offset(0, 1.5, 0)) > 2.5) return;
            closest.set(entity.id, Infinity);
            follow(entity);
        };
        bot.on('entitySpawn', onSpawn);
        bot.on('entityMoved', follow);
        const arrows = count('arrow');
        try { await delay(10000); } finally { bot.off('entitySpawn', onSpawn); bot.off('entityMoved', follow); }
        const near = [...closest.values()].filter(distance => distance < 1.2);
        assert.equal(near.length, 0, `${near.length} of the bot's arrows met the player (nearest ${near.map(d => d.toFixed(1))}): ${did()}`);
        // And the guard was put to the test: a shot was drawn that would have met the player, and held.
        assert.ok(heldShots > 0, `no shot was drawn and held, so nothing was tested: ${did()}`);
        return { heldShots, shot: arrows - count('arrow'), nearest: Math.min(...closest.values()) };
    });

    await step('a named skeleton, which good-neighbor rules leave alone: no arrow is shot at it', async () => {
        await reset({ kit: BOW });
        await stage.giveEffect(NAME, 'resistance', 60, 2);
        await cmd('fill 12 70 -1 14 72 1 stone');
        await stage.summonOwned('skeleton', 13.5, 73, 0.5, { name: 'Bones', wits: true });
        await waitFor(() => raw('skeleton').length === 1, 5000);
        await noBurning();
        const arrows = count('arrow');
        await delay(10000);
        assert.equal(raw('skeleton').length, 1, 'the named skeleton is still there');
        assert.equal(arrows - count('arrow'), 0, `${arrows - count('arrow')} arrows shot at a named skeleton: ${did()}`);
        return {};
    });

    await step('a blaze hovering in the open: the bot shoots it down', async () => {
        await reset({ kit: BOW });
        await stage.giveEffect(NAME, 'fire_resistance', 120, 0);
        await stage.giveEffect(NAME, 'resistance', 120, 2);
        await stage.summonStill('blaze', 14.5, 74, 0.5, { wits: true });
        await waitFor(() => raw('blaze').length === 1, 5000);
        const arrows = count('arrow');
        await waitFor(() => raw('blaze').length === 0, 60000,
            () => `the blaze still flies: ${arrows - count('arrow')} arrows shot, holding ${held()}, ${did()}`);
        assert.ok(arrows - count('arrow') > 0, 'it was shot down, not gone some other way');
        return { arrowsShot: arrows - count('arrow'), damage };
    });

    // ---- No bow ----

    await step('phantoms about and no bow: the bot takes its sword in hand', async () => {
        // The dirt goes in the first slot of the hotbar, the one in hand.
        await reset({ kit: [['dirt', 1], ['iron_sword', 1]] });
        assert.equal(held(), 'dirt', 'the bot starts with dirt in hand');
        // Ahead and up where a player looking ahead sees it (one straight overhead is out of a player's view), kept
        // from burning in the noon sun.
        await stage.summonStill('phantom', 14.5, 76, 0.5);
        await waitFor(() => raw('phantom').length === 1, 5000);
        await stage.giveEffect('@e[type=phantom]', 'fire_resistance', 600, 0);
        // An idle bot looks about, and may have turned from the phantom before it came: through a player's screen
        // it had it in view for under a second, or not at all. The scene is about what it does on seeing one.
        await faceToward(bot, raw('phantom')[0].position);
        await waitFor(() => held() === 'iron_sword', 10000, () => `holding ${held()}`);
        return {};
    });

    // ---- Melee ----

    // Mindcraft-CE builds up out of a pack's reach as part of `aggression`. With the threat reflexes on, the
    // fight takes the pack first: with no orders in the profile, a bot with a sword fights zombies however many
    // come. So with --stock the pack is built away from, and with the reflexes it is beaten on the ground.
    // Under fair play Mindcraft-CE doesn't build up: it asks for the six cells over the bot to be known open, and
    // a look into open sky shows none past the third (nothing there to see). It fights on the ground instead.
    const TOWERS = STOCK && LIVE_FAIR === 'off';
    await step(TOWERS
        ? 'a pack of four zombies, aggression on, cobblestone at hand: the bot builds up out of their reach'
        : 'a pack of four zombies, aggression on, a sword and cobblestone at hand: the fight beats them on the ground', async () => {
        await reset({ kit: [['iron_sword', 1], ['cobblestone', 32]] });
        await stage.giveEffect(NAME, 'resistance', 60, 2);
        // A player about to build up has seen the open sky over their head; a look level doesn't show it.
        const ahead = bot.entity.yaw;
        await faceExactly(bot, ahead, Math.PI / 2 - 0.05);
        await delay(500);
        recorderOf(agent)?.tick({ budgetMs: Infinity });
        await faceExactly(bot, ahead, 0);
        // Aggression comes on once the whole pack is in view: the decision is made on what the bot sees, and a
        // fight begun on the first zombie to show is not given up for the pack that follows it.
        await stage.summonTogether('zombie', [[6.5, 70, -2.5], [6.5, 70, 3.5], [7.5, 70, 0.5], [5.5, 70, 0.5]], NAME);
        await waitFor(() => raw('zombie').length === 4, 5000);
        bot.modes.setOn('aggression', true);
        if (TOWERS) {
            await waitFor(() => bot.entity.position.y >= 72, 20000,
                () => `the bot stayed on the ground at y ${bot.entity.position.y.toFixed(1)}: ${did()}`);
            return { damage, peakY: Number(bot.entity.position.y.toFixed(1)) };
        }
        await waitFor(() => raw('zombie').length === 0, 40000, () => `${raw('zombie').length} zombies left, ${damage} damage taken: ${did()}`);
        return { damage };
    });

    // Without a weapon the fight takes on one zombie, and the mob reflex deals with the pack (build_up.js): with
    // blocks at hand and open sky over it, up, whichever way the bot sees.
    if (!STOCK) await step('a pack of four zombies, the bot unarmed with cobblestone at hand: it builds up out of their reach and stays up', async () => {
        await reset({ kit: [['cobblestone', 32]] });
        await stage.giveEffect(NAME, 'resistance', 60, 2);
        await stage.summonTogether('zombie', [[8.5, 70, -2.5], [8.5, 70, 3.5], [9.5, 70, 0.5], [7.5, 70, 0.5]], NAME);
        await waitFor(() => raw('zombie').length === 4, 5000);
        await waitFor(() => bot.entity.position.y >= 72.9 && bot.entity.onGround, 20000,
            () => `the bot stayed at y ${bot.entity.position.y.toFixed(1)}, ${damage} damage taken: ${did()}`);
        const [atTop, hurtBefore] = [bot.entity.position.y, damage];
        await delay(5000);
        assert.ok(bot.entity.position.y >= atTop - 0.1, `it came down to y ${bot.entity.position.y.toFixed(1)}: ${did()}`);
        assert.equal(damage, hurtBefore, 'nothing reaches it up there');
        return { damage, left: raw('zombie').length };
    });

    await step('a small slime at the bot\'s feet: it is swiped at where the bot stands', async () => {
        await reset({ kit: [['iron_sword', 1]] });
        await stage.giveEffect(NAME, 'resistance', 60, 4);
        await stage.summonSmall('slime', 2.0, 70, 0.5);
        await waitFor(() => raw('slime').length >= 1, 5000);
        await waitFor(() => raw('slime').length === 0, 20000, () => `the slime is still there, ${flat(bot.entity.position, raw('slime')[0].position).toFixed(1)} away`);
        return { damage };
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
    other?.quit();
    await stage.stop();
    process.exit(process.exitCode ?? 0);
}
