// SPDX-License-Identifier: CC0-1.0
// Live checks of what a companion goes by in the people around it, on either edition (no model calls, free to run).
//   node tests/live/companion_scenarios.js [--edition=java|bedrock] [--port=55971]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js).
//
// A second bot plays Sam, a player. What the unit tests make up is what only a server can show: where a thing tossed from
// someone's hands appears, when a swing is told beside the blow it goes with, how a death is worded, and how the day turns.
//   1. A toss the bot picks up is a gift from Sam; a block's drop near Sam is not.
//   2. Sam's blow is down to Sam; being hurt with Sam only standing by is not.
//   3. Being killed by Sam is remembered of Sam.
//   4. Of what Sam says in open chat, the bot takes what is said to it.
//   5. The next dawn has the day written up, once, with all of that in it, and the entry comes to mind there.
import assert from 'node:assert/strict';
import path from 'node:path';
import { existsSync } from 'node:fs';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { createReport } from './bedrock_fixture.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { fairPlayAsAtStart } from '../helpers/fair_play_at_start.js';
import { offerMessage } from '../../src/agent/turn/message.js';
import { replying } from '../helpers/turn.js';
import { tempDir } from '../helpers/temp_dir.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const NAME = 'Andy', SAM = 'Sam', G = GROUND_Y;
const { step, summary, passed } = createReport();

