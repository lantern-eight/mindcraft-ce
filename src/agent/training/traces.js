// SPDX-License-Identifier: CC0-1.0
// What the game tells the trace recorder: each model call from the moment it is put together to its reply,
// and the things that happen between calls.
//
// The recorder (recorder.js) only writes. This file knows what a record is made of. Its methods are what the
// module (index.js) calls from the points it stands at and the facts it listens to. None of them throws, and
// each does nothing once the run has stopped recording.
//
// A model call is recorded as the model was given it. Each request reaches the module at MODEL_CALL
// (src/models/points.js) with what is about to be sent, and for a native tool request the conversation after
// the prompter's own last changes to it (old images dropped, building inspections shortened) and before it is
// reshaped for one provider's API; the reply or the error closes the call, and one line is written. Token
// counts, the model a router really used and the reason the reply ended are only in the provider's raw
// response, which the usage meter sees (MODEL_USAGE): each request runs in a slot of its own (an
// AsyncLocalStorage), and what the meter reports while that request is out is added to its call.
import { AsyncLocalStorage } from 'node:async_hooks';
import { isFreshTurn } from '../../models/prompt_layout.js';
import { isCorrection } from '../../models/bad_reply.js';
import { codeAgentResponseFormat, executorCodeAgentResponseFormat } from '../agents/responseFormat.js';
import { DECISION_ADDRESS, hostOf, labelAddress, trainingUseOf } from './provider_rules.js';

// The profile prompt each role's system prompt is made from.
const TEMPLATE_OF = {
    brain: 'brain_agent', rp: 'rp_agent', task: 'task_agent', conversation: 'conversing', coding: 'coding',
    summary: 'saving_memory', classifier: 'bot_responder', vision: 'image_analysis',
};

// A model's name as a trace gives it. A name that is a file's path (a model file, a transcript played back)
// is given as the file's name, so that a trace does not say where things are kept on a computer.
function nameOf(name) {
    if (typeof name !== 'string') return null;
    return /^(\/|~|[A-Za-z]:[\\/])/.test(name) ? name.split(/[\\/]/).filter(Boolean).pop() ?? name : name;
}

// How many tool calls back a result can still be matched to the model call that asked for it.
const TOOL_CALLS_KEPT = 500;

const DATA_URL = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/is;
const round = n => Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
// A picture's file extension, from its first bytes: JPEG files start FF D8, and the game's other pictures are PNG.
const imageExt = bytes => bytes?.[0] === 0xff && bytes?.[1] === 0xd8 ? 'jpg' : 'png';

export class Traces {
    /**
     * @param {import('./recorder.js').TraceRecorder} recorder
     * @param {object} [options]
     * @param {object} [options.agent] - the agent, read for the bot's state and the Task's place in its work
     * @param {object[]} [options.rules] - the user's provider rules (`settings.training.rules`)
     * @param {boolean} [options.includeImages] - whether images are stored; when not, a marker stands where one was
     * @param {() => number} [options.now]
     * @param {(message: string) => void} [options.warn]
     */
    constructor(recorder, { agent = null, rules = [], includeImages = true, now = Date.now, warn = console.warn } = {}) {
        this.recorder = recorder;
        this.agent = agent;
        this.rules = rules;
        this.includeImages = includeImages !== false;
        this.now = now;
        this.warn = warn;
        this.slots = new AsyncLocalStorage();
        // The last finished call of each role, for marking a reply the game then did not use.
        this.lastCall = new Map();
        this.dropped = new Set();
        // The model call that asked for each tool call.
        this.toolCalls = new Map();
        // What each role last asked, to tell a repeat of the same request.
        this.lastRequest = new Map();
        this.warned = false;
    }

    get recording() { return this.recorder.recording; }

    /**
     * Opens a model call that is about to be sent.
     * @param {object} request
     * @param {string} request.role - the role the request is recorded under
     * @param {'tools'|'text'} [request.kind] - `tools` for the native tool request path, `text` for a plain completion
     * @param {object} request.model - the model object
     * @param {string} [request.system] - the system prompt as sent
     * @param {object[]} [request.tools] - the tool list offered, in order
     * @param {object|null} [request.responseFormat]
     * @param {object[]} [request.messages] - the conversation, before the fresh block
     * @param {object[]} [request.sent] - the conversation with the fresh block after it; the same array as
     *     `messages` when there is no fresh block
     * @param {Object<string,string>|null} [request.fresh] - each part of the fresh block by its placeholder
     * @param {Buffer|null} [request.image] - the image of a vision request
     * @param {string|null} [request.template] - the profile template the request was made from, when it is not
     *     the role's usual one; null for none
     * @returns {CallTrace|null} the open call, or null when nothing is being recorded
     */
    open(request) {
        if (!this.recording) return null;
        return this.safely(() => new CallTrace(this, request)) ?? null;
    }

