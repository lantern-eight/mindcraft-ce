// SPDX-License-Identifier: CC0-1.0
// Live checks of the worlds a long play is played in (tests/helpers/play_world.js): one is saved while a bot plays in it,
// and gone on from later as it was then. No agent and no model calls, free to run.
//   node tests/live/play_world_scenarios.js [--edition=java|bedrock]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { EDITION, delay, waitFor } from './stage.js';
import { createReport } from './bedrock_fixture.js';
import { openPlayWorld } from '../helpers/play_world.js';
import { tempDir } from '../helpers/temp_dir.js';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';

const NAME = 'CESaved', { step, summary } = createReport();
// A Bedrock server writes what happens to its world, and to a bag, some seconds later: 8 to 13 of them on a quiet machine
// and more on a busy one. A save made as it runs is that much behind.
const BEHIND_MS = 30_000;
const dir = tempDir('play-world-'), halfway = path.join(dir, 'halfway'), ended = path.join(dir, 'ended');

async function join(world) {
    setSettings({ ...rootSettings, ...world.settings });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const bot = initBot(NAME);
    bot.on('error', error => console.error(`${NAME}:`, error.message));
    await once(bot, 'spawn');
    await waitFor(() => bot.inventory && bot.entity?.position && bot.blockAt(bot.entity.position), 60000, () => 'the land did not come');
    await delay(3000);
    return bot;
}
const count = (bot, name) => bot.inventory.items().filter(item => item.name === name).reduce((sum, item) => sum + item.count, 0);
const leave = async bot => { bot.quit(); await delay(2500); };

let world = null, mark = null;
/** What the bot carries, where it stands and what is on the mark, as the bot finds them. */
const found = bot => ({ sticks: count(bot, 'stick'), mark: bot.blockAt(mark)?.name, near: bot.entity.position.distanceTo(mark) < 6 });
try {
    await step('a world is saved while a bot plays in it, and the play goes on', async () => {
        world = await openPlayWorld({ edition: EDITION, seed: 2026 });
        const bot = await join(world);
        mark = bot.entity.position.floored().offset(1, 2, 0);
        await world.command(`give ${NAME} stick 7`);
        await world.command(`setblock ${mark.x} ${mark.y} ${mark.z} gold_block`);
        await waitFor(() => count(bot, 'stick') === 7 && bot.blockAt(mark)?.name === 'gold_block', 15000, () => JSON.stringify(found(bot)));
        if (EDITION === 'bedrock') await delay(BEHIND_MS);
        await world.save(halfway);
        await world.command(`give ${NAME} stick 5`);
        await world.command(`setblock ${mark.x} ${mark.y} ${mark.z} diamond_block`);
        await waitFor(() => count(bot, 'stick') === 12 && bot.blockAt(mark)?.name === 'diamond_block', 15000, () => JSON.stringify(found(bot)));
        await leave(bot);
        await world.close(ended);
        world = null;
    });
    for (const [what, from, sticks, block] of [['as it was when it was saved', halfway, 7, 'gold_block'], ['as it was at the end', ended, 12, 'diamond_block']]) {
        await step(`it is gone on from ${what}`, async () => {
            world = await openPlayWorld({ edition: EDITION, from });
            const bot = await join(world);
            await waitFor(() => bot.blockAt(mark), 15000, () => 'the mark is not loaded');
            assert.deepEqual(found(bot), { sticks, mark: block, near: true });
            await leave(bot);
            await world.close();
            world = null;
        });
    }
} catch (error) {
    process.exitCode = 1;
    console.error(error);
} finally {
    console.log(JSON.stringify(summary()));
    await world?.close();
    rmSync(dir, { recursive: true, force: true });
    process.exit(process.exitCode ?? 0);
}
