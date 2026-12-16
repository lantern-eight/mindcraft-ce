// SPDX-License-Identifier: CC0-1.0
// Training traces: records what an agent's models were asked and what they answered, with what happened in
// the game around it, so that a run can later teach or score a model. docs/training-traces.md describes
// what is written; this file attaches the recording to an agent.
//
// Model calls reach the recorder through hooks in the request path and the Task loop, which call
// `agent.traces` (see docs/core-hooks.md). Everything else is watched from here, without an edit to the code
// that does it: this file puts its own function in front of a method of the agent (its chat, its shutdown,
// the usage meter, each model's plain completion, goals, typed decisions), listens to the bot's events, and
// watches the agent system's current directive. Each of those passes straight through to the original.
//
// Recording is on unless `settings.training.capture` is false, and a run that cannot be recorded (a full
// disk, a folder that cannot be made) plays exactly as one that is not recorded.
import { AsyncLocalStorage } from 'node:async_hooks';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import settings from '../settings.js';
import { TraceRecorder, withoutSecretFields } from './recorder.js';
import { Traces } from './traces.js';

const REPOSITORY = fileURLToPath(new URL('../../../', import.meta.url));

// Which build of this code made the run: the version in package.json, the commit, and whether files
// differed from that commit. A copy that is not a git checkout has no commit.
function buildInfo() {
    let version = null, commit = null, dirty = null;
    try { version = JSON.parse(readFileSync(path.join(REPOSITORY, 'package.json'), 'utf8')).version ?? null; } catch { /* no version */ }
    const git = args => execFileSync('git', args, { cwd: REPOSITORY, timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' }).trim();
    try {
        commit = git(['rev-parse', 'HEAD']);
        dirty = git(['status', '--porcelain', '--untracked-files=no']) !== '';
    } catch { /* not a checkout, or no git */ }
    return { version, commit, dirty };
}

// Every value that must never reach a trace: what keys.json holds, and what the environment holds under a
// name that says it is a credential.
function knownSecrets(config) {
    const secrets = [];
    try {
        const keys = JSON.parse(readFileSync('./keys.json', 'utf8'));
        for (const value of Object.values(keys)) if (typeof value === 'string') secrets.push(value);
    } catch { /* no keys.json: the keys are in the environment */ }
    for (const [name, value] of Object.entries(process.env))
        if (/(KEY|TOKEN|SECRET|PASSWORD)$/i.test(name) && value) secrets.push(value);
    // The decision service's key is given whole, or as `env:<NAME>` for an environment variable of any name.
    const decisionKey = config.decisions?.api_key;
    const value = typeof decisionKey === 'string' && decisionKey.startsWith('env:') ? process.env[decisionKey.slice(4)] : decisionKey;
    if (typeof value === 'string' && value) secrets.push(value);
    return secrets;
}

/**
 * Starts recording this agent's run and attaches the recording to the agent, as `agent.traces`.
 * Call it once the agent has its prompter and its bot.
 * @param {object} agent
 * @param {object} [options]
 * @param {object} [options.config] - the settings; `training` is read from them
 * @param {(name: string) => boolean} [options.isBot] - whether a name is another agent's, to tell a bot's chat from a player's
 * @param {string} [options.root] - the folder that holds run folders; `training/<bot>` when not given
 * @param {NodeJS.Process|null} [options.proc] - the process, to end the run when it exits; null to leave it alone
 * @returns {boolean} whether the run is being recorded
 */
export function installTrainingTraces(agent, { config = settings, isBot = () => false, root = null, proc = process } = {}) {
    const training = config.training;
    if (!training || training.capture === false) return false;
    const recorder = new TraceRecorder({
        root: root ?? path.join('training', agent.name), botName: agent.name,
        secrets: knownSecrets(config), maxRunMb: training.maxRunMb,
    });
    const traces = new Traces(recorder, { agent, rules: training.rules, includeImages: training.includeImages });
    const prompter = agent.prompter;
    if (!recorder.open({
        fork: buildInfo(),
        mode: { brain: Boolean(prompter?.use_brain), rp: prompter?.profile?.use_rp_agent !== false, functionCalling: Boolean(prompter?.use_tools) },
        ...(training.scenario && typeof training.scenario === 'object' ? { scenario: training.scenario } : {}),
    })) return false;
    recorder.update({
        settings: recorder.blob(withoutSecretFields({ ...config, profile: undefined })),
        profile: recorder.blob(withoutSecretFields(prompter?.profile ?? {})),
    });
    agent.traces = traces;
    if (prompter) prompter.traces = traces;
    traces.event('run_start');

    // Each watcher is attached on its own, so one that does not fit this agent leaves the others in place.
    for (const watch of [watchUsage, watchModels, watchDecisions, watchChat, watchDirectives, watchBrainTools, watchDrops, watchGoals, watchModes,
        watchMemory, watchBot, watchEnd])
        traces.safely(() => watch(agent, traces, { isBot, proc }));
    return true;
}

// Puts `around` in front of `target[name]`. `around` is given the original, bound, and the call's arguments.
function wrap(target, name, around) {
    const original = target?.[name];
    if (typeof original !== 'function') return;
    target[name] = function (...args) { return around.call(this, original.bind(this), ...args); };
}

// The usage meter runs every request under its role and sees every provider response. Each request gets a
// slot there, and each response is handed on, which is how a call learns its token counts and cost.
function watchUsage(agent, traces) {
    const usage = agent.prompter?.usage;
    wrap(usage, 'run', (run, role, fn) => traces.inSlot(role, () => run(role, fn)));
    wrap(usage, 'record', (record, response, ...rest) => {
        const counted = record(response, ...rest);
        traces.usage(response, counted);
        return counted;
    });
}

// The plain completions (chat without native tools, code writing, memory summaries, the bot-reply
// classifier, picture descriptions) go to a model's `sendRequest` or `sendVisionRequest`.
function watchModels(agent, traces) {
    const prompter = agent.prompter;
    const models = new Set([prompter?.chat_model, prompter?.code_model, prompter?.vision_model, prompter?.brain_model,
        prompter?.task_model, prompter?.rp_model].filter(Boolean));
    for (const model of models) {
        wrap(model, 'sendRequest', (send, turns, system, ...rest) => traces.text(model, turns, system, () => send(turns, system, ...rest)));
        // The asker hands a picture request the signal it gives up on it with.
        wrap(model, 'sendVisionRequest', (send, turns, system, image, ...rest) =>
            traces.text(model, turns, system, () => send(turns, system, image, ...rest),
                { image, signal: rest[0] instanceof AbortSignal ? rest[0] : null }));
    }
}

function watchDecisions(agent, traces) {
    const service = agent.decisions;
    if (!service?.enabled) return;
    wrap(service, 'ask', (ask, purpose, state, questions) =>
        traces.decision(service.config, purpose, state, questions, () => ask(purpose, state, questions), () => service.lastError));
}

// The message being handled: who it came from, and whether a model has been asked about it yet. Work stopped
// while a player's message is handled, before any model is asked, was stopped by that player. After a model
// has answered, whatever stops the work in that message's wake is the model's doing (its `stop` tool).
const inbound = new AsyncLocalStorage();

// What the bot is told and what it says in the game.
function watchChat(agent, traces, { isBot }) {
    wrap(agent, 'handleMessage', (handle, source, message, ...rest) => {
        if (!source || !message) return handle(source, message, ...rest);
        const kind = source === 'system' || source === agent.name ? 'system' : isBot(source) ? 'bot' : 'player';
        if (kind === 'player') traces.recorder.player(source);
        traces.event('chat_in', { from: source, text: String(message), kind });
        return inbound.run({ from: source, asked: false }, () => handle(source, message, ...rest));
    });
    wrap(traces, 'open', (open, request) => {
        const message = inbound.getStore();
        if (message) message.asked = true;
        return open(request);
    });
    // A reply is routed to whoever it answers and then, unless it goes to another bot's conversation, said in
    // open chat. openChat is called before routeResponse first waits for anything, so who it is for is known
    // by the time it is said.
    let routedTo = null, said = false;
    wrap(agent, 'openChat', (open, message, ...rest) => {
        said = true;
        traces.event('chat_out', { text: String(message), to: routedTo });
        return open(message, ...rest);
    });
    wrap(agent, 'routeResponse', (route, to, message, ...rest) => {
        routedTo = to ?? null;
        said = false;
        try { return route(to, message, ...rest); }
        finally {
            if (!said && !agent.shut_up) traces.event('chat_out', { text: String(message), to: routedTo, via: 'bot_conversation' });
            routedTo = null;
        }
    });
}

// The Brain's work for the Task is a directive: the agent system holds the one being worked on in
// `currentDirective`, and keeps how the last one went in `lastDirective`. Watching the first change from
// nothing to a directive and back gives each directive's start and its end, wherever in the agent system it
// is started, finished, stopped or replaced.
function watchDirectives(agent, traces) {
    const system = agent.agentSystem;
    if (!system) return;
    let current = system.currentDirective ?? null;
    const started = directive => traces.event('directive_start', {
        directiveId: directive.id, objective: directive.objective, briefing: directive.briefing || '', constraints: directive.constraints || '',
        tools: directive.tools ?? null, model: directive.model ?? null, source: directive.source ?? null,
        // The Brain request whose directTask made the directive is the Brain's last.
        byCall: traces.lastCall.get('brain') ?? null,
    });
    const ended = directive => {
        const last = system.lastDirective?.id === directive.id ? system.lastDirective : null;
        traces.event('directive_end', {
            directiveId: directive.id,
            // A directive that left without a recorded outcome was stopped. One whose Task threw is an error.
            outcome: !last ? 'stopped' : last.error ? 'error' : last.outcome,
            steps: last?.result?.steps ?? null, summary: last?.result?.chat_response ?? last?.error ?? '',
            state: traces.botState(),
        });
    };
    Object.defineProperty(system, 'currentDirective', {
        configurable: true, enumerable: true,
        get: () => current,
        set: value => {
            const previous = current;
            current = value ?? null;
            traces.safely(() => {
                if (previous && previous.id !== current?.id) ended(previous);
                if (current && current.id !== previous?.id) started(current);
            });
        },
    });
    // A stop from outside the Brain: a player's "stop", a death, a shutdown.
    wrap(system, 'cancelTask', cancel => {
        const what = system.currentDirective?.objective ?? (system.task?.is_running ? 'conversation' : null);
        const message = inbound.getStore();
        if (what) traces.event('interrupt', { by: !message ? 'system' : message.asked ? 'model' : message.from, what });
        return cancel();
    });
}

// The Brain's own tools (directing the Task, goals, speaking) are run by the agent system, which hands the
// Brain each result as a line of text. The line's first words say how the call went.
function watchBrainTools(agent, traces) {
    wrap(agent.agentSystem?.brain, 'recordToolResult', (record, call, result, ...rest) => {
        const text = String(result);
        const status = text.startsWith('Error:') ? 'failed' : text.startsWith('NOT executed') ? 'blocked'
            : text.startsWith('Cancelled') ? 'cancelled' : 'ok';
        traces.toolEnd(call, { status, text });
        return record(call, result, ...rest);
    });
}

// A reply can come back to nobody: the work it was for was stopped or replaced while the model answered, and
// whoever asked throws it away. The Task loop says so itself. The agent system and the prompter do not, so
// each asker's own test is made again here, once the reply is back.
function watchDrops(agent, traces) {
    const system = agent.agentSystem, prompter = agent.prompter;
    // Marks `role`'s newest call as dropped when `ask` made one and `dropped` says its reply went unused.
    const watch = (target, name, role, dropped, reason) => wrap(target, name, async function (ask, ...args) {
        const before = traces.lastCall.get(role);
        const test = traces.safely(() => dropped(...args));
        const reply = await ask(...args);
        traces.safely(() => { if (traces.lastCall.get(role) !== before && test?.(reply)) traces.replyDropped(role, reason); });
        return reply;
    });
    if (system) {
        // The agent system hands each message's work a test of whether it has been interrupted, and asks it
        // again after every reply. It is kept here while a message is assessed and answered.
        const turn = new AsyncLocalStorage();
        wrap(system, 'assess', (assess, source, message, interrupted, ...rest) =>
            turn.run({ interrupted }, () => assess(source, message, interrupted, ...rest)));
        wrap(system, 'reply', (reply, source, message, decision, interrupted, ...rest) =>
            turn.run({ interrupted }, () => reply(source, message, decision, interrupted, ...rest)));
        const interrupted = () => () => { const test = turn.getStore()?.interrupted; return typeof test === 'function' && Boolean(test()); };
        watch(system.brain, 'processRequest', 'brain', interrupted);
        watch(system.rp, 'respond', 'rp', interrupted);
        // A line put into the character's voice is said only if nothing was stopped while it was rewritten.
        watch(system.rp, 'transform', 'rp', () => { const generation = system.generation; return () => generation !== system.generation; });
    }
    // Without native tools, a reply is dropped when a newer message came in while it was written. The prompter
    // notes the newest message's time as it starts, before it first waits for anything.
    wrap(prompter, 'promptConvo', async (prompt, messages, fromPlayer, ...rest) => {
        const before = traces.lastCall.get('conversation');
        const asking = prompt(messages, fromPlayer, ...rest);
        const asked = prompter.most_recent_msg_time;
        const reply = await asking;
        traces.safely(() => {
            if (reply === '' && !fromPlayer && prompter.most_recent_msg_time !== asked && traces.lastCall.get('conversation') !== before)
                traces.replyDropped('conversation', 'superseded');
        });
        return reply;
    });
}

// The Brain's goals. Completing a goal that has an inventory target is checked in code, and the event says
// how the check came out.
function watchGoals(agent, traces) {
    const goals = agent.agentSystem?.brain?.goals;
    if (!goals) return;
    wrap(goals, 'addGoal', (add, name, ...rest) => {
        const goal = add(name, ...rest);
        traces.event('goal', { op: 'add', name, target: goal?.target ?? null });
        return goal;
    });
    wrap(goals, 'complete', (complete, name, ...rest) => {
        const target = goals.getGoal(name)?.target ?? null;
        try {
            const goal = complete(name, ...rest);
            traces.event('goal', { op: 'complete', name: goal?.name ?? name, target, verified: target ? true : null });
            return goal;
        } catch (error) {
            traces.event('goal', { op: 'complete', name, target, verified: false, error: String(error?.message || error) });
            throw error;
        }
    });
    wrap(goals, 'removeGoal', (remove, name, ...rest) => {
        traces.event('goal', { op: 'remove', name });
        return remove(name, ...rest);
    });
}

// A mode is a reflex that acts without the model (fleeing, eating, defending). Each runs as an action
// labelled `mode:<name>`, and says what it is doing in the modes' behavior log.
function watchModes(agent, traces) {
    let seen = '', modes = null;
    wrap(agent.actions, 'runAction', (run, label, ...rest) => {
        if (typeof label === 'string' && label.startsWith('mode:')) {
            // The log is emptied when it is handed to the model, and what was seen of it goes with it. The
            // modes are made after the bot joins, so their log is watched from the first mode that runs.
            if (agent.bot?.modes && agent.bot.modes !== modes) {
                modes = agent.bot.modes;
                wrap(modes, 'flushBehaviorLog', flush => { seen = ''; return flush(); });
            }
            const log = String(agent.bot?.modes?.behavior_log ?? '');
            const what = (log.startsWith(seen) ? log.slice(seen.length) : log).trim();
            seen = log;
            traces.event('mode', { name: label.slice(5), what });
        }
        return run(label, ...rest);
    });
}

// The bot's memory is a summary a model rewrites as old turns leave the conversation.
function watchMemory(agent, traces) {
    wrap(agent.history, 'summarizeMemories', async (summarize, ...args) => {
        const memory = await summarize(...args);
        if (typeof memory === 'string') traces.event('memory_saved', { hash: traces.recorder.blob(memory, 'txt') });
        return memory;
    });
}

// How long a death waits for the game's message about it, or the message for the death.
const DEATH_MESSAGE_MS = 2000;

// What the bot's own events tell: the game it joined, who is there, and its deaths.
function watchBot(agent, traces) {
    const bot = agent.bot;
    if (!bot?.on) return;
    const recorder = traces.recorder;
    bot.once('spawn', () => traces.safely(() => {
        recorder.update({ edition: bot.registry?.version?.type === 'bedrock' ? 'bedrock' : 'java', minecraftVersion: bot.version ?? null });
        for (const name of Object.keys(bot.players || {})) if (name !== agent.name) recorder.player(name);
    }));
    bot.on('playerJoined', player => { if (player?.username !== agent.name) recorder.player(player?.username); });

    // A death is two things from the game, in either order: the bot's death, and the chat line that says how
    // it died. They are written as one event, which waits a moment for the other half.
    let death = null, message = null, timer = null;
    const write = () => {
        clearTimeout(timer);
        if (death) traces.event('death', { message: message?.text ?? null, pos: death.pos });
        death = null; message = null; timer = null;
    };
    const wait = () => { clearTimeout(timer); timer = setTimeout(write, DEATH_MESSAGE_MS); timer.unref?.(); };
    bot.on('death', () => {
        death = { pos: traces.botState()?.pos ?? null };
        if (message) write(); else wait();
    });
    bot.on('messagestr', (text, _position, json) => {
        if (!json?.translate?.startsWith?.('death') || !String(text).startsWith(agent.name)) return;
        message = { text: String(text) };
        if (death) write(); else wait();
    });
    traces.flushDeath = write;
}

// The run ends when the agent shuts itself down, or when its process exits any other way that leaves
// time to say so. A process that is killed outright leaves a manifest with no `endedAt`.
function watchEnd(agent, traces, { proc }) {
    const end = reason => { traces.safely(() => traces.flushDeath?.()); traces.recorder.end(reason); };
    // cleanKill stops the work in hand before it exits, and that stop is part of the run. So the run
    // ends when the process does, with the reason cleanKill was given.
    let reason = null;
    wrap(agent, 'cleanKill', (kill, message, ...rest) => {
        reason = String(message ?? 'Killing agent process...');
        try { return kill(message, ...rest); }
        finally { end(reason); }
    });
    proc?.once?.('exit', code => end(reason ?? `exit:${code}`));
}