    /**
     * Records that a tool call ended, with the result as the model will be shown it: a Task tool's, or a Brain
     * tool's (as the line of text the Brain is handed, with a status read from it).
     * @param {{id: string, name: string}} call - the model's tool call
     * @param {{status: string, text: string, code?: string, attachments?: object[]}} result
     * @param {number} [durationMs]
     * @param {string|null} [ran] - the tool that ran, when it is another than the one called
     */
    toolEnd(call, result, durationMs = null, ran = null) {
        if (!this.recording) return;
        this.safely(() => this.recorder.event('tool_end', {
            callId: this.toolCalls.get(call.id) ?? null, toolCallId: call.id, name: call.name, ...(ran ? { ran } : {}),
            status: result.status, ...(result.code ? { code: result.code } : {}), text: result.text ?? '',
            ...(durationMs == null ? {} : { durationMs }),
            ...(result.attachments?.length ? { attachments: result.attachments } : {}),
        }));
    }

    /**
     * Records that the last reply of a role came back and the game did not use it: the work was cancelled or
     * replaced while the model was answering. Such a reply is never an example of what to do.
     * @param {string} role - the role the request was made under
     * @param {string} [reason]
     */
    replyDropped(role, reason = 'interrupted') {
        if (!this.recording) return;
        this.safely(() => {
            const callId = this.lastCall.get(role);
            if (!callId || this.dropped.has(callId)) return;
            this.dropped.add(callId);
            this.recorder.event('reply_dropped', { callId, reason });
        });
    }

    /** Records an event that needs nothing but its fields. */
    event(type, fields = {}) {
        if (!this.recording) return;
        this.safely(() => this.recorder.event(type, fields));
    }

    /**
     * Runs one model request (MODEL_CALL, src/models/points.js) and records it. A request made while another
     * recorded call is out in the same slot is part of that call and is not recorded again.
     * @param {object} request - what is asked, as MODEL_CALL is handed it
     * @param {() => Promise<any>} send - sends it on
     * @returns {Promise<any>} what the model answered
     */
    async request(request, send) {
        const slot = this.slots.getStore();
        if (!this.recording || (slot?.call && !slot.call.done)) return await send();
        const { role: asker = 'text', kind = 'text', model = null, system = '', tools = [], responseFormat = null, messages: given,
            sent, fresh = null, prepared = null, image = null, signal = null } = request ?? {};
        const messages = Array.isArray(given) ? given : [];
        // A picture request is `vision` whichever role asked for it. Only the vision role's own requests are
        // made from the profile's picture template; another role's bring their own instructions.
        const role = kind === 'text' && image ? 'vision' : asker;
        return await this.slots.run({ role, call: null, decision: null }, async () => {
            const call = this.open({ role, kind, model, system, tools, responseFormat, messages, sent: sent ?? messages, fresh, image,
                template: kind === 'text' && image && asker !== 'vision' ? null : undefined });
            if (prepared) call?.sent(prepared.history, prepared.params, prepared.model);
            else call?.sent(messages, model?.params, model?.model_name);
            try {
                const reply = await send();
                // The asker stops waiting when its signal fires, and a provider that does not watch the signal
                // answers anyway. That answer reached nobody.
                if (kind === 'text' && signal?.aborted) call?.fail(signal.reason);
                else if (kind === 'tools') call?.reply(reply?.[0], reply?.[1]);
                else call?.reply(typeof reply === 'string' ? reply : JSON.stringify(reply ?? null), []);
                return reply;
            } catch (error) {
                call?.fail(error);
                throw error;
            }
        });
    }

