// SPDX-License-Identifier: CC0-1.0
// Throwaway Bedrock Dedicated Servers for the Bedrock live scripts, one per script, in Docker.
//
// The Java scripts start a server of their own from a jar and throw it away when they end, so every run starts
// from a fresh flat world, on a port no other run uses. This does the same for Bedrock. Mojang ships its server
// for Linux (x86-64) and Windows only, so it runs in a container: the itzg/minecraft-bedrock-server image, the
// one tests/live/bedrock-server/docker-compose.yml uses, with the same settings.
//
// - The server program (about 330 MB unpacked) is downloaded once, into a Docker volume of its own, and copied
//   into each new container as it starts. Each container keeps its world in a volume of its own, which goes
//   with it, so nothing is written to the machine's own folders.
// - Each server takes two ports next to each other: the game port, over TCP (the bot's first contact is HTTP on
//   it) and UDP, and the one after it for the connection itself (server-udp-ports, over UDP). They are picked
//   at random away from the ports a machine hands out on its own, and published on 127.0.0.1 only.
// - The container is removed when the script's process exits, however it exits. One left behind by a process
//   that was killed outright is removed by the next start on the same machine.
//
// Only Docker is needed: Docker Engine on Linux (WSL included), Docker Desktop on a Mac. On an Apple silicon Mac
// the server runs under Docker Desktop's x86-64 emulation.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync, truncateSync } from 'node:fs';
import { createServer } from 'node:net';
import { createSocket } from 'node:dgram';
import { hostname } from 'node:os';
import path from 'node:path';
import { alive } from './test_servers.js';

export { exitOnSignals } from './test_servers.js';

export const IMAGE = 'itzg/minecraft-bedrock-server:stable';
// The server version the live tests last passed on. Kept the same as VERSION in
// tests/live/bedrock-server/docker-compose.yml (a unit test checks).
export const SERVER_VERSION = '1.26.71.1';
// The server is an x86-64 program. On an x86-64 machine this changes nothing; on an Apple silicon Mac it asks
// Docker Desktop to emulate one. BEDROCK_TEST_PLATFORM=linux/arm64 picks the image's arm64 build instead, which
// runs the same x86-64 server through Box64; timed with the turning scenes, it was no faster.
export const PLATFORM = 'linux/amd64';
const platformOf = env => env.BEDROCK_TEST_PLATFORM || PLATFORM;
// Labels on every container this starts, so leftovers can be found and told apart from anything else.
export const LABEL = 'mindcraft.bedrock-test';
const OWNER_LABEL = 'mindcraft.bedrock-test.owner';
const NAME_PREFIX = 'mindcraft-bedrock-test-';

// Where ports are picked from: below the ranges Linux (32768 up) and macOS (49152 up) hand out on their own,
// and clear of Bedrock's usual 19132, so a test server never lands on a real one.
const PORT_LOW = 20000;
const PORT_HIGH = 29998;

// The flat world the scenes are built on, as tests/live/bedrock-server/docker-compose.yml makes it.
const FLAT_WORLD = { levelType: 'FLAT', seed: null, viewDistance: 8, difficulty: 'peaceful', from: null };
const LEVEL = 'bot-test';

/** The cache volume's name: one copy of the program for each server version and platform. */
export function cacheVolume(version = SERVER_VERSION, platform = PLATFORM) {
    return `mindcraft-bedrock-server-${version}-${platform.split('/').pop()}`;
}

/**
 * The arguments of `docker create` for one throwaway server. A pure function, so it can be checked without
 * Docker.
 * @param {object} options
 * @param {string} options.name - the container's name
 * @param {number} options.port - the game port; the one after it is the UDP transport port
 * @param {string} options.owner - who started it, `<host>:<pid>`, so a leftover can be traced to its process
 * @param {object} [options.world] - { levelType: 'FLAT' | 'DEFAULT', seed, viewDistance, difficulty, from }; `from` is
 *     the folder of a saved world to go on from, and the server plays on a copy of it
 * @param {string} [options.version]
 * @param {string} [options.platform]
 * @param {string} [options.cpus] - the processors the server is held to, as Docker takes them ("3"): BEDROCK_TEST_CPUS,
 *     which a slow fleet run sets (slow_core.js), or all of them
 */
