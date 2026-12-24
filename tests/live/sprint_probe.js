// SPDX-License-Identifier: CC0-1.0
// Does the server go on sprinting a player after the bot lets go of sprint? (no model calls, free to run)
//   node tests/live/sprint_probe.js [--edition=java|bedrock] [--port=55990] [--trace]
//                                     [--speed=0.1] [--sprint=0.3] [--hold] [--break=1]
//                                     [--effect=speed:1] [--floor=soul_sand] [--boots=soul_speed:3] [--frozen]
//
// On flat ground a bot walks east in a straight line for 100 ticks, four times: walking only, and with sprint
// held for the first 1, 5 and all 100 ticks. A second bot stands by and watches, and what it is told of the first
// one's place is where the server has that player. Each run prints how far the bot took itself to have gone, where
// the server had it at the end, the widest gap between the two, and every correction the server sent (Bedrock) or
// every time it moved the bot (Java). --trace prints both places for each tick.
//
// A Bedrock server steps the player itself from each tick's keys, and puts the bot where it has the player once
// the two are half a block apart. So the bot's own physics has to agree with the server's: the options try other
// numbers and key presses, to find what does.
//   --speed=, --sprint=   the bot's own walking speed, and what sprinting adds to it (prismarine-physics)
//   --hold                go on sprinting for as long as the bot walks forward
//   --break=N             let go of forward too for N ticks when sprint is let go, as a player does to stop sprinting
//
// What the server does to a player's speed reaches the bot as its movement speed attribute. These say whether the
// bot's physics takes it in, by how far it gets beside a run without them (effects count from level 0):
//   --effect=NAME[:LEVEL]     an effect on the bot, such as speed:1 or slowness:0
//   --floor=BLOCK, --boots=ENCHANTMENT:LEVEL (Java)   another floor, and enchanted boots on the bot
//   --frozen (Java)           the bot has stood in powder snow until it was frozen
//
// A probe to read, not a test: it passes whatever it finds.
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor, EDITION } from './stage.js';

const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || 55990);
const TRACE = process.argv.includes('--trace');
const WALKER = 'Runner', WATCHER = 'Looker';
const WALK_TICKS = 100;
const number = name => { const text = process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1]; return text === undefined ? null : Number(text); };
const SPEED = number('speed'), SPRINT = number('sprint'), HOLD = process.argv.includes('--hold'), BREAK = number('break');

const word = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const EFFECT = word('effect')?.split(':'), FLOOR = word('floor') ?? 'grass_block', BOOTS = word('boots')?.split(':'), FROZEN = process.argv.includes('--frozen');

const stage = await openStage({ port });
let walker, watcher;
try {
    setSettings({ ...rootSettings, ...stage.settings });
    const { initBot } = await import('../../src/utils/mcdata.js');
    walker = initBot(WALKER);
    walker.on('error', error => console.error('Bot error:', error.message));
    await stage.join(walker);
    watcher = initBot(WATCHER);
    watcher.on('error', error => console.error('Bot error:', error.message));
    await stage.join(watcher);
    const cmd = stage.cmd;
    await stage.keepLoaded(-8, -8, 40, 8);
    await cmd('fill -4 -60 -3 36 -56 3 air');
    await cmd(`fill -4 -61 -3 36 -61 3 ${FLOOR}`);
    if (BOOTS) await cmd(`item replace entity ${WALKER} armor.feet with diamond_boots[enchantments={${BOOTS[0]}:${BOOTS[1]}}]`);
    await cmd(`tp ${WATCHER} 12.5 -60 6.5 180 0`);
    await delay(1500);

    const ticks = n => new Promise(resolve => {
        let left = n;
        const onTick = () => { if (--left <= 0) { walker.off('physicsTick', onTick); resolve(); } };
        walker.on('physicsTick', onTick);
    });
    // Where the server has the walker, as the watcher is told.
    const seen = () => watcher.players[WALKER]?.entity?.position;

    if (SPEED !== null) walker.physics.playerSpeed = SPEED;
    if (SPRINT !== null) walker.physics.sprintSpeed = SPRINT;
    console.log(JSON.stringify({ playerSpeed: walker.physics.playerSpeed, sprintSpeed: walker.physics.sprintSpeed, hold: HOLD }));
    const runs = [];
    for (const sprintTicks of [0, 1, 5, 100]) {
        walker.clearControlStates();
        await cmd(`tp ${WALKER} 0.5 -60 0.5 -90 0`);
        await waitFor(() => Math.abs(walker.entity.position.x - 0.5) < 0.05 && Math.abs(walker.entity.position.z - 0.5) < 0.05, 10000, () => 'the walker was never put at the start');
        if (EFFECT) await stage.giveEffect(WALKER, EFFECT[0], 60, Number(EFFECT[1] ?? 0));
        if (FROZEN) {
            await cmd('fill 0 -60 0 0 -59 0 powder_snow');
            await delay(9000);
            await cmd('fill 0 -60 0 0 -59 0 air');
        }
        await delay(FROZEN ? 100 : 1500);
        await walker.look(-Math.PI / 2, 0, true); // east
        await ticks(5);
        const corrections = [];
        let tick = 0;
        const onCorrection = packet => corrections.push({ tick, serverTick: Number(packet.tick), x: Number(packet.position.x.toFixed(3)), speed: Number((packet.delta?.x ?? 0).toFixed(3)) });
        const onMoved = packet => corrections.push({ tick, x: Number(Number(packet.x).toFixed(3)) });
        if (EDITION === 'bedrock') walker._client.on('correct_player_move_prediction', onCorrection);
        else walker._client.on('position', onMoved);
        const trace = [];
        let widest = 0;
        const onTick = () => {
            tick++;
            const own = walker.entity.position.x, theirs = seen()?.x;
            if (Number.isFinite(theirs)) widest = Math.max(widest, Math.abs(theirs - own));
            trace.push(`${tick}: bot ${own.toFixed(3)} z ${walker.entity.position.z.toFixed(3)} v ${walker.entity.velocity.x.toFixed(4)} server ${Number.isFinite(theirs) ? theirs.toFixed(3) : '?'} sprint ${walker.controlState.sprint}`);
        };
        walker.on('physicsTick', onTick);
        walker.setControlState('forward', true);
        if (sprintTicks) {
            walker.setControlState('sprint', true);
            await ticks(sprintTicks);
            if (!HOLD) walker.setControlState('sprint', false);
            if (BREAK) { walker.setControlState('forward', false); await ticks(BREAK); walker.setControlState('forward', true); }
        }
        await ticks(WALK_TICKS - sprintTicks);
        const moving = walker.entity.position.x;
        const speed = Number((walker.entity.velocity?.x ?? 0).toFixed(3));
        walker.clearControlStates();
        await ticks(30);
        walker.off('physicsTick', onTick);
        if (EDITION === 'bedrock') walker._client.off('correct_player_move_prediction', onCorrection);
        else walker._client.off('position', onMoved);
        await delay(1000);
        const run = {
            sprintTicks, botWentTo: Number(moving.toFixed(3)), speedAtTheEnd: speed, botStoppedAt: Number(walker.entity.position.x.toFixed(3)),
            serverHasItAt: Number(seen()?.x?.toFixed(3)), widestGap: Number(widest.toFixed(3)), corrections,
        };
        runs.push(run);
        console.log(JSON.stringify(run));
        if (TRACE) console.log(trace.join('\n'));
    }
    console.log(JSON.stringify({ status: 'passed', edition: EDITION, runs: runs.length }));
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message }));
    process.exitCode = 1;
} finally {
    walker?.quit();
    watcher?.quit();
    await stage.stop();
}