    /**
     * Runs one typed decision and records it.
     * @param {object} config - the decision service's settings
     * @param {string} purpose
     * @param {*} state
     * @param {object} questions
     * @param {() => Promise<object|null>} ask - asks; null when the service was unavailable
     * @param {() => string|null} [lastError]
     */
    async decision(config, purpose, state, questions, ask, lastError = () => null) {
        if (!this.recording) return await ask();
        const record = this.safely(() => {
            const provider = config?.provider ?? null, model = config?.model ?? 'default';
            const host = labelAddress(config?.url || DECISION_ADDRESS[provider]);
            this.recorder.endpoint({ role: 'decisions', provider, model, host, ...trainingUseOf({ provider, model, host }, this.rules) });
            return { callId: this.recorder.nextDecisionId(), ts: this.now(), latencyMs: 0, purpose, provider, model,
                state, questions, answers: null, costUsd: null };
        });
        if (!record) return await ask();
        return await this.slots.run({ role: 'decisions', call: null, decision: record }, async () => {
            let answers = null;
            try { answers = await ask(); return answers; }
            finally {
                this.safely(() => {
                    record.latencyMs = this.now() - record.ts;
                    record.answers = answers ?? null;
                    if (answers == null) { record.status = 'error'; record.error = lastError() ?? null; }
                    this.recorder.decision(record);
                });
            }
        });
    }

    /**
     * What the usage meter reported for a request. Added to the call or the decision whose slot it ran in.
     * @param {object} response - the provider's raw response, or an empty object for a failed request
     * @param {{input: number, output: number, cached: number, written: number, cost: number|null}} usage
     */
    usage(response, usage) {
        const slot = this.slots.getStore();
        if (!slot) return;
        this.safely(() => {
            if (slot.decision) { if (usage?.cost != null) slot.decision.costUsd = (slot.decision.costUsd ?? 0) + usage.cost; return; }
            slot.call?.addUsage(response, usage);
        });
    }

    /** The bot as it is now, for a call or the end of a directive. Null before it is in the world. */
    botState() {
        const bot = this.agent?.bot;
        const position = bot?.entity?.position;
        if (!position) return null;
        const inventory = {};
        for (const item of bot.inventory?.items?.() || []) inventory[item.name] = (inventory[item.name] || 0) + item.count;
        return { pos: [round(position.x), round(position.y), round(position.z)], dim: bot.game?.dimension ?? null,
            health: bot.health ?? null, food: bot.food ?? null, inventory, timeOfDay: bot.time?.timeOfDay ?? null };
    }

    // Where a Task or a Brain request stands in the work it belongs to.
    context(role, messages) {
        const task = this.agent?.taskAgent;
        if (role === 'task') return { directiveId: task?.directive?.id ?? null, step: task?.currentStep ?? null };
        if (role === 'conversation') return task?.currentStep ? { step: task.currentStep } : null;
        if (role !== 'brain') return null;
        // The Brain's own last turn says what woke it: `<source>: <message>`, then its goals and task.
        const last = [...(messages || [])].reverse().find(turn => turn.role === 'user' && typeof turn.content === 'string' && !isCorrection(turn));
        if (!last) return null;
        const colon = last.content.indexOf(': ');
        const source = colon === -1 ? '' : last.content.slice(0, colon);
        const message = colon === -1 ? last.content : last.content.slice(colon + 2);
        let wake = source === 'system' ? 'system' : 'player_message';
        if (message.startsWith('[Supervision event] Periodic status:')) wake = 'check_in';
        else if (message.startsWith('[Supervision event] Task ')) wake = 'task_outcome';
        else if (message.startsWith('[Supervision event] Restarted.')) wake = 'restart';
        else if (message.startsWith('[Supervision event] You died')) wake = 'death';
        else if (message.startsWith('[Supervision event] No job is under way')) wake = 'goal_waiting';
        else if (message.startsWith('[Supervision event] The usage limit')) wake = 'limit_lifted';
        else if (message.startsWith('[Supervision event] Night is falling')) wake = 'dusk';
        else if (message.startsWith('[Supervision event] Nobody has asked anything of you')) wake = 'wish';
        else if (message.startsWith('[Supervision event]')) wake = 'event';
        else if (/^(Correct the reported supervision-tool errors|Continue from these supervision-tool results)/.test(message)) wake = 'follow_up';
        return { wake };
    }

    // The conversation as it is stored: every turn as it was sent, with each image's bytes moved to a blob.
    stored(history) {
        return (history || []).map(turn => {
            if (!Array.isArray(turn?.content)) return turn;
            return { ...turn, content: turn.content.map(part => {
                const match = part?.type === 'image_url' && typeof part.image_url?.url === 'string' && DATA_URL.exec(part.image_url.url);
                if (!match) return part;
                if (!this.includeImages) return { type: 'image', omitted: true };
                const ext = match[1].toLowerCase() === 'image/jpeg' ? 'jpg' : match[1].slice(6).toLowerCase();
                return { type: 'image', blob: this.recorder.blob(Buffer.from(match[2], 'base64'), ext) };
            }) };
        });
    }

