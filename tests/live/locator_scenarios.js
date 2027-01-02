// SPDX-License-Identifier: CC0-1.0
// Live scenarios for finding a player who is out of view (no model calls, free to run).
//   node tests/live/locator_scenarios.js [--edition=java|bedrock] [--port=55971] [--only=<regex>]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it needs
// Docker (stage.js).
//
//   what the server sends: a second player far off is on the locator bar, and off it while they sneak. The packets that
//     came are in the result, so a run says which of them this edition's server uses.
//   going there: the bot walks to a player 150 blocks off whom it has never seen.
//   below: the player stands in a room under the ground, with a stair down to it some blocks away.
//   following up: the player it follows is on a ledge with a stair at its back, and it finds the stair. With no stair it
//     says once that there is no way, and stands by. Where they come down while it looks, it goes on following.
//   where they look: a player in view speaks while they look at a block the bot has seen, and at one it can't see.
//   gone from the bar: they sneak while the bot is on its way, and it stops and says so.
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { createReport } from './bedrock_fixture.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { tempDir } from '../helpers/temp_dir.js';
import { handling } from '../helpers/turn.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const ONLY = arg('only');
const NAME = 'Seeker', FRIEND = 'Friend', G = GROUND_Y;
const report = createReport();
const stage = await openStage({ port: Number(arg('port') || 55971) });
const cmd = stage.cmd;
let bot, friend;
const step = (name, fn) => (ONLY && !new RegExp(ONLY).test(name) ? null : report.attempt(name, fn));

