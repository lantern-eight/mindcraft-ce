// SPDX-License-Identifier: CC0-1.0
// Training traces, as a module of the agent (src/agent/modules.js): records what an agent's models were asked and
// what they answered, with what happened in the game around it, so that a run can later teach or score a model.
// docs/training-traces.md describes what is written; this file attaches the recording to an agent.
//
// Everything reaches the recorder through the kernel: each model request at MODEL_CALL, what the usage meter counts
// of each answer at MODEL_USAGE, each typed decision at DECISION (src/models/points.js); each message that comes in
// at MESSAGE, the agent's turn at it at TURN, and what the bot says at REPLY (src/agent/turn/points.js); each mode
// acting at ACTION (src/agent/action/points.js). The agent system, the prompter, the history and the modes tell
// the rest as facts (src/utils/facts.js): directives, stops, the Brain's and the Task's tools, goals, replies not
// used, the memory summary, what a mode says. The bot's own events give the game, the players and the deaths, and
// the kernel's `end` gives the run's end and why. Nothing of the agent is replaced or wrapped.
//
// Recording is on unless `settings.training.capture` is false, and a run that cannot be recorded (a full disk, a
// folder that cannot be made) plays exactly as one that is not recorded.
import { AsyncLocalStorage } from 'node:async_hooks';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineModule, runAlone } from '../framework/index.js';
import { DECISION, MODEL_CALL, MODEL_USAGE } from '../../models/points.js';
import { MESSAGE, REPLY, TURN } from '../turn/points.js';
import { ACTION } from '../action/points.js';
import { modeSayingsOf } from '../modes.js';
import { originOf } from '../turn/origin.js';
import { TraceRecorder, withoutSecretFields } from './recorder.js';
import { Traces } from './traces.js';

const REPOSITORY = fileURLToPath(new URL('../../../', import.meta.url));

/** Training traces, as a module of the agent (docs/framework.md). */
export const training = defineModule({
    name: 'training',
    about: 'Records each run\'s model calls and what came of them, for teaching or scoring a model',
    // On whenever the settings have a `training` block that does not turn capture off, as settings.js's does.
    enabled: config => Boolean(config.training) && config.training.capture !== false,
    settings: ['training'],
    setup,
});

/**
 * Starts recording an agent's run by hand: a test, a live scene, a host of its own.
 * @param {object} agent
 * @param {object} [options] - `root`, the folder that holds run folders (`training/<bot>` when not given), and
 *   `config`, the settings to go by
 * @returns {{traces: Traces}|null} what `setup` returns, or null when the settings leave it off or nothing could
 *   be recorded
 */
export const installTrainingTraces = (agent, options) => runAlone(training, agent, options);