    // Runs one of this file's own steps. A fault here is this module's and must not reach the game: it is
    // warned about once, and the record it was making is lost.
    safely(step) {
        try { return step(); }
        catch (error) {
            if (!this.warned) this.warn(`[training] a record could not be made: ${error?.stack || error}`);
            this.warned = true;
            return undefined;
        }
    }
}

// One model call, from its opening to the line written for it.
class CallTrace {
    constructor(traces, { role, kind = 'tools', model, system = '', tools = [], responseFormat = null, messages = [],
        sent = null, fresh = null, image = null, template = undefined }) {
        this.traces = traces;
        this.done = false;
        this.id = traces.recorder.nextCallId();
        this.startedAt = traces.now();
        // The code writers send their requests under the Task's role, with no tools and their own response
        // format. They are recorded as `coding`, so that `task` means the Task's own requests and nothing else.
        const codeWriter = role === 'task' && !tools?.length &&
            (responseFormat === codeAgentResponseFormat ? 'code_agent' : responseFormat === executorCodeAgentResponseFormat ? 'executor_agent' : null);
        this.role = codeWriter ? 'coding' : role;
        this.kind = kind;
        this.model = model;
        this.modelName = nameOf(model?.model_name);
        this.params = model?.params ?? null;
        this.system = system;
        this.tools = tools;
        this.responseFormat = responseFormat;
        this.templateKey = template !== undefined ? template : codeWriter || TEMPLATE_OF[this.role] || null;
        // Whether the conversation given to the sender ends with a fresh block, which is stored apart.
        const all = sent || messages;
        this.hasFresh = kind === 'tools' ? all !== messages : isFreshTurn(all[all.length - 1]);
        this.given = all;
        this.freshParts = fresh;
        this.image = image;
        this.seqBefore = traces.recorder.seq;
        this.state = traces.botState();
        this.ctx = traces.context(this.role, messages);
        this.tokens = null;
        this.servedModel = null;
        this.finishReason = null;
        this.reasoning = null;
    }

    /**
     * What the sender is about to hand to the provider. Called once its own changes to the conversation are
     * made. Also marks this call as the one the request's slot belongs to.
     * @param {object[]} history - the conversation as the model is given it
     * @param {object} [params] - the sampling settings as sent
     * @param {string} [modelName] - the model's name as sent
     */
    sent(history, params = null, modelName = null) {
        this.traces.safely(() => {
            this.history = this.traces.stored(history);
            if (params) this.params = params;
            if (modelName) this.modelName = nameOf(modelName);
            this.sentAt = this.traces.now();
            const slot = this.traces.slots.getStore();
            if (slot && !slot.call) slot.call = this;
        });
    }

    /** Closes the call with the model's reply: its raw text and its tool calls. */
    reply(text, calls = []) {
        this.finish('ok', { content: text ?? '', toolCalls: (calls || []).map(call => ({ id: call.id, name: call.name, arguments: call.arguments })) });
    }

    /** Closes the call with the error that ended it. */
    fail(error) {
        const message = String(error?.message || error || 'error');
        const status = error?.name === 'TimeoutError' ? 'timeout'
            : error?.name === 'AbortError' || message === 'Request cancelled' ? 'cancelled' : 'error';
        this.finish(status, null, message);
    }

    // Adds what the usage meter saw of one provider response. A request that the provider library sent more
    // than once reports more than once, and the counts add up.
    addUsage(response, usage) {
        if (this.done) return;
        if (usage && (usage.input || usage.output || usage.cost != null)) {
            this.tokens ??= { promptTokens: 0, completionTokens: 0, cachedTokens: 0, cacheWriteTokens: 0, costUsd: null };
            this.tokens.promptTokens += usage.input || 0;
            this.tokens.completionTokens += usage.output || 0;
            this.tokens.cachedTokens += usage.cached || 0;
            this.tokens.cacheWriteTokens += usage.written || 0;
            if (usage.cost != null) this.tokens.costUsd = (this.tokens.costUsd ?? 0) + usage.cost;
        }
        if (!response || typeof response !== 'object') return;
        const served = response.model ?? response.modelVersion;
        if (typeof served === 'string') this.servedModel = nameOf(served);
        const message = response.choices?.[0]?.message;
        const reason = response.choices?.[0]?.finish_reason ?? response.stop_reason ?? response.candidates?.[0]?.finishReason ?? response.done_reason;
        if (typeof reason === 'string') this.finishReason = reason;
        // Where each API keeps the model's thinking, when it gives it.
        const thinking = message?.reasoning_content ?? message?.reasoning ?? response.message?.thinking ??
            (Array.isArray(response.content) ? response.content.filter(block => block.type === 'thinking').map(block => block.thinking).join('\n') : null) ??
            null;
        const thoughts = response.candidates?.[0]?.content?.parts?.filter(part => part.thought && part.text).map(part => part.text).join('\n');
        if (typeof thinking === 'string' && thinking) this.reasoning = thinking;
        else if (thoughts) this.reasoning = thoughts;
    }