const stage = await openStage({ port: Number(arg('port') || 55971) });
const cmd = stage.cmd;
let bot, sam;
try {
    const config = { ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true, agent_mode: 'companion', addressing: true, people: true, diary: true };
    setSettings(config);
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ask, run, runTogether } = await import('../../src/agent/framework/index.js');
    const { SITUATION } = await import('../../src/models/points.js');
    const { OPEN_CHAT } = await import('../../src/agent/turn/points.js');
    const { DIARY } = await import('../../src/agent/diary/points.js');
    const { PEOPLE } = await import('../../src/agent/people/points.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const modules = await Promise.all(['addressing', 'people', 'diary'].map(async name => (await import(`../../src/agent/${name}/index.js`)).default));

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    const written = [];
    const agent = {
        name: NAME, bot, blocked_actions: [], shut_up: false,
        prompter: { profile: {}, use_brain: false, getInitModes: () => ({}), promptAside: (role, _instructions, text) => {
            written.push(text);
            return Promise.resolve(JSON.stringify({ entry: 'Sam gave me bread and then a beating.', salience: 4, people: [{ name: SAM, treated: -1, note: 'Has a temper.' }], idea: '' }));
        } },
        openChat: () => {}, clearBotLogs: () => {}, requestInterrupt: () => {}, isIdle: () => true,
        routeResponse: replying(() => Promise.resolve('chat')),
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    bot.modes.pause?.('self_defense');
    fairPlayAsAtStart(agent, { memoryDir: tempDir('companion-memory-'), config });
    const dir = tempDir('companion-');
    runTogether(modules, agent, { config, dir });
    const people = ask(agent, PEOPLE), told = () => run(agent, SITUATION, () => [], 'conversation').join('\n');
    const deeds = kind => people.get(SAM)?.deeds.find(deed => deed.kind === kind);
    const heard = [];
    bot.on('chat', async (speaker, text) => {
        if (speaker !== SAM) return;
        const mine = await ask(agent, OPEN_CHAT)(speaker, text);
        heard.push({ text, mine });
        if (mine) void offerMessage(agent, speaker, text); // as the agent's own listener has it come in
    });

    // Joined last, so the game data is read from Sam's connection from here on: the same server's, so the same data.
    sam = initBot(SAM);
    sam.on('error', error => console.error('Bot error:', error.message));
    await stage.join(sam);
    await stage.freezeDay();
    await stage.noSpawning();
    await cmd(`fill -8 ${G} -8 8 ${G + 5} 8 air`);
    await cmd(`fill -8 ${G - 1} -8 8 ${G - 1} 8 stone`);
    await stage.clearEntities();

    /** The two face to face, `apart` blocks between them, the bot at the middle looking east at Sam. */
    async function face(apart) {
        await cmd(`tp ${NAME} 0.5 ${G} 0.5 -90 0`);
        await cmd(`tp ${SAM} ${0.5 + apart} ${G} 0.5 90 0`);
        await waitFor(() => bot.entity.position.distanceTo(new Vec3(0.5, G, 0.5)) < 0.6 && bot.players[SAM]?.entity, 15000, () => `the bot is at ${bot.entity.position}`);
        await delay(1500);
        await sam.lookAt(bot.entity.position.offset(0, 1.6, 0), true);
        await delay(500);
    }

    await step('a thing Sam tosses and the bot picks up is a gift', async () => {
        await face(3);
        await cmd(`give ${SAM} bread 3`);
        await waitFor(() => sam.inventory.items().some(item => item.name === 'bread'), 8000, () => 'Sam has no bread');
        await sam.tossStack(sam.inventory.items().find(item => item.name === 'bread'));
        await waitFor(() => bot.inventory.items().some(item => item.name === 'bread'), 10000, () => 'the bot never picked it up');
        await waitFor(() => deeds('gift'), 3000, () => `it is not down to Sam: ${people.about(SAM)}`);
        assert.deepEqual(deeds('gift').items, { bread: 3 });
        return { about: people.about(SAM) };
    });

    await step('what a block near Sam drops is no gift', async () => {
        await face(1);
        await cmd(`setblock 0 ${G} 3 dirt`);
        await cmd(`setblock 0 ${G} 3 air destroy`);
        await delay(1000);
        // It rolls some way, and may stop out of reach of the spot.
        const dropped = bot.nearestEntity(entity => entity.name === 'item' && entity.position.distanceTo(new Vec3(0.5, G, 3.5)) < 3)?.position;
        assert.ok(dropped, 'the bot sees no dirt');
        await cmd(`tp ${NAME} ${dropped.x.toFixed(2)} ${G} ${dropped.z.toFixed(2)} -90 0`);
        await waitFor(() => bot.inventory.items().some(item => item.name === 'dirt'), 10000, () => `the bot never picked up the dirt at ${dropped}`);
        await delay(500);
        assert.deepEqual(deeds('gift').items, { bread: 3 });
    });

    await step('Sam\'s blow is down to Sam', async () => {
        await face(2);
        // A bare hand takes one health, which a peaceful world gives back within the second: the hurt is what lasts.
        let hurt = false;
        const onHurt = entity => { if (entity === bot.entity) hurt = true; };
        bot.on('entityHurt', onHurt);
        sam.attack(sam.players[NAME].entity);
        await waitFor(() => hurt, 5000, () => 'the bot was not hurt');
        bot.off('entityHurt', onHurt);
        await waitFor(() => deeds('hit'), 2000, () => 'nobody was named for it');
        assert.equal(deeds('hit').times, 1);
    });

    await step('being hurt with Sam only standing by is not', async () => {
        await face(2);
        await delay(1000);
        const health = bot.health;
        await cmd(`damage ${NAME} 2`);
        await waitFor(() => bot.health < health, 5000, () => `the bot was not hurt: ${bot.health}`);
        await delay(1000);
        assert.equal(deeds('hit').times, 1);
    });

    await step('being killed by Sam is remembered of Sam', async () => {
        await face(2);
        const died = new Promise(resolve => bot.once('messagestr', (text, _position, message) => resolve({ text, translate: message?.translate })));
        await cmd(stage.edition === 'bedrock' ? `damage ${NAME} 100 entity_attack entity ${SAM}` : `damage ${NAME} 100 minecraft:player_attack by ${SAM}`);
        const said = await Promise.race([died, delay(8000).then(() => ({ text: 'nothing' }))]);
        await waitFor(() => deeds('killed'), 5000, () => `the server said: ${JSON.stringify(said)}`);
        await waitFor(() => bot.health > 0, 15000, () => 'the bot is not back');
        return said;
    });

    await step('of what Sam says in open chat, the bot takes what is said to it', async () => {
        await face(3);
        sam.chat('Bob, that was fun');
        await delay(700);
        sam.chat(`sorry ${NAME}`);
        await delay(700);
        sam.chat('friends again?');
        await waitFor(() => heard.length >= 3, 8000, () => JSON.stringify(heard));
        // Bob is not on the server, so nobody but the bot can be meant.
        assert.deepEqual(heard.map(line => line.mine), [true, true, true]);
        await cmd(`tp ${SAM} 3.5 ${G} 0.5 90 0`);
        return { heard };
    });

    await step('the next dawn has the day written up once, and the entry comes to mind there', async () => {
        const diary = ask(agent, DIARY), day = bot.time.day;
        assert.ok(diary.today().some(fact => fact.text.startsWith('You died')), JSON.stringify(diary.today()));
        assert.equal(written.length, 0, 'not while the day lasts');
        await cmd('time add 24000');
        await waitFor(() => bot.time.day > day, 10000, () => `the day is ${bot.time.day}, was ${day}`);
        await waitFor(() => written.length, 15000, () => 'the day was never written up');
        assert.match(written[0], /Gave you 3 bread/);
        assert.match(written[0], /Killed you/);
        await delay(12000);
        assert.equal(written.length, 1);
        assert.match(told(), /From your diary:\n- yesterday, with Sam: Sam gave me bread and then a beating\./);
        assert.match(told(), /Has a temper/);
        return { given: written[0], told: told() };
    });

    await step('both books are written to disk as the agent ends', async () => {
        const { kernelOf } = await import('../../src/agent/framework/index.js');
        await kernelOf(agent).end();
        assert.ok(existsSync(path.join(dir, 'people.json')));
        assert.ok(existsSync(dir));
    });
} catch (error) {
    process.exitCode = 1;
    console.error(error);
} finally {
    console.log(JSON.stringify(summary()));
    for (const each of [sam, bot]) try { each?.quit(); } catch { /* gone already */ }
    await stage.stop();
    process.exit(process.exitCode ?? 0);
}