// Which build of this code made the run: the version in package.json, the release line it is from, the commit, and
// whether files differed from that commit. A copy that is not a git checkout has no commit. There is one line of
// releases, `main`; runs from before 3.0.0 can be of the framework line, whose versions had numbers of their own.
function buildInfo() {
    let version = null, commit = null, dirty = null;
    try {
        version = JSON.parse(readFileSync(path.join(REPOSITORY, 'package.json'), 'utf8')).version ?? null;
    } catch { /* no package.json */ }
    const git = args => execFileSync('git', args, { cwd: REPOSITORY, timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' }).trim();
    try {
        commit = git(['rev-parse', 'HEAD']);
        dirty = git(['status', '--porcelain', '--untracked-files=no']) !== '';
    } catch { /* not a checkout, or no git */ }
    return { version, line: 'main', commit, dirty };
}

// Every value that must never reach a trace: what keys.json holds, and what the environment holds under a name
// that says it is a credential.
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
 * @param {object} ctx - the module's context. Its options: `root`, the folder that holds run folders
 * @returns {{traces: Traces}|null} the run's record, or null when nothing could be recorded (then nothing is
 *   attached)
 */
function setup(ctx) {
    const { agent, config } = ctx;
    const settings = config.training;
    const recorder = new TraceRecorder({
        root: ctx.options.root ?? path.join('training', agent.name), botName: agent.name,
        secrets: knownSecrets(config), maxRunMb: settings.maxRunMb,
    });
    const traces = new Traces(recorder, { agent, rules: settings.rules, includeImages: settings.includeImages });
    const prompter = agent.prompter;
    if (!recorder.open({
        fork: buildInfo(),
        mode: { brain: Boolean(prompter?.use_brain), rp: prompter?.profile?.use_rp_agent !== false, functionCalling: Boolean(prompter?.use_tools) },
        ...(settings.scenario && typeof settings.scenario === 'object' ? { scenario: settings.scenario } : {}),
    })) return null;
    // The settings and the profile as they are now, as blobs.
    const snapshot = () => ({
        settings: recorder.blob(withoutSecretFields({ ...config, profile: undefined })),
        profile: recorder.blob(withoutSecretFields(prompter?.profile ?? {})),
    });
    recorder.update(snapshot());
    // Settings the agent takes up while it plays (live_settings.js) are the run's from there on. They may bring a key.
    if (agent.liveSettings) ctx.listen(agent.liveSettings.events, 'changed', ({ changed }) => traces.safely(() => {
        recorder.hide(knownSecrets(config));
        traces.event('settings_changed', { changed, ...snapshot() });
    }));
    traces.event('run_start');

    // The message being answered: who it came from, and whether a model has been asked about it yet. Work stopped
    // while a player's message is answered, before any model is asked, was stopped by that player. After a model
    // has answered, whatever stops the work in that message's wake is the model's doing (its `stop` tool).
    const inbound = new AsyncLocalStorage();
    // Each watcher is attached on its own, so one that does not fit this agent leaves the others in place.
    for (const watch of [watchModels, watchChat, watchAgentSystem, watchModes, watchMemory, watchBot, watchEnd])
        traces.safely(() => watch(ctx, traces, inbound));
    return { traces };
}

// Each model request, what is counted of each answer, and each typed decision.
function watchModels(ctx, traces, inbound) {
    const { agent } = ctx;
    ctx.intercept(MODEL_CALL, 'record', (next, request, send) => {
        const message = inbound.getStore();
        if (message) message.asked = true;
        return traces.request(request, () => next(request, send));
    });
    ctx.observe(MODEL_USAGE, ({ outcome, args: [response], result }) => { if (outcome === 'done') traces.usage(response, result); });
    ctx.intercept(DECISION, 'record', (next, purpose, state, questions, ask) => {
        const service = agent.decisions;
        return traces.decision(service?.config, purpose, state, questions, () => next(purpose, state, questions, ask), () => service?.lastError ?? null);
    });
}

// What the bot is told and what it says in the game.
function watchChat(ctx, traces, inbound) {
    const { agent } = ctx;
    // Every message, once, where it comes in. One a module took (and answered itself) says so.
    ctx.observe(MESSAGE, ({ args: [source, message], result }) => {
        if (!source || !message) return;
        const origin = originOf(agent, source);
        const kind = origin === 'system' || origin === 'self' ? 'system' : origin === 'bot' ? 'bot' : 'player';
        if (kind === 'player') traces.recorder.player(source);
        traces.event('chat_in', { from: source, text: String(message), kind, ...(result === true ? { taken: true } : {}) });
    });
    ctx.intercept(TURN, 'turn', (next, source, ...rest) => inbound.run({ from: source, asked: false }, () => next(source, ...rest)));
    // Words said: to whom, and whether they went to another bot's conversation in place of the game's chat.
    ctx.observe(REPLY, ({ args: [to, message], result }) => {
        if (result !== 'chat' && result !== 'bot') return;
        traces.event('chat_out', { text: String(message), to: to ?? null, ...(result === 'bot' ? { via: 'bot_conversation' } : {}) });
    });
}

// The Brain's work for the Task is a directive. The agent system tells each change of the one being worked on,
// with how the last one went, wherever it is started, finished, stopped or replaced; and each stop from outside
// the Brain, each Brain tool's result, each Task tool's end, each goal and each reply it did not use.
function watchAgentSystem(ctx, traces, inbound) {
    const { agent } = ctx;
    const system = agent.agentSystem;
    if (system?.events) {
        const started = directive => traces.event('directive_start', {
            directiveId: directive.id, objective: directive.objective, briefing: directive.briefing || '', constraints: directive.constraints || '',
            tools: directive.tools ?? null, model: directive.model ?? null, source: directive.source ?? null,
            // The Brain request whose directTask made the directive is the Brain's last.
            byCall: traces.lastCall.get('brain') ?? null,
        });
        const ended = (directive, last) => {
            const done = last?.id === directive.id ? last : null;
            traces.event('directive_end', {
                directiveId: directive.id,
                // A directive that left without a recorded outcome was stopped. One whose Task threw is an error.
                outcome: !done ? 'stopped' : done.error ? 'error' : done.outcome,
                steps: done?.result?.steps ?? null, summary: done?.result?.chat_response ?? done?.error ?? '',
                state: traces.botState(),
            });
        };
        ctx.listen(system.events, 'directive', ({ previous, current, last }) => {
            if (previous) ended(previous, last);
            if (current) started(current);
        });
        // A stop from outside the Brain: a player's "stop", a death, a shutdown, or the model's own stop tool.
        ctx.listen(system.events, 'interrupt', ({ what }) => {
            const message = inbound.getStore();
            traces.event('interrupt', { by: !message ? 'system' : message.asked ? 'model' : message.from, what });
        });
        // The Brain's own tools hand it each result as a line of text, whose first words say how the call went.
        ctx.listen(system.events, 'brain_tool', ({ call, result }) => {
            const text = String(result);
            const status = text.startsWith('Error:') ? 'failed' : text.startsWith('NOT executed') ? 'blocked'
                : text.startsWith('Cancelled') ? 'cancelled' : 'ok';
            traces.toolEnd(call, { status, text });
        });
        ctx.listen(system.events, 'tool_end', ({ call, result, ms }) => traces.toolEnd(call, result, ms));
        ctx.listen(system.events, 'goal', fact => traces.event('goal', { ...fact }));
        ctx.listen(system.events, 'reply_dropped', ({ role, reason }) => traces.replyDropped(role, reason));
    }
    // Without native tools, a conversation reply is dropped when a newer message came in while it was written.
    if (agent.prompter?.events) ctx.listen(agent.prompter.events, 'reply_dropped', ({ role, reason }) => traces.replyDropped(role, reason));
}

// A mode is a reflex that acts without the model (fleeing, eating, defending). Each runs as an action labelled
// `mode:<name>`, and says what it is doing (modes.js, `say`). It is recorded as its action ends, with what the
// modes said since the last one was recorded.
function watchModes(ctx, traces) {
    const modes = ctx.agent.bot?.modes;
    if (!modes || typeof modes !== 'object') return;
    let said = '';
    ctx.listen(modeSayingsOf(modes), 'said', ({ message }) => { said += `${message}\n`; });
    ctx.observe(ACTION, ({ args: [label] }) => {
        if (typeof label !== 'string' || !label.startsWith('mode:')) return;
        traces.event('mode', { name: label.slice(5), what: said.trim() });
        said = '';
    });
}

// The bot's memory is a summary a model rewrites as old turns leave the conversation.
function watchMemory(ctx, traces) {
    const events = ctx.agent.history?.events;
    if (!events) return;
    ctx.listen(events, 'summarized', ({ memory }) => {
        if (typeof memory === 'string') traces.event('memory_saved', { hash: traces.recorder.blob(memory, 'txt') });
    });
}

// How long a death waits for the game's message about it, or the message for the death.
const DEATH_MESSAGE_MS = 2000;

// What the bot's own events tell: the game it joined, who is there, and its deaths.
function watchBot(ctx, traces) {
    const { agent } = ctx;
    const bot = agent.bot;
    if (!bot?.on) return;
    const recorder = traces.recorder;
    ctx.at('firstSpawn', () => traces.safely(() => {
        recorder.update({ edition: bot.registry?.version?.type === 'bedrock' ? 'bedrock' : 'java', minecraftVersion: bot.version ?? null });
        for (const name of Object.keys(bot.players || {})) if (name !== agent.name) recorder.player(name);
    }));
    ctx.listen(bot, 'playerJoined', player => traces.safely(() => {
        if (player?.username !== agent.name && originOf(agent, player?.username) === 'player') recorder.player(player.username);
    }));

    // A death is two things from the game, in either order: the bot's death, and the chat line that says how it
    // died. They are written as one event, which waits a moment for the other half.
    let death = null, message = null, timer = null;
    const write = () => {
        clearTimeout(timer);
        if (death) traces.event('death', { message: message?.text ?? null, pos: death.pos });
        death = null; message = null; timer = null;
    };
    const wait = () => { clearTimeout(timer); timer = setTimeout(write, DEATH_MESSAGE_MS); timer.unref?.(); };
    ctx.own(() => clearTimeout(timer));
    ctx.listen(bot, 'death', () => traces.safely(() => {
        death = { pos: traces.botState()?.pos ?? null };
        if (message) write(); else wait();
    }));
    ctx.listen(bot, 'messagestr', (text, _position, json) => traces.safely(() => {
        if (!json?.translate?.startsWith?.('death') || !String(text).startsWith(agent.name)) return;
        message = { text: String(text) };
        if (death) write(); else wait();
    }));
    traces.flushDeath = write;
}

// The run ends when the agent does, told why: the words it was stopped with (cleanKill's, a signal's), or the
// exit code of a process that ended any other way. The work in hand is stopped before that, and the stop is part
// of the run. A process that is killed outright leaves a manifest with no `endedAt`.
function watchEnd(ctx, traces) {
    ctx.at('end', (_ctx, { reason = null, code = null } = {}) => {
        traces.safely(() => traces.flushDeath?.());
        traces.recorder.end(reason ?? (code === null ? 'ended' : `exit:${code}`));
    });
    // Recording changed or turned off while the agent plays: what comes after is another run's. Ended already, it stays so.
    ctx.own(() => {
        traces.safely(() => traces.flushDeath?.());
        traces.recorder.end('settings changed');
    });
}
