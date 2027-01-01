// SPDX-License-Identifier: CC0-1.0
// How many hostile mobs are about in the morning, on either edition (no model calls, free to run)?
//   node tests/live/mob_count_probe.js [--edition=java|bedrock] [--seed=2026] [--spots=0,0;700,0;0,700;700,700] [--until=3000]
//
// A world as the long plays have it, made from a seed, with a bot standing at each spot from midnight on. They are in
// creative mode, so mobs come and go about them as about any player and none is fought. What is counted every
// half minute is what the server tells of within 48 blocks: all of it, and the part in the open near the bot's own
// height, which is what a player on the surface meets. Both editions make the same land from a seed, so the counts at a
// spot can be set side by side.
//
// A probe to read, not a test: it passes whatever it finds.
import { once } from 'node:events';
import { EDITION, delay } from './stage.js';
import { openPlayWorld } from '../helpers/play_world.js';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';

const option = (name, fallback) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const SPOTS = option('spots', '0,0;700,0;0,700;700,700').split(';').map(spot => spot.split(',').map(Number));
const UNTIL = Number(option('until', 3000)), MIDNIGHT = 18000, DAY = 24000, WITHIN = 48;

const world = await openPlayWorld({ edition: EDITION, seed: option('seed', '2026') });
const bots = [];
try {
    setSettings({ ...rootSettings, ...world.settings });
    const { initBot, isHostile } = await import('../../src/utils/mcdata.js');
    for (const [i, [x, z]] of SPOTS.entries()) {
        const name = `Count${i}`, bot = initBot(name);
        bot.on('error', error => console.error(`${name}:`, error.message));
        await once(bot, 'spawn');
        await world.command(`gamemode creative ${name}`);
        await world.command(`spreadplayers ${x} ${z} 0 4 ${EDITION === 'java' ? 'false ' : ''}${name}`);
        bots.push({ name, bot, at: [x, z] });
    }
    await delay(20000); // the land about them is made
    await world.command(`time set ${MIDNIGHT}`);
    // Open to the sky: no solid block over it, leaves apart.
    const inTheOpen = (bot, { x, y, z }) => {
        for (let up = 2; up <= 40; up++) {
            const block = bot.blockAt(bot.entity.position.offset(x - bot.entity.position.x, y + up - bot.entity.position.y, z - bot.entity.position.z));
            if (block?.boundingBox === 'block' && !/leaves/.test(block.name)) return false;
        }
        return true;
    };
    const tally = mobs => mobs.reduce((sum, { name }) => ({ ...sum, [name]: (sum[name] ?? 0) + 1 }), {});
    const started = Date.now(), ticksOn = () => MIDNIGHT + (Date.now() - started) / 50;
    for (let tick = ticksOn(); tick <= DAY + UNTIL; tick = ticksOn()) {
        for (const { name, bot, at } of bots) {
            const here = bot.entity.position;
            const mobs = Object.values(bot.entities).filter(entity => isHostile(entity) && Math.hypot(entity.position.x - here.x, entity.position.z - here.z) <= WITHIN);
            const open = mobs.filter(entity => Math.abs(entity.position.y - here.y) <= 16 && inTheOpen(bot, entity.position));
            console.log(JSON.stringify({ count: name, spot: at.join(), at: [here.x, here.y, here.z].map(Math.round), ground: bot.blockAt(here.offset(0, -0.5, 0))?.name, tick: Math.round(tick % DAY),
                all: mobs.length, open: open.length, near: open.filter(entity => entity.position.distanceTo(here) <= 24).length, kinds: tally(open) }));
        }
        await delay(30000);
    }
    console.log(JSON.stringify({ status: 'passed', edition: EDITION, spots: SPOTS.length }));
} catch (error) {
    process.exitCode = 1;
    console.error(error);
} finally {
    for (const { bot } of bots) bot.quit();
    await delay(1000);
    await world.close();
    process.exit(process.exitCode ?? 0);
}
