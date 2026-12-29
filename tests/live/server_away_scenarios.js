// SPDX-License-Identifier: CC0-1.0
// Live checks of a bot whose Minecraft server goes away and comes back: the MindServer, the agent's own process and a
// real server that is stopped and started again. No model calls, free to run.
//   node tests/live/server_away_scenarios.js [--edition=java|bedrock] [--mind-port=8091] [--only=ban]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker.
//
//   1. The server is away for over a minute, longer than the quick tries last. The bot waits, says so once, and is back
//      in the game once the server is.
//   2. The server goes away again and the bot is stopped as it waits: it stays out, also with the server back, until it
//      is started.
//   3. Java only: a bot that is banned is given up on.
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { EDITION, delay, waitFor } from './stage.js';
import { createReport } from './bedrock_fixture.js';
import { openPlayWorld } from '../helpers/play_world.js';
import { startAgent } from '../helpers/whole_agent.js';
import { tempDir } from '../helpers/temp_dir.js';
import { fairPlaySettings } from '../helpers/live_view.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const NAME = 'CEAway', only = arg('only')?.split(','), { step, summary } = createReport();
const scene = async (name, title, fn) => { if (!only || only.includes(name)) await step(title, fn); };
const dir = tempDir('server-away-live-'), saves = [];

let world = await openPlayWorld({ edition: EDITION, difficulty: 'peaceful' });
const { port } = world.settings;
/** Stops the server, world kept, and starts it again on its port. */
const close = async () => { saves.unshift(path.join(dir, `world-${saves.length}`)); await world.close(saves[0]); world = null; };
const open = async () => {
    world = await openPlayWorld({ edition: EDITION, difficulty: 'peaceful', from: saves[0], port });
    assert.equal(world.settings.port, port, 'the port is still free');
};

let agent = null;
try {
    const replies = path.join(dir, 'replies.json');
    writeFileSync(replies, '[]');
    rmSync(`bots/${NAME}`, { recursive: true, force: true }); // this script's own bot: nothing kept from its last run
    agent = await startAgent({ dir, spawnMs: 180000, profile: { name: NAME, model: { api: 'replay', model: replies }, embedding: false, cooldown: 0, use_function_calling: true, use_brain_agent: false,
        modes: { item_collecting: false, hunting: false, elbow_room: false, idle_staring: false, torch_placing: false } }, settings: {
        ...world.settings, ...fairPlaySettings(), mindserver_port: Number(arg('mind-port') || 8091), init_message: '', num_examples: 0, max_messages: 200, load_memory: false } });
    const status = () => agent.status() ?? {};
    const say = () => `${JSON.stringify(status())}\n${agent.log.slice(-3000)}`;
    const waits = from => agent.log.slice(from).match(/goes on trying/g)?.length ?? 0;
    await waitFor(() => status().in_game, 30000, say);

    await scene('back', 'a server that is away for over a minute gets its bot back', async () => {
        const from = agent.log.length, left = Date.now();
        await close();
        await waitFor(() => status().waiting, 120000, say);
        const waited = Date.now() - left;
        const quiet = agent.log.length;
        await delay(Math.max(35000, 75000 - waited)); // over a minute in all, and a slow try in it
        assert.equal(waits(from), 1);
        assert.doesNotMatch(agent.log.slice(quiet), /LoginGuard|Starting agent|Client connected|disconnected/, 'what a slow try prints stays out of the console');
        assert.equal(status().waiting, true, say());
        assert.equal(agent.running, true);
        const away = Date.now() - left;
        await open();
        const back = Date.now();
        await waitFor(() => status().in_game, 200000, say);
        assert.equal(status().waiting, false);
        assert.equal(waits(from), 1);
        return { awayS: Math.round(away / 1000), backAfterS: Math.round((Date.now() - back) / 1000) };
    });

    await scene('stop', 'a bot stopped as it waits stays out until it is started', async () => {
        await close();
        await waitFor(() => status().waiting, 120000, say);
        assert.deepEqual(await agent.ask('stop-agent'), { success: true });
        await waitFor(() => !status().waiting, 1000, say);
        await open();
        await delay(75000); // two of the tries it would have made
        assert.deepEqual([status().in_game, status().socket_connected, status().waiting], [false, false, false], say());
        assert.deepEqual(await agent.ask('restart-agent'), { success: true });
        await waitFor(() => status().in_game, 60000, say);
    });

    // A Bedrock server has no list of the banned.
    if (EDITION === 'java') await scene('ban', 'a banned bot is given up on', async () => {
        const from = agent.log.length;
        await world.command(`ban ${NAME}`);
        await waitFor(() => /giving up/.test(agent.log.slice(from)), 150000, say);
        assert.deepEqual([status().waiting, waits(from)], [false, 0]);
        assert.equal(agent.log.slice(from).match(/attempt \d of 5/g).length, 5);
    });
} catch (error) {
    process.exitCode = 1;
    console.error(error);
} finally {
    console.log(JSON.stringify(summary()));
    await agent?.stop();
    await world?.close();
    process.exit(process.exitCode ?? 0);
}
