// SPDX-License-Identifier: CC0-1.0
// Where the Bedrock live scripts find their server.
//
// Each script starts a throwaway server of its own, as the Java scripts do: a fresh flat world in a Docker
// container, on ports no other run uses, removed when the script ends (tests/helpers/bedrock_server.js). Only
// Docker is needed. Scripts can run side by side, on any machine with Docker, and no run sees what another
// built.
//
// To point a script at a server that is already running instead (on another machine, say), set:
//   BEDROCK_TEST_HOST     the server's address. Setting it turns off the throwaway server.
//   BEDROCK_TEST_PORT     its game port. 19132 if not set.
//   BEDROCK_TEST_CONSOLE  a command that sends one line to the server's console, the line being added as its
//                         last argument. For a server in the itzg/minecraft-bedrock-server image:
//                           docker exec <container> send-command
//                         and for the same on another machine, put `ssh <that machine>` in front. For the
//                         server in tests/live/bedrock-server/, its console.sh, which also works where
//                         send-command doesn't (an Apple silicon Mac).
//                         Without it the smoke test still runs and skips the steps that need the console.
//                         The skills walk builds every scene from the console and does not run without it.
//   BEDROCK_TEST_RESET    a command that puts that server's world back as it was made and starts the server
//                         again, for the scripts that want a fresh world partway (the routing head-to-head).
// Either way:
//   BEDROCK_TEST_VERSION  the Bedrock version to speak, such as 1.26.60, or "auto". "auto" if not set.
//   BEDROCK_TEST_DOCKER   the docker program, if `docker` is not on the PATH.
//
// NEVER point these at a world you care about. They dig, build, hand out items and move players around.
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { exitOnSignals, startContainer } from '../helpers/bedrock_server.js';