    finish(status, reply, error = null) {
        if (this.done) return;
        this.done = true;
        const traces = this.traces, recorder = traces.recorder;
        traces.safely(() => {
            const ended = traces.now();
            const provider = this.model?.constructor?.prefix ?? null;
            const host = hostOf(this.model);
            recorder.endpoint({ role: this.role, provider, model: this.modelName, host,
                ...trainingUseOf({ provider, model: this.modelName, host }, traces.rules) });
            // A provider can answer with another model than the one asked for (a router's fallback). The one
            // that wrote the reply is the one whose terms count, so it is an endpoint of the run too.
            if (this.servedModel && this.servedModel !== this.modelName)
                recorder.endpoint({ role: this.role, provider, model: this.servedModel, host, served: true,
                    ...trainingUseOf({ provider, model: this.servedModel, host }, traces.rules) });

            // The fresh block is the conversation's last turn as sent. It is stored apart from the conversation,
            // so that one run's requests can be put back together with another prompt layout.
            const history = this.history ?? traces.stored(this.given);
            const messages = this.hasFresh ? history.slice(0, -1) : history;
            const freshTurn = this.hasFresh ? history[history.length - 1] : null;
            const template = this.templateKey && typeof traces.agent?.prompter?.profile?.[this.templateKey] === 'string'
                ? { key: this.templateKey, hash: recorder.blob(traces.agent.prompter.profile[this.templateKey], 'txt') } : null;

            // A request that says what the role's previous one said is that one sent again.
            const request = JSON.stringify([this.system, messages]);
            const previous = traces.lastRequest.get(this.role);
            const retryOf = previous?.request === request ? previous.callId : null;
            traces.lastRequest.set(this.role, { request, callId: this.id });

            const record = {
                callId: this.id, ts: this.startedAt, latencyMs: ended - (this.sentAt ?? this.startedAt),
                role: this.role, kind: this.kind, provider, model: this.modelName,
                ...(this.servedModel && this.servedModel !== this.modelName ? { servedModel: this.servedModel } : {}),
                params: this.params ?? {},
                ...(template ? { template } : {}),
                system: recorder.blob(this.system || '', 'txt'),
                ...(this.tools?.length ? { tools: recorder.blob(this.tools) } : {}),
                messages,
                ...(freshTurn ? { fresh: { text: freshTurn.content, ...(this.freshParts ? { parts: this.freshParts } : {}) } } : {}),
                ...(this.responseFormat ? { responseFormat: this.responseFormat } : {}),
                ...(Buffer.isBuffer(this.image) ? { image: traces.includeImages ? recorder.blob(this.image, imageExt(this.image)) : null } : {}),
                ...(reply ? { reply: { ...reply, ...(this.reasoning ? { reasoning: this.reasoning } : {}),
                    ...(this.finishReason ? { finishReason: this.finishReason } : {}) } } : {}),
                ...(this.tokens ? { usage: this.tokens } : {}),
                status, ...(error ? { error } : {}),
                ...(retryOf ? { retryOf } : {}),
                ...(this.ctx ? { ctx: this.ctx } : {}),
                ...(this.state ? { state: this.state } : {}),
                seq: { before: this.seqBefore, after: recorder.seq },
            };
            recorder.call(record);

            if (status !== 'ok') return;
            traces.lastCall.set(this.role, this.id);
            // An id used again (some providers number their calls from nothing each reply) is the newest again.
            for (const call of reply.toolCalls) { traces.toolCalls.delete(call.id); traces.toolCalls.set(call.id, this.id); }
            while (traces.toolCalls.size > TOOL_CALLS_KEPT) traces.toolCalls.delete(traces.toolCalls.keys().next().value);
        });
    }
}