try {
    const config = { ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true, find_players: true, player_looks: true, training: false, narrate_behavior: false };
    setSettings(config);
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { MemoryBank } = await import('../../src/agent/memory_bank.js');
    const { ask, run, runTogether } = await import('../../src/agent/framework/index.js');
    const { MODULES } = await import('../../src/agent/modules.js');
    const { SITUATION } = await import('../../src/models/points.js');
    const { offerMessage } = await import('../../src/agent/turn/message.js');
    const { OUT_OF_VIEW } = await import('../../src/agent/locator/points.js');
    const skills = await import('../../src/agent/library/skills.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    const packets = {};
    for (const name of ['tracked_waypoint', 'player_location', 'locator_bar']) bot._client.on(name, () => { packets[name] = (packets[name] ?? 0) + 1; });
    await stage.join(bot);
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [], prompter: { profile: {}, getInitModes: () => ({}) },
        openChat() {}, handleMessage: handling(() => {}), memory_bank: new MemoryBank(),
        clearBotLogs() { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt() { bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    const wanted = new Set(['told_once', 'tick_reflexes', 'world_memory', 'fair_play', 'routing', 'find_players', 'player_looks']);
    runTogether(MODULES.filter(module => wanted.has(module.name)), agent, { config, memoryDir: tempDir('locator-memory-'), areasDir: tempDir('locator-areas-') });

    friend = initBot(FRIEND);
    friend.on('error', error => console.error('Second bot error:', error.message));
    await stage.join(friend);
    await stage.noSpawning();
    await cmd('difficulty peaceful');
    await stage.freezeDay();

    const lines = () => ask(agent, OUT_OF_VIEW)();
    const act = fn => agent.actions.runAction('test:find', fn, { timeout: 5 });
    const apart = () => friend.entity.position.distanceTo(bot.entity.position);
    async function put(who, x, y, z) {
        await cmd(`tp ${who.username} ${x + 0.5} ${y} ${z + 0.5}`);
        await waitFor(() => Math.hypot(who.entity.position.x - x - 0.5, who.entity.position.z - z - 0.5) < 1, 10000, () => `${who.username} was not moved`);
        await delay(1500);
    }
    async function places(dx, dy = 0) {
        await agent.actions.stop();
        friend.setControlState('sneak', false);
        await put(bot, 0, G, 0);
        await put(friend, dx, G + dy, 0);
        bot.output = '';
    }

    await step('a player far off is on the bar, and off it while they sneak', async () => {
        await places(150);
        await waitFor(() => lines().length === 1, 15000, () => `nothing is said of the player. Packets: ${JSON.stringify(packets)}`);
        const said = lines()[0];
        assert.match(said, /Friend is out of view\. The locator bar shows them east, within 180 blocks/);
        friend.setControlState('sneak', true);
        await waitFor(() => lines().length === 0, 15000, () => `still said while they sneak: ${lines()}`);
        friend.setControlState('sneak', false);
        await waitFor(() => lines().length === 1, 15000, () => 'they do not come back onto the bar');
        return { said, packets: { ...packets } };
    });
    await step('a player who speaks: where they look, and at what, as far as the bot has seen', async () => {
        await places(6);
        await cmd(`fill -3 ${G} -12 12 ${G + 5} 12 air`);
        await cmd(`fill 1 ${G} 3 5 ${G + 3} 3 stone`);   // hides from the bot what is behind it, and not from them
        await cmd(`setblock 6 ${G + 1} 9 gold_block`);
        await cmd(`setblock 9 ${G} -4 oak_log`);
        await bot.lookAt(friend.entity.position.offset(0, 1.6, 0), true);
        const said = async (x, y, z, words) => {
            await friend.lookAt(new Vec3(x + 0.5, y, z + 0.5), true);
            await delay(1500);
            await offerMessage(agent, FRIEND, words);
            return run(agent, SITUATION, () => [], 'task').find(line => line.includes(`${FRIEND} last spoke`)) ?? 'nothing';
        };
        const log = await said(9, G + 0.5, -4, 'take that one');
        assert.match(log, new RegExp(`stood at \\(6, ${G}, 0\\), looking north-east( and down)?, at oak_log \\(9, ${G}, -4\\)`));
        const hidden = await said(6, G + 1.5, 9, 'over there');
        assert.match(hidden, /looking south\.$/, 'the bot has not seen what they look at');
        const bird = await said(0, G + 1.5, 0, 'hello');
        assert.match(bird, /looking west, at you\.$/);
        return { log, hidden, bird };
    });
    await step('it walks to a player 150 blocks off whom it has never seen', async () => {
        await places(150);
        const result = await act(() => skills.goToPlayer(bot, FRIEND, 3));
        assert.ok(apart() < 6, `it is ${apart().toFixed(1)} blocks off. It said: ${result.message}`);
        assert.doesNotMatch(result.message, /150/, 'where they are is not told');
        return { said: result.message.trim().split('\n').slice(0, 3) };
    });
    // Out of view, the bot knows a player as they last were. It has turned its back on them: a gift goes to them all the same.
    for (const [where, dx] of [['behind the bot, a throw away', 3], ['behind the bot, ten blocks off', 10], ['right beside it', 1]]) {
        await step(`a gift to a player ${where}: they have it`, async () => {
            await places(dx);
            await cmd(`clear ${NAME}`); await cmd(`clear ${FRIEND}`);
            await cmd(`give ${NAME} bread 5`);
            const has = () => friend.inventory.items().filter(item => item.name === 'bread').reduce((sum, item) => sum + item.count, 0);
            const said = [];
            for (let gift = 1; gift <= 3; gift++) {
                await bot.lookAt(friend.entity.position.offset(0, 1.6, 0), true); // it has seen them there
                await delay(500);
                const away = bot.entity.position.minus(friend.entity.position);
                await bot.lookAt(bot.entity.position.plus(away).offset(0, 1.6, 0), true);
                await delay(500);
                const result = await act(() => skills.giveToPlayer(bot, 'bread', FRIEND, 1));
                said.push(result.message.trim().split('\n').pop());
                assert.match(result.message, /Friend received 1 bread/, `gift ${gift}, ${apart().toFixed(1)} blocks off: ${result.message}`);
                // Word of the pickup reaches the bot a moment before the bread reaches their bag.
                await waitFor(() => has() === gift, 3000, () => `they have ${has()} of ${gift}`);
            }
            return { said };
        });
    }
    await step('it finds one in a room under the ground', async () => {
        const deep = 20, x = 60;
        await agent.actions.stop();
        await cmd(`tp ${FRIEND} ${x + 0.5} ${G} 0.5`);
        await delay(2000);
        // Ground of stone with a room deep in it, and a stair from the room that comes up some way off. The bot is on top.
        await cmd(`fill ${x - 28} ${G} -12 ${x + 12} ${G + deep} 12 stone`);
        await cmd(`fill ${x - 2} ${G} -2 ${x + 2} ${G + 2} 2 air`);
        for (let i = 0; i <= deep; i++) await cmd(`fill ${x - 3 - i} ${G + i} 0 ${x - 3 - i} ${G + i + 2} 0 air`);
        await places(x);
        await put(bot, x, G + deep + 1, 0);
        const walked = [], note = setInterval(() => walked.push([bot.entity.position.x, bot.entity.position.y, bot.entity.position.z].map(Math.round).join(' ')), 3000);
        await waitFor(() => lines().some(line => /below/.test(line)), 15000, () => `it is not said that they are below: ${lines()}`);
        const said = lines();
        const result = await act(() => skills.goToPlayer(bot, FRIEND, 3)).finally(() => clearInterval(note));
        assert.ok(apart() < 6, `it is ${apart().toFixed(1)} blocks off. It said: ${result.message}. It was at ${walked.join(', ')}`);
        return { said, told: result.message };
    });
    // A ledge ten high with a sheer front, and steps up its side that begin at its back. They stand by its front.
    const HIGH = 10;
    async function ledge(x, { steps = true } = {}) {
        await places(x + 20); // the land there is loaded
        await cmd(`fill ${x} ${G} -10 ${x + 10} ${G + HIGH - 1} 10 stone`);
        if (steps) for (let i = 0; i < HIGH; i++) await cmd(`fill ${x + 10 - i} ${G} 11 ${x + 10 - i} ${G + i} 11 stone`);
        await put(friend, x + 1, G + HIGH, -2);
        await put(bot, x - 7, G, -2);
        bot.output = '';
    }
    const at = () => [bot.entity.position.x, bot.entity.position.y, bot.entity.position.z].map(Math.round).join(' ');
    const count = text => bot.output.split(text).length - 1;
    /** Follows for as long as `during` takes, and then stops it. */
    async function following(during) {
        const walked = [], note = setInterval(() => walked.push(at()), 3000);
        let ended = null;
        const going = act(() => skills.followPlayer(bot, FRIEND, 3)).then(result => { ended = result; });
        const until = (test, ms, what) => waitFor(() => test() || ended, ms, () => `${what}. It is at ${at()}, ${apart().toFixed(1)} blocks off, and was at ${walked.join(', ')}. It said: ${bot.output}`)
            .then(() => assert.ok(!ended, `it stopped following: ${JSON.stringify(ended)}. It was at ${walked.join(', ')}`));
        try { return await during(until); } finally { clearInterval(note); await agent.actions.stop(); await going; }
    }
    await step('the player it follows is up on a ledge: it finds the stair', async () => {
        await ledge(200);
        return following(async until => {
            const started = Date.now();
            await until(() => apart() < 5 && bot.entity.position.y > G + HIGH - 1, 200000, 'it did not come up');
            const seconds = Math.round((Date.now() - started) / 1000);
            // Its first walk can come round the corner and up the stair already, with nothing to look for.
            assert.ok(count('walking round to look') <= 1, bot.output);
            await put(friend, 209, G + HIGH, 6);
            await until(() => apart() < 6, 20000, 'it does not follow them up there');
            return { seconds };
        });
    });
    await step('they come down while it looks for a way up: it goes on following', async () => {
        await ledge(300);
        return following(async until => {
            await until(() => count('walking round to look') === 1 || apart() < 6, 60000, 'it does not look for a way');
            await delay(3000);
            await put(friend, 285, G, -20);
            const down = Date.now();
            await until(() => apart() < 6, 20000, 'it does not come to them');
            const seconds = Math.round((Date.now() - down) / 1000);
            await put(friend, 270, G, -20);
            await until(() => apart() < 6, 20000, 'it does not follow them on');
            assert.ok(count('walking round to look') <= 1, bot.output);
            return { seconds };
        });
    });
    await step('there is no way up: it says so once, and stands by', async () => {
        await ledge(400, { steps: false });
        return following(async until => {
            const started = Date.now();
            await until(() => count('found none') === 1, 240000, 'it does not say so'); // it looks for three minutes, and ends the walk it is on
            const seconds = Math.round((Date.now() - started) / 1000);
            await delay(60000);
            assert.equal(count('walking round to look'), 1, bot.output);
            await put(friend, 392, G, 14);
            await until(() => apart() < 6, 60000, 'it does not follow them on');
            return { seconds };
        });
    });
    await step('they leave the bar while it is on its way: it stops, and says so', async () => {
        await places(-170);
        const going = act(() => skills.goToPlayer(bot, FRIEND, 3));
        await delay(6000);
        friend.setControlState('sneak', true);
        const result = await Promise.race([going, delay(30000).then(() => { throw new Error('it goes on'); })]);
        assert.match(result.message, /no longer on the locator bar/);
        assert.ok(apart() > 40, `it had ${apart().toFixed(0)} blocks to go`);
        friend.setControlState('sneak', false);
    });

    console.log(JSON.stringify(report.summary()));
    if (report.failed()) process.exitCode = 1;
} catch (error) {
    console.error(error);
    process.exitCode = 1;
} finally {
    friend?.quit?.();
    bot?.quit?.();
    await stage.stop();
    process.exit();
}
