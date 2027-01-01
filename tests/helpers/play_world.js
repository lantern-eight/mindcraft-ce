// SPDX-License-Identifier: CC0-1.0
// A survival world for a bot to play in for hours, on either edition, that can be saved as it is played in and gone on
// from later. The scenes' worlds (tests/live/stage.js) are flat, peaceful and thrown away; this is one as people play it.
import { cp } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import mc from 'minecraft-protocol';
import { delay, vanillaFixture, waitFor } from '../live/vanilla_fixture.js';
import { startContainer } from './bedrock_server.js';

const VIEW = 10;

/** A port nothing listens on now. */
export async function freePort() {
    const probe = createServer();
    await new Promise((resolve, reject) => { probe.once('error', reject).listen(0, '127.0.0.1', resolve); });
    const { port } = probe.address();
    await new Promise(resolve => { probe.close(resolve); });
    return port;
}

/**
 * Starts a server with such a world.
 * @param {object} options
 * @param {'java'|'bedrock'} options.edition
 * @param {string|number} [options.seed] - of a new world
 * @param {string|null} [options.from] - the folder of a saved world to go on from, in place of a new one
 * @param {string} [options.difficulty]
 * @param {boolean} [options.oneSleeper] - one in bed is enough for the night to be skipped. The world keeps that
 * @param {number|null} [options.port] - the port to listen on, for a server that comes back where one was
 * @returns {Promise<object>} `settings`, how a bot connects; `command(line)`, for the server's console; `save(dir)`, which
 *   copies the world into a folder that isn't there yet as the bot plays on; `log()`; `close(dir)`, which stops the
 *   server and keeps its world in that folder, or throws it away when none is given
 */
export async function openPlayWorld({ oneSleeper = false, ...options }) {
    const world = await openWorld(options);
    if (oneSleeper) await world.command(`gamerule ${options.edition === 'bedrock' ? 'playerssleepingpercentage' : 'players_sleeping_percentage'} 1`);
    return world;
}

async function openWorld({ edition, seed = 2026, from = null, difficulty = 'normal', port = null }) {
    if (edition === 'bedrock') {
        const server = await startContainer({ port, world: { levelType: 'DEFAULT', seed, viewDistance: VIEW, difficulty, from } });
        return {
            settings: { host: '127.0.0.1', port: server.port, minecraft_edition: 'bedrock', minecraft_version: 'auto', auth: 'offline' },
            command: server.command, save: server.saveWorld, log: server.log,
            async close(dir = null) {
                try { if (dir) await server.stopAndSave(dir); } finally { await server.remove(); }
            },
        };
    }
    const server = await vanillaFixture(port ?? await freePort(), { heap: '4G', world: from, properties: {
        'level-type': 'minecraft:normal', 'level-seed': seed, difficulty, 'view-distance': VIEW, 'simulation-distance': 8 } });
    // It says that it is done a moment before it answers for itself, and a bot asks it for its version first.
    const answers = () => mc.ping({ host: '127.0.0.1', port: server.port, closeTimeout: 5000 }).then(() => true, () => false);
    for (const end = Date.now() + 30000; !await answers();) {
        if (Date.now() > end) { await server.stop(); throw new Error('The server started and does not answer'); }
        await delay(250);
    }
    const world = path.join(server.dir, 'world');
    return {
        settings: { host: '127.0.0.1', port: server.port, minecraft_edition: 'java', auth: 'offline' },
        command: server.command,
        log: () => server.log,
        async save(dir) {
            const before = server.log.length;
            await server.command('save-off');
            try {
                await server.command('save-all flush');
                await waitFor(() => server.log.slice(before).includes('Saved the game'), 60000, () => 'the server did not save its world');
                await cp(world, dir, { recursive: true });
            } finally { await server.command('save-on'); }
        },
        async close(dir = null) {
            await server.stop();
            if (dir) await cp(world, dir, { recursive: true });
        },
    };
}