export function containerArgs({ name, port, owner, world = {}, version = SERVER_VERSION, platform = PLATFORM, cpus = process.env.BEDROCK_TEST_CPUS }) {
    const { levelType, seed, viewDistance, difficulty, from } = { ...FLAT_WORLD, ...world };
    const env = {
        EULA: 'TRUE', // Starting it accepts Minecraft's end user license agreement, as running any Bedrock server does.
        VERSION: version,
        SERVER_NAME: 'bot-test',
        LEVEL_NAME: LEVEL,
        LEVEL_TYPE: levelType,
        ...(seed !== null && seed !== undefined ? { LEVEL_SEED: String(seed) } : {}),
        GAMEMODE: 'survival',
        DIFFICULTY: difficulty,
        MAX_PLAYERS: '5',
        ONLINE_MODE: 'false', // the bots join without a Microsoft account
        ALLOW_LIST: 'false', // the server refuses to start with an allow list and no accounts
        ALLOW_CHEATS: 'true', // for the console commands the scenes are built with
        DEFAULT_PLAYER_PERMISSION_LEVEL: 'member',
        ENABLE_LAN_VISIBILITY: 'false', // nothing on the network needs to see it
        SERVER_PORT: String(port),
        SERVER_UDP_PORTS: String(port + 1),
        VIEW_DISTANCE: String(viewDistance),
    };
    // The image looks for the server program in /data and downloads it only when it is missing, so a copy of
    // the cache, put there first, saves the download.
    // The server runs as whoever owns /data, and has to own its world too.
    const putWorld = from ? `mkdir -p /data/worlds/${LEVEL} && cp -r /from/. /data/worlds/${LEVEL}/ && chown -R --reference=/data /data/worlds && ` : '';
    const start = `cp -a /cache/. /data/ && ${putWorld}exec /opt/demoter-entry.sh`;
    return [
        'create', '--name', name, '--label', `${LABEL}=1`, '--label', `${OWNER_LABEL}=${owner}`,
        '--platform', platform, '--stop-timeout', '10', ...(cpus ? ['--cpuset-cpus', cpus] : []),
        '-p', `127.0.0.1:${port}:${port}/tcp`, '-p', `127.0.0.1:${port}:${port}/udp`,
        '-p', `127.0.0.1:${port + 1}:${port + 1}/udp`,
        '--mount', `type=volume,src=${cacheVolume(version, platform)},dst=/cache,readonly`,
        ...(from ? ['--mount', `type=bind,src=${path.resolve(from)},dst=/from,readonly`] : []),
        ...Object.entries(env).flatMap(([key, value]) => ['-e', `${key}=${value}`]),
        '--entrypoint', 'sh', IMAGE, '-c', start,
    ];
}

// Types one line into the server's console. The image's own send-command finds the server among the
// container's processes, and under emulation (Docker Desktop on an Apple silicon Mac) every process is the
// emulator, so it never does. This finds the server by its command line instead, the same with or without
// emulation, and writes the line to its input. The line is passed as an argument, never put into the script.
const CONSOLE_SCRIPT = `for p in /proc/[0-9]*; do
  cmd=$(tr "\\0" " " < "$p/cmdline" 2>/dev/null)
  case "$cmd" in ./bedrock_server-*) echo "$1" > "$p/fd/0"; exit 0 ;; esac
done
echo "unable to find the bedrock server process"; exit 2`;

/** The arguments of `docker exec` that type `line` into the console of container `name`. */
export function consoleArgs(name, line) {
    return ['exec', name, 'sh', '-c', CONSOLE_SCRIPT, '_', line];
}

/**
 * The files of a held world and how much of each belongs to the save, from what the server said to `save query`: a map of
 * paths under the world's folder to lengths. Null while it is not ready. A pure function.
 */
export function heldFiles(said) {
    const line = /Files are now ready to be copied\.?\s*\n([^\n]+)/.exec(said)?.[1];
    if (!line) return null;
    const files = [...line.matchAll(/([^,:]+):(\d+)/g)].map(([, file, length]) => [file.trim().split('/').slice(1).join('/'), Number(length)]);
    return files.length ? new Map(files) : null;
}

/** Cuts a copied world down to what belongs to the save: the server may have written on while it was copied. */
function cutToSave(dir, files) {
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const file = path.join(entry.parentPath, entry.name), length = files.get(path.relative(dir, file).split(path.sep).join('/'));
        if (length === undefined) rmSync(file);
        else truncateSync(file, length);
    }
}

/**
 * The docker program: BEDROCK_TEST_DOCKER if set, else `docker` on the PATH, else where Docker Desktop keeps it
 * on a Mac (it is not always put on the PATH).
 */
export function dockerProgram(env = process.env) {
    if (env.BEDROCK_TEST_DOCKER) return env.BEDROCK_TEST_DOCKER;
    if (spawnSync('docker', ['--version'], { stdio: 'ignore' }).status === 0) return 'docker';
    const desktop = '/Applications/Docker.app/Contents/Resources/bin/docker';
    if (process.platform === 'darwin' && existsSync(desktop)) return desktop;
    return 'docker';
}