export const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// A console line may pass through a remote shell on its way to the server, and a shell would read
// characters such as ~ * $ ; or quotes its own way before the server saw them. Rather than guess at the
// quoting of every way a line can travel, only lines no shell changes are sent, plus what a block state
// needs (`wheat ["growth"=7]`: brackets, double quotes, = and commas), and a target selector's @ and its "not"
// (`kill @e[type=!player]`; no shell that runs a script changes @ or ! in a word). A line sent over ssh is wrapped in single
// quotes, which the remote shell takes off and passes the rest through as it is; a line can't hold a single
// quote, so it can't end the wrapping early. Coordinates are written absolute for the same reason: Bedrock's
// relative ones start with ~.
const SAFE_LINE = /^[A-Za-z0-9 _.:\-[\]",=@!]+$/;

/**
 * The script's server: a throwaway one started for it, or the one BEDROCK_TEST_HOST names.
 * @param {object} [options]
 * @param {object} [options.world] - for a throwaway server, the world to make: { levelType: 'FLAT' | 'DEFAULT',
 *   seed, viewDistance }. A flat world with a view distance of 8 if left out, the world every scene is built for.
 * @param {object} [options.env] - the environment to read, process.env if left out
 * @returns {Promise<object>} { host, port, version, hasConsole, throwaway, command(line, settleMs), fresh(), stop() }:
 *   `fresh()` gives the world back as it was made (a new server for a throwaway one, BEDROCK_TEST_RESET for
 *   another; without one it throws), and `stop()` removes a throwaway server (it also goes when the process exits).
 */
export async function bedrockTestServer({ world = {}, env = process.env } = {}) {
    if (env.BEDROCK_TEST_HOST) return namedServer(env);
    return throwawayServer(world, env);
}

/** A throwaway server, started for this script alone, and how to reach it and type into its console. */
async function throwawayServer(world, env) {
    exitOnSignals();
    let container = await startContainer({ world, env });
    const server = {
        host: '127.0.0.1',
        port: container.port,
        version: env.BEDROCK_TEST_VERSION || 'auto',
        hasConsole: true,
        throwaway: true,
        async command(line, settleMs = 400) {
            if (!SAFE_LINE.test(line)) throw new Error(`Console line has characters a shell could change: ${line}`);
            await container.command(line);
            await delay(settleMs);
        },
        // A new world: this server goes and a new one takes its place, on the same port if it is still free.
        async fresh() {
            await container.remove();
            container = await startContainer({ world, env, port: container.port });
            server.port = container.port;
        },
        async stop() {
            await container.remove();
        },
    };
    return server;
}

/** The server BEDROCK_TEST_HOST names, already running, and how to type into its console if it can be. */
function namedServer(env) {
    const host = env.BEDROCK_TEST_HOST;
    const port = Number(env.BEDROCK_TEST_PORT || 19132);
    const version = env.BEDROCK_TEST_VERSION || 'auto';
    const consoleCommand = (env.BEDROCK_TEST_CONSOLE || '').trim().split(/\s+/).filter(Boolean);
    const overSsh = consoleCommand.length > 0 && path.basename(consoleCommand[0]) === 'ssh';

    /** Type one line into the server's console, and give the server a moment to act on it. */
    async function command(line, settleMs = 400) {
        if (!consoleCommand.length) throw new Error('No server console: BEDROCK_TEST_CONSOLE is not set');
        if (!SAFE_LINE.test(line)) throw new Error(`Console line has characters a shell could change: ${line}`);
        await new Promise((resolve, reject) => {
            const child = spawn(consoleCommand[0], [...consoleCommand.slice(1), overSsh ? `'${line}'` : line], { stdio: ['ignore', 'pipe', 'pipe'] });
            let output = '';
            child.stdout.on('data', data => { output += data; });
            child.stderr.on('data', data => { output += data; });
            child.on('error', reject);
            child.on('exit', code => code === 0 ? resolve() : reject(new Error(`Console command exited ${code}: ${output.trim().slice(-300)}`)));
        });
        await delay(settleMs);
    }

    /** Run BEDROCK_TEST_RESET, which puts the world back and starts the server again. */
    async function fresh() {
        const reset = (env.BEDROCK_TEST_RESET || '').trim();
        if (!reset) throw new Error('No way to start a fresh world on this server: set BEDROCK_TEST_RESET, or unset BEDROCK_TEST_HOST');
        const done = spawnSync('sh', ['-c', reset], { encoding: 'utf8', timeout: 180000 });
        if (done.status !== 0) throw new Error(`the reset failed: ${(done.stderr || done.stdout || '').trim().slice(-300)}`);
    }

    return { host, port, version, hasConsole: consoleCommand.length > 0, throwaway: false, command, fresh, stop: async () => {} };
}

/** The settings a bot needs to join that server, to be laid over the repo's own. */
export function bedrockTestSettings(server) {
    return { minecraft_edition: 'bedrock', minecraft_version: server.version, host: server.host, port: server.port, auth: 'offline' };
}

// The world rules every script starts from: the game's own defaults, which a script may then change for its
// run. They are set again at every start because a server BEDROCK_TEST_HOST names keeps its world between runs,
// and a run that was killed, or one that changed a rule and didn't put it back, would otherwise hand the change
// to the next script. On a throwaway server they are already so, and setting them costs a moment.
const DEFAULT_RULES = ['keepinventory false', 'doimmediaterespawn false', 'dodaylightcycle true', 'doweathercycle true',
    'domobspawning true', 'domobloot true', 'mobgriefing true', 'naturalregeneration true'];

/**
 * Puts the test world and these bots back the way every script expects them, before it sets up its own
 * scene: the game's default rules, peaceful, noon, clear weather; each bot in survival with nothing in its
 * inventory and no effects; and each bot back down on the world's own ground if a run left it standing on
 * something it built (the scripts build 40 blocks above the bot, so a bot left up there would build the next
 * scene 40 blocks higher still). What a killed run built stays; docs/bedrock.md says how to start a fresh
 * world. Without a console it does nothing: the steps that need one are skipped anyway.
 * @param {object} server - from bedrockTestServer()
 * @param {object[]} bots - the bots of this script, joined and spawned
 */
export async function freshStart(server, bots) {
    assertFlatWorld(bots);
    if (!server.hasConsole) return;
    for (const rule of DEFAULT_RULES) await server.command(`gamerule ${rule}`, 100);
    for (const line of ['difficulty peaceful', 'time set noon', 'weather clear']) await server.command(line, 100);
    for (const bot of bots) await freshBot(server, bot);
}

/**
 * Stops the script at once unless the server's world is a flat one. The scenes are built for the flat world
 * `tests/live/bedrock-server/` makes: they stand the bot on its grass and expect plains around it. Pointed at a
 * world with terrain (a server BEDROCK_TEST_HOST names, kept for long trips, say), scenes failed one by one for reasons that
 * had nothing to do with the bot: a biome that wasn't plains, ground that wasn't where a scene put it. The
 * server says which kind of world it is as the bot joins.
 * @param {object[]} bots - joined and spawned
 */
export function assertFlatWorld(bots) {
    for (const bot of bots) {
        const kind = bot.game?.levelType;
        if (kind && kind !== 'flat') {
            throw new Error(`The test server's world is not a flat one (it is "${kind}"). These scenes need the flat world ` +
                'a throwaway server makes: unset BEDROCK_TEST_HOST, or point it and BEDROCK_TEST_PORT at a server with one.');
        }
    }
}

/**
 * The bot's part of freshStart alone, for a bot that joins after the script has set up its world.
 * @param {object} server - from bedrockTestServer()
 * @param {object} bot - joined and spawned
 */
export async function freshBot(server, bot) {
    watchConnection(bot);
    if (!server.hasConsole) return;
    const name = bot.username;
    for (const line of [`gamemode survival ${name}`, `clear ${name}`, `effect ${name} clear`]) await server.command(line, 100);
    // Down to the world's own ground: the lowest grass under the bot, the flat world's top layer. Not the first
    // grass met on the way down, which may be a scene's, built on a floor a run left behind.
    const feet = bot.entity.position.floored();
    const bottom = bot.game?.minY ?? -64;
    let ground = null;
    for (let y = feet.y - 1; y >= bottom; y--) if (bot.blockAt(feet.offset(0, y - feet.y, 0))?.name === 'grass_block') ground = y;
    if (ground !== null && ground !== feet.y - 1) await server.command(`tp ${name} ${feet.x + 0.5} ${ground + 1} ${feet.z + 0.5}`, 2500);
}

// The connection's pulse. A Bedrock server sends something every fraction of a second, and now and then the
// bot's connection went silent mid-run with no error and no disconnect: the bot heard of nothing more (a
// block set, a mob summoned, an item given), the scenes failed one after another as if the bot or the
// server had done nothing, and the server dropped the bot some time later. Each bot's last packet is kept
// here, so the log says when the server went quiet and a step that fails meanwhile says so, instead of
// looking like a fault in what it tests.
const QUIET_MS = 5000;
const pulses = new Map(); // bot -> { last, quietSince }

/**
 * Keeps the time of each bot's last packet from the server, and says in the log when it goes quiet for more
 * than 5 s and when it is heard again. freshBot calls this for every bot, so every script has it.
 * @param {object} bot - joined and spawned
 */
export function watchConnection(bot) {
    if (pulses.has(bot) || typeof bot?._client?.on !== 'function') return;
    const pulse = { last: Date.now(), quietSince: null, longestMs: 0 };
    pulses.set(bot, pulse);
    bot._client.on('packet', () => {
        const now = Date.now();
        pulse.longestMs = Math.max(pulse.longestMs, now - pulse.last);
        if (pulse.quietSince !== null) console.log(JSON.stringify({ connection: 'heard again', bot: bot.username, quietMs: now - pulse.last }));
        pulse.last = now;
        pulse.quietSince = null;
    });
    const timer = setInterval(() => {
        if (pulse.quietSince === null && Date.now() - pulse.last > QUIET_MS) {
            pulse.quietSince = pulse.last;
            console.log(JSON.stringify({ connection: 'quiet', bot: bot.username, quietMs: Date.now() - pulse.last }));
        }
    }, 1000);
    timer.unref?.();
    bot.once?.('end', () => clearInterval(timer));
}

/** What a failure should know about the connection: each bot that has heard nothing for over 5 s, or null. */
function quietNote() {
    const quiet = [...pulses].filter(([, pulse]) => Date.now() - pulse.last > QUIET_MS)
        .map(([bot, pulse]) => `${bot.username} has heard nothing from the server for ${Math.round((Date.now() - pulse.last) / 1000)} s`);
    return quiet.length ? quiet.join('; ') : null;
}

/** The longest silence each bot met, for a script's summary: how near the connection came to stalling. */
function longestQuiet() {
    return Object.fromEntries([...pulses].map(([bot, pulse]) => [bot.username, pulse.longestMs]));
}

/** A failure's message on one line, whole: what a scene adds to it may run over several lines. */
const oneLine = message => String(message).split('\n').map(line => line.trim()).filter(Boolean).join(' / ');

/**
 * The steps of a live script, printed one line of JSON each, the way the Java live scripts print theirs.
 *
 * `step` is something that has to work: a failure throws and ends the run. `attempt` has to work too, but
 * a failure is only recorded, so the rest of a list is still tried. `knownGap` is something known
 * not to work yet and written down in docs/bedrock.md: it is reported either way and never ends the run,
 * and when it starts passing the line says so, because the docs then want updating. `skip` is a step that
 * could not be tried.
 */
export function createReport() {
    const results = [];
    const record = (name, status, started, details) => {
        const connection = status === 'failed' ? quietNote() : null;
        const result = { name, status, durationMs: Date.now() - started, ...(details || {}), ...(connection ? { connection } : {}) };
        results.push(result);
        console.log(JSON.stringify(result));
    };
    const countOf = status => results.filter(result => result.status === status).length;
    return {
        results,
        async step(name, fn) {
            const started = Date.now();
            try {
                record(name, 'passed', started, await fn());
            } catch (error) {
                // Recorded before it ends the run, so the summary doesn't call the run passed.
                record(name, 'failed', started, { error: oneLine(error.message) });
                throw error;
            }
        },
        skip(name, why) {
            record(name, 'skipped', Date.now(), { why });
        },
        /** Like `step`, but a failure is recorded and the run goes on: for a list where every item should be tried. */
        async attempt(name, fn) {
            const started = Date.now();
            try {
                record(name, 'passed', started, await fn());
            } catch (error) {
                record(name, 'failed', started, { error: oneLine(error.message) });
            }
        },
        async knownGap(name, fn) {
            const started = Date.now();
            try {
                const details = await fn();
                record(name, 'passed', started, { ...(details || {}), note: 'This known gap is closed. Update docs/bedrock.md.' });
            } catch (error) {
                record(name, 'known_gap', started, { error: oneLine(error.message) });
            }
        },
        passed: () => countOf('passed'),
        failed: () => countOf('failed'),
        summary: () => ({
            status: countOf('failed') ? 'failed' : 'passed',
            steps: countOf('passed'),
            failed: results.filter(result => result.status === 'failed').map(result => result.name),
            skipped: countOf('skipped'),
            knownGaps: results.filter(result => result.status === 'known_gap').map(result => result.name),
            longestQuietMs: longestQuiet(),
        }),
    };
}
