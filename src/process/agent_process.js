import { spawn } from 'child_process';
import { createWriteStream, mkdirSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { agentsStatusUpdate, getBindHost, logoutAgent, startAgentWatchdog } from '../mindcraft/mindserver.js';
import { viewKeyFor } from '../mindcraft/security.js';
import { dirs } from '../mindcraft/sessions.js';
import { SERVER_AWAY } from './exit_codes.js';

const init_agent_path = fileURLToPath(new URL('./init_agent.js', import.meta.url));
// Automatic process restarts are bounded and delayed so a broken agent cannot spin in a tight crash loop.
export const MAX_AGENT_RESTART_ATTEMPTS = 5;
const STABLE_AGENT_RUNTIME_MS = 60_000;
const MAX_AGENT_RESTART_DELAY_MS = 10_000;
// A server that is away is waited for after as many quick tries as a crash gets, for an hour from the first of them.
const SERVER_WAIT_MS = 30_000;
const MAX_SERVER_WAIT_MS = 5 * 60_000;
export const SERVER_WAIT_LIMIT_MS = 60 * 60_000;

export function getAgentRestartDelay(attempt) {
    if (!Number.isInteger(attempt) || attempt < 1) {
        throw new RangeError('Restart attempt must be a positive integer.');
    }
    return Math.min(1000 * (2 ** (attempt - 1)), MAX_AGENT_RESTART_DELAY_MS);
}

/** How long before this try to join a server that is away. */
export function getServerWaitDelay(attempt) {
    if (attempt <= MAX_AGENT_RESTART_ATTEMPTS) return getAgentRestartDelay(attempt);
    return Math.min(SERVER_WAIT_MS * (2 ** (attempt - MAX_AGENT_RESTART_ATTEMPTS - 1)), MAX_SERVER_WAIT_MS);
}

// How long a process asked to stop has to exit before it is killed. A hung one may never handle the SIGINT.
const STOP_GRACE_MS = 5000;

/** The argv passed to init_agent.js. An empty/null first message adds no -m (no default wording). */
export function buildAgentArgs({ name, port, load_memory = false, init_message = null, count_id = 0, note = null }) {
    const args = [init_agent_path, name, '-n', name, '-c', count_id];
    if (load_memory) args.push('-l', String(load_memory));
    if (init_message) args.push('-m', init_message);
    if (note) args.push('-q', note);
    args.push('-p', port);
    return args;
}

/**
 * What an agent prints goes to this console, and is added to its output.log, which is never cut short or written
 * over here: each start and each end gets a line of its own in it. The closing line is written once the child has
 * 'close'd, when its output has been read to the end. On 'exit' its pipes can still hold the last lines, which
 * after a crash are often the stack trace.
 *
 * While `quiet()` is true, this console is spared what it prints until it isn't, or until it ends some other way than
 * for want of a server.
 */
export function pipeOutput(child, file, quiet = () => false) {
    let output = null;
    let held = [];
    const show = (stream, data) => {
        held.push([stream, data]);
        if (quiet()) return;
        for (const [to, text] of held) to.write(text);
        held = [];
    };
    try {
        mkdirSync(path.dirname(file), { recursive: true });
        output = createWriteStream(file, { flags: 'a' });
        output.on('error', () => { output = null; });
        output.write(`\n---- ${new Date().toISOString()} started ----\n`);
    } catch { output = null; }
    child.stdout?.on('data', (data) => { show(process.stdout, data); output?.write(data); });
    child.stderr?.on('data', (data) => { show(process.stderr, data); output?.write(data); });
    child.once('close', (code, signal) => {
        if (code !== SERVER_AWAY) for (const [to, text] of held) to.write(text);
        output?.end(`---- ${new Date().toISOString()} exited with code ${code} and signal ${signal} ----\n`);
        output = null;
    });
}

export class AgentProcess {
    constructor(name, port, process_token) {
        this.name = name;
        this.port = port;
        this.process_token = process_token;
        this.stop_grace_ms = STOP_GRACE_MS;
        this.restartAttempts = 0;
        // Tries in a row that found the server away, when the first of them did, and whether it is being waited for at length.
        this.serverAttempts = 0;
        this.awaySince = null;
        this.waiting = false;
        this.wasInGame = false; // the process under way, or the last one
        this.restartTimer = null;
        // Keep process I/O and lifecycle dependencies replaceable for deterministic process-level tests.
        this.spawnProcess = spawn;
        this.pipeOutput = pipeOutput;
        this.startWatchdog = startAgentWatchdog;
        this.logoutAgent = logoutAgent;
        this.tellStatus = agentsStatusUpdate;
        // Asked before an automatic restart, with whether the server was away: a promise to wait for, or null when
        // there is nothing to.
        this.beforeRestart = null;
        this.restartRequested = false;
        // undefined means no restart message was set: a restart uses the default wording. null/'' means an
        // intentional empty first message, which must start without -m instead of falling back to the default.
        this.restart_message = undefined;
        this.initial_options = null;
        this.has_started = false;
        this.pending_start = null;
    }

    /** What a restart prompts the agent with: what was set for the next one (restart_message), once, or that it was restarted. */
    takeRestartMessage() {
        const message = this.restart_message === undefined ? 'Agent process restarted.' : this.restart_message;
        this.restart_message = undefined;
        return message;
    }

    /** Keeps the options a stopped agent was created with so its first start uses them, not restart wording. */
    setInitialOptions(options = {}) {
        this.initial_options = {
            load_memory: options.load_memory ?? false,
            init_message: options.init_message ?? null,
            note: options.note ?? null,
        };
    }

    start(load_memory=false, init_message=null, count_id=0, note=null, automatic_restart=false) {
        this.has_started = true;
        this.count_id = count_id;
        this.running = true;
        this.wasInGame = false;
        this.stopping = false;
        this.restartRequested = false;
        // Only an automatic retry carries the previous crash count forward. A user start starts a new budget.
        if (!automatic_restart) {
            this.restartAttempts = 0;
            this.serverAttempts = 0;
            this.setWaiting(false);
        }
        this.clearRestartTimer();

        const args = buildAgentArgs({
            name: this.name, port: this.port, load_memory, init_message, count_id, note,
        });

        const agentEnv = { ...process.env, MINDCRAFT_AGENT_TOKEN: this.process_token };
        delete agentEnv.MINDCRAFT_CONTROL_TOKEN;
        const viewKey = viewKeyFor(process.env.MINDCRAFT_CONTROL_TOKEN);
        if (viewKey) agentEnv.MINDCRAFT_VIEW_KEY = viewKey; else delete agentEnv.MINDCRAFT_VIEW_KEY;
        // What the agent serves itself, its browser view, is to be reached from where the MindServer is and no further.
        const host = getBindHost();
        if (host) agentEnv.MINDCRAFT_BIND_HOST = host;
        const agentProcess = this.spawnProcess(process.execPath, args, {
            stdio: ['inherit', 'pipe', 'pipe'],
            env: agentEnv,
        });

        this.pipeOutput(agentProcess, path.join(dirs.bots, this.name, 'output.log'), () => this.waiting);

        const startedAt = Date.now();
        let handledExit = false;
        const handleExit = (code, signal) => {
            // Some failed spawns emit both 'error' and 'close'. Do not account for the same failure twice.
            if (handledExit) return;
            handledExit = true;
            const serverAway = code === SERVER_AWAY;
            if (!serverAway) {
                this.setWaiting(false);
                console.log(`Agent process exited with code ${code} and signal ${signal}`);
            }
            this.running = false;
            // The token is essential: a late exit from an old process must not log out a replacement agent.
            this.logoutAgent(this.name, this.process_token);

            if (this.restartRequested) {
                this.restartRequested = false;
                this.restartAttempts = 0;
                console.log(`Stopped agent ${this.name}. Now restarting.`);
                this._restart(false);
                return;
            }

            if (!this.restartsAfter(code, signal)) return;

            let attempt, delay;
            if (serverAway) {
                // No fault of the bot's: this doesn't count toward giving up on it, nor forgive what does.
                attempt = ++this.serverAttempts;
                if (attempt === 1) this.awaySince = Date.now();
                const left = this.awaySince + SERVER_WAIT_LIMIT_MS - Date.now();
                if (left <= 0) {
                    this.setWaiting(false);
                    console.error(`${this.name} could not join its Minecraft server for ${SERVER_WAIT_LIMIT_MS / 60_000} minutes; giving up. Start it again once the server is back.`);
                    return;
                }
                delay = Math.min(getServerWaitDelay(attempt), left); // the last try is made as the time is up
                if (attempt <= MAX_AGENT_RESTART_ATTEMPTS) {
                    console.log(`${this.name} could not join its Minecraft server. Trying again in ${delay} ms...`);
                } else if (!this.waiting) {
                    this.setWaiting(true);
                    console.warn(`${this.name} still can't join its Minecraft server. It goes on trying, first after ${SERVER_WAIT_MS / 1000} seconds and in the end every ${MAX_SERVER_WAIT_MS / 60_000} minutes. It gives up ${SERVER_WAIT_LIMIT_MS / 60_000} minutes after its first try.`);
                }
            } else {
                // A process that ran steadily for a minute starts a fresh retry budget. One that never got into the game
                // only took that long to fail, as with a long `spawn_timeout`, and would do so without end.
                if (this.wasInGame && Date.now() - startedAt >= STABLE_AGENT_RUNTIME_MS) {
                    this.restartAttempts = 0;
                    this.serverAttempts = 0;
                }
                if (this.restartAttempts >= MAX_AGENT_RESTART_ATTEMPTS) {
                    console.error(`Agent process has failed ${MAX_AGENT_RESTART_ATTEMPTS} automatic restarts; giving up.`);
                    return;
                }
                attempt = ++this.restartAttempts;
                delay = getAgentRestartDelay(attempt);
                console.log(`Restarting agent (attempt ${attempt} of ${MAX_AGENT_RESTART_ATTEMPTS}) in ${delay} ms...`);
            }
            // A start that never reached the server is made again as it was asked for, its first message included.
            const again = () => {
                if (serverAway && this.restart_message === undefined) this.start(load_memory, init_message, count_id, note, true);
                else this._restart(true);
            };
            this.restartTimer = setTimeout(() => {
                this.restartTimer = null;
                // A manual stop/restart may have superseded this timer while the agent was down.
                const superseded = () => this.stopping || this.restartRequested || this.running;
                if (superseded()) return;
                // Fork hook (docs/core-hooks.md, 193): what must be found first is waited for. Not found, it is tried all the same.
                const finding = this.beforeRestart?.(serverAway);
                if (!finding) return again();
                finding.catch(error => console.warn(`Before restarting ${this.name}: ${error.message}`))
                    .then(() => { if (!superseded()) again(); });
            }, delay);
            this.restartTimer.unref?.();
        };

        agentProcess.on('exit', handleExit);

        agentProcess.on('error', (err) => {
            console.error('Agent process error:', err);
            // A failed spawn has no PID and does not emit 'exit' on every supported Node version.
            // Feed it through the same bounded restart path; an error from a running process is just logged.
            if (agentProcess.pid === undefined) handleExit(null, null);
        });

        this.process = agentProcess;
        // A process that hangs before it connects to the MindServer is killed like one that hangs later.
        this.startWatchdog(this.name, { agentProcess: this });
    }

    _restart(automatic = false) {
        const message = this.takeRestartMessage();
        // Preserve the original public start() argument shape for explicit restarts. Only the internal
        // automatic-retry path needs to carry the retry-budget flag through to start().
        if (automatic) this.start(true, message, this.count_id ?? 0, null, true);
        else if (this.count_id === undefined) this.start(true, message);
        else this.start(true, message, this.count_id);
    }

    /** The first start of an agent that was created stopped (for example from a loaded session). */
    _startInitial() {
        const options = this.initial_options || {};
        let init_message = options.init_message ?? null;
        if (this.restart_message !== undefined) {
            init_message = this.restart_message;
            this.restart_message = undefined;
        }
        this.start(!!options.load_memory, init_message, this.count_id ?? 0, options.note ?? null);
    }

    // Whether an agent whose process exited is started again: after a crash or a kill, but not after a
    // clean exit, an interrupt, or a stop that was asked for, however the process ended.
    restartsAfter(code, signal) {
        return code !== 0 && signal !== 'SIGINT' && !this.stopping;
    }

    /** The agent is in the game: a wait for its server is over. */
    joined() {
        this.wasInGame = true;
        this.serverAttempts = 0;
        this.setWaiting(false);
    }

    /** Whether the server is being waited for, which the page shows. */
    setWaiting(waiting) {
        if (this.waiting === waiting) return;
        this.waiting = waiting;
        this.tellStatus();
    }

    clearRestartTimer() {
        if (this.restartTimer !== null) {
            clearTimeout(this.restartTimer);
            this.restartTimer = null;
        }
    }

    stop() {
        this.restartRequested = false;
        this.pending_start = null; // a start still waiting on its server is called off (see mindcraft.startAgent)
        this.setWaiting(false);
        this.clearRestartTimer();
        if (!this.running) {
            this.stopping = true;
            return;
        }
        this._stopCurrent();
    }

    _stopCurrent() {
        if (!this.running || this.stopping) return;
        // A stop asked for is not undone: the process is neither restarted nor taken for hung (the
        // MindServer's watchdog) while it shuts down.
        this.stopping = true;
        const child = this.process;
        child.kill('SIGINT');
        const killTimer = setTimeout(() => {
            if (child.exitCode !== null || child.signalCode !== null) return;
            console.warn(`Agent ${this.name} did not stop in time. Killing its process.`);
            child.kill('SIGKILL');
        }, this.stop_grace_ms);
        killTimer.unref();
        child.once('exit', () => clearTimeout(killTimer));
    }

    /** Stops the process and waits until it is gone, for at most this long. Rejects if it is still alive. */
    async stopAndWait(ms = this.stop_grace_ms + 1000) {
        const child = this.process;
        if (!child || !this.running || child.exitCode !== null || child.signalCode !== null) {
            this.clearRestartTimer();
            this.stopping = true;
            this.running = false;
            this.setWaiting(false);
            return;
        }
        await new Promise((resolve, reject) => {
            const onExit = () => { clearTimeout(timer); resolve(); };
            const timer = setTimeout(() => {
                child.off?.('exit', onExit);
                reject(new Error(`Agent ${this.name} did not stop within ${ms} ms.`));
            }, ms);
            child.once('exit', onExit);
            this.stop();
        });
    }

    forceRestart() {
        // A user-requested restart starts a fresh retry budget and cancels any pending automatic retry.
        this.clearRestartTimer();
        this.restartAttempts = 0;
        this.stopping = false;
        // Not process.killed: it is set once a signal is sent, and a process asked to stop may still be running.
        if (this.running && this.process) {
            console.log(`Agent process for ${this.name} is still running. Attempting to force restart.`);

            this.restartRequested = true;
            this._stopCurrent();
        } else if (!this.has_started && this.initial_options) {
            this._startInitial();
        } else {
            this._restart(false);
        }
    }
}