/** Runs docker and settles with its output; rejects with the output when it exits non-zero. */
function docker(program, args, { timeoutMs = 120000 } = {}) {
    return new Promise((resolve, reject) => {
        const child = spawn(program, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        let err = '';
        const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
        child.stdout.on('data', data => { out += data; });
        child.stderr.on('data', data => { err += data; });
        child.on('error', error => {
            clearTimeout(timer);
            reject(error.code === 'ENOENT'
                ? new Error('Docker was not found. The Bedrock live scripts start their own server in Docker: install Docker ' +
                    '(Docker Desktop on a Mac), or set BEDROCK_TEST_DOCKER to the docker program, or point BEDROCK_TEST_HOST at a running server.')
                : error);
        });
        child.on('close', code => {
            clearTimeout(timer);
            if (code === 0) resolve(out.trim());
            else reject(Object.assign(new Error(`docker ${args[0]} exited ${code}: ${(err || out).trim().slice(-600)}`), { output: err + out }));
        });
    });
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

/** True when nothing on this machine holds the port, over TCP and over UDP. */
async function portFree(port) {
    const tcp = await new Promise(resolve => {
        const server = createServer();
        server.once('error', () => resolve(false));
        server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
    });
    if (!tcp) return false;
    return new Promise(resolve => {
        const socket = createSocket('udp4');
        socket.once('error', () => { socket.close(); resolve(false); });
        socket.bind(port, '127.0.0.1', () => socket.close(() => resolve(true)));
    });
}

/** A game port that is free, with the port after it free too. */
async function pickPort() {
    for (let tries = 0; tries < 50; tries++) {
        const port = PORT_LOW + 2 * Math.floor(Math.random() * ((PORT_HIGH - PORT_LOW) / 2));
        if (await portFree(port) && await portFree(port + 1)) return port;
    }
    throw new Error(`No free pair of ports found between ${PORT_LOW} and ${PORT_HIGH + 1}`);
}

/**
 * Removes the test servers of this machine whose process is gone: killed before it could remove its own.
 * Others' servers, still running for scripts of their own, are left alone.
 */
export async function pruneLeftovers(program) {
    const rows = await docker(program, ['ps', '-a', '--filter', `label=${LABEL}`, '--format', `{{.Names}}\t{{.Label "${OWNER_LABEL}"}}`]);
    const host = hostname();
    const gone = rows.split('\n').filter(Boolean).map(row => row.split('\t'))
        .filter(([, owner]) => {
            const [ownerHost, pid] = (owner || '').split(':');
            return ownerHost === host && !alive(Number(pid));
        })
        .map(([name]) => name);
    if (gone.length) await docker(program, ['rm', '-f', '-v', ...gone]).catch(() => {});
    return gone;
}

/** Waits until the container's log says the server is up; throws with the log if it stops or takes too long. */
async function waitReady(program, name, timeoutMs) {
    const started = Date.now();
    for (;;) {
        const log = await docker(program, ['logs', name]).catch(error => error.output || '');
        if (log.includes('Server started.')) return;
        const state = await docker(program, ['inspect', '-f', '{{.State.Status}}', name]).catch(() => 'gone');
        if (state !== 'running' && state !== 'created') {
            throw new Error(`The Bedrock test server stopped as it started (${state}):\n${log.slice(-2000)}`);
        }
        if (Date.now() - started > timeoutMs) {
            throw new Error(`The Bedrock test server did not start within ${Math.round(timeoutMs / 1000)} s:\n${log.slice(-2000)}`);
        }
        await delay(300);
    }
}

/**
 * Makes sure the cache volume holds the server program for this version, downloading it the first time.
 * Scripts that start together may all find it missing; one fills it, the others wait for it, and take over if
 * the one filling it is gone before it is done.
 */
async function prepareCache(program, version, platform) {
    const volume = cacheVolume(version, platform);
    const inVolume = script => docker(program,
        ['run', '--rm', '--platform', platform, '-v', `${volume}:/cache`, '--entrypoint', 'sh', IMAGE, '-c', script]);
    // Marked ready only once it is whole, so a fill cut short is never taken for a full one.
    const ready = async () => (await inVolume(`test -f /cache/.ready && echo yes || echo no`).catch(() => 'no')) === 'yes';
    const filler = `mindcraft-bedrock-cache-${version}-${platform.split('/').pop()}`;
    const started = Date.now();
    while (!(await ready())) {
        // Only one process can create a container of that name: that one fills the cache.
        const mine = await docker(program, ['create', '--name', filler, '--label', `${LABEL}=1`, '--label', `${OWNER_LABEL}=${hostname()}:${process.pid}`,
            '--platform', platform, '-v', `${volume}:/data`, '-e', 'EULA=TRUE', '-e', `VERSION=${version}`,
            '-e', 'ONLINE_MODE=false', '-e', 'ALLOW_LIST=false', '-e', 'LEVEL_NAME=cache', IMAGE]).then(() => true, () => false);
        if (mine) {
            try {
                // From empty: whatever a fill cut short left is thrown away.
                await inVolume('rm -rf /cache/* /cache/.[!.]*');
                await docker(program, ['start', filler]);
                await waitReady(program, filler, 600000);
                await docker(program, ['stop', filler]);
                // Only the program and its packs are kept: each server makes its own world and settings.
                await inVolume('rm -rf /cache/worlds /cache/server.properties /cache/allowlist.json /cache/permissions.json && touch /cache/.ready');
            } finally {
                await docker(program, ['rm', '-f', filler]).catch(() => {});
            }
            continue;
        }
        // Another process is filling it. If that process is gone, its container is cleared, and the loop tries again.
        if (Date.now() - started > 900000) throw new Error(`Waited 15 minutes for another process to fill ${volume}`);
        await delay(3000);
        await pruneLeftovers(program);
    }
}

/**
 * Prepares the server program once, ahead of a run of several scripts, so that the first script's start isn't
 * the one that downloads it. Also clears this machine's leftovers.
 */
export async function prepareBedrockServers(env = process.env) {
    const program = dockerProgram(env);
    await pruneLeftovers(program);
    await prepareCache(program, SERVER_VERSION, platformOf(env));
}

/**
 * Starts a throwaway Bedrock server and waits until it is up.
 * @param {object} [options]
 * @param {object} [options.world] - { levelType, seed, viewDistance, difficulty, from }: a flat, peaceful world with a view
 *     distance of 8 if left out. `from` is the folder of a saved world to go on from
 * @param {number} [options.port] - the game port to use, if free; one is picked if left out
 * @returns {Promise<{name: string, port: number, command: function, log: function, saveWorld: function, stopAndSave: function, remove: function, removeSync: function}>}
 *     `saveWorld(dir)` copies the world out as the server plays on, as it was up to a minute before: the server
 *     writes what happens to it, and to a player's bag last, that much later. `stopAndSave(dir)` stops the server first, and misses nothing
 */
export async function startContainer({ world = {}, port: wanted = null, env = process.env } = {}) {
    const program = dockerProgram(env);
    await pruneLeftovers(program);
    const platform = platformOf(env);
    await prepareCache(program, SERVER_VERSION, platform);
    const owner = `${hostname()}:${process.pid}`;
    let lastError = null;
    for (let tries = 0; tries < 5; tries++) {
        const port = wanted && tries === 0 && await portFree(wanted) && await portFree(wanted + 1) ? wanted : await pickPort();
        const name = `${NAME_PREFIX}${process.pid}-${port}`;
        await docker(program, containerArgs({ name, port, owner, world, platform }));
        const removeSync = () => spawnSync(program, ['rm', '-f', '-v', name], { stdio: 'ignore' });
        try {
            // Another process may have taken a port between the check and now; then Docker says so here.
            await docker(program, ['start', name]);
        } catch (error) {
            removeSync();
            lastError = error;
            if (/address already in use|port is already allocated|bind/i.test(error.message)) continue;
            throw error;
        }
        // From here, the container goes when the process does.
        process.on('exit', removeSync);
        try {
            await waitReady(program, name, 300000);
        } catch (error) {
            removeSync();
            process.off('exit', removeSync);
            throw error;
        }
        const command = async line => { await docker(program, consoleArgs(name, line), { timeoutMs: 30000 }); };
        const log = () => docker(program, ['logs', name]);
        const copyWorld = dir => docker(program, ['cp', `${name}:/data/worlds/${LEVEL}`, dir], { timeoutMs: 600000 });
        return {
            name,
            port,
            command,
            log,
            async saveWorld(dir) {
                const before = (await log()).length;
                await command('save hold');
                try {
                    let files = null;
                    for (const until = Date.now() + 60000; !files;) {
                        if (Date.now() > until) throw new Error('the server did not get its world ready to be copied in a minute');
                        await command('save query');
                        await delay(1000);
                        files = heldFiles((await log()).slice(before));
                    }
                    await copyWorld(dir);
                    cutToSave(dir, files);
                } finally { await command('save resume'); }
            },
            async stopAndSave(dir) {
                await docker(program, ['stop', '-t', '60', name]);
                await copyWorld(dir);
            },
            async remove() {
                process.off('exit', removeSync);
                await docker(program, ['rm', '-f', '-v', name]).catch(() => {});
            },
            removeSync,
        };
    }
    throw lastError;
}
