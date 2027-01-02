// Separate from sendRequest: develop's text, vision and embedding contracts stay intact.
import { randomUUID } from 'node:crypto';
import { isRoutedClaude, markChatForCache, markForCache } from './prompt_cache.js';
import { defaultClaudeMaxTokens } from './claude_limits.js';
import { readFile, stat } from 'node:fs/promises';
import { parseBuildingSnapshot, buildingSnapshotSummary } from '../agent/building_inspections.js';
import { chatParams, extractQwenFinalAnswer } from './gpt_utils.js';
import { readResponse, responsesRequest } from './openai_responses.js';
import { cutOffReply, emptyReply, refusal, reportedError, unreadableCall } from './bad_reply.js';
import { withoutThinking } from './thinking.js';
import { takeArgumentsApart } from './argument_tags.js';

const defaults = {
    openai: 'gpt-5.4-mini', anthropic: 'claude-sonnet-4-6', google: 'gemini-3.5-flash',
    groq: 'openai/gpt-oss-120b', cerebras: 'gpt-oss-120b', ollama: 'sweaterdog/andy-4:micro-q8_0',
    ollama_cloud: 'gpt-oss:120b', andy: 'auto', mistral: 'mistral-large-latest', lmstudio: 'andy-4.1',
    deepseek: 'deepseek-flash', qwen: 'qwen-plus', xai: 'grok-4.1-fast-non-reasoning', mercury: 'mercury-coder-small',
    novita: 'meta-llama/llama-4-scout-17b-16e-instruct', vllm: 'deepseek-ai/DeepSeek-R1-Distill-Qwen-32B',
};

// A tool call's arguments as an object. Providers write them as JSON text or hand them over parsed, and some leave
// them blank for a tool that takes none.
function readArguments(name, given) {
    let read = given ?? {};
    if (typeof read === 'string') {
        try { read = read.trim() ? JSON.parse(read) : {}; }
        catch (error) { throw unreadableCall(`the arguments of ${name} were not valid JSON (${error.message})`); }
    }
    if (!read || typeof read !== 'object' || Array.isArray(read)) throw unreadableCall(`the arguments of ${name} were not a JSON object`);
    return read;
}

/**
 * A reply as [text, tool calls]. One that can't be used throws a BadReply (bad_reply.js).
 * @param {object} [options]
 * @param {boolean} [options.maySayNothing] - a lone tab is an answer: that there is nothing to say (conversing.xml)
 * @param {string} [options.raw] - the text as the model wrote it, where `text` was already cut to its answer
 */
export function normalizeToolResponse(text, calls = [], { maySayNothing = false, raw = text } = {}) {
    if (text != null && typeof text !== 'string') throw new Error('Provider returned non-text completion content');
    // OpenAI-compatible providers may send "tool_calls": null for a plain text answer.
    calls ??= [];
    if (!Array.isArray(calls)) throw new Error('Provider returned an invalid tool call list');
    const normalized = calls.map(call => {
        const name = call.name || call.function?.name;
        if (typeof name !== 'string' || !name.trim()) throw unreadableCall('a tool call had no name');
        return { ...call, id: call.id || randomUUID(), name, arguments: readArguments(name, call.arguments ?? call.function?.arguments ?? call.args) };
    });
    const ids = new Set();
    for (const call of normalized) {
        if (typeof call.id !== 'string') throw unreadableCall(`the ID of ${call.name} was not text`);
        if (ids.has(call.id)) throw unreadableCall('two tool calls had the same ID');
        ids.add(call.id);
    }
    // A model that only thought has not answered.
    if (!normalized.length && !withoutThinking(text ?? '').trim()) {
        if (maySayNothing && /\t\s*$/.test(raw ?? '')) return ['', []];
        throw emptyReply();
    }
    return [text || '', normalized];
}

/**
 * The turn to keep of a model's reply, as OpenAI's API writes it.
 * @param {string} text
 * @param {object[]} calls - `provider_content` on the first is the whole reply in its provider's own form,
 *   `{ from, content }`: it goes back to that provider, and to no other
 * @param {string} [reasoning] - what the model thought first, when its provider wants that back (sendToolRequest)
 */
export function toolCallMessage(text, calls, reasoning = null) {
    const message = { role: 'assistant', content: text || '' };
    if (calls.length) message.tool_calls = calls.map(call => ({
        id: call.id, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.arguments) },
    }));
    if (calls[0]?.provider_content) message.provider_content = calls[0].provider_content;
    if (reasoning != null) message.reasoning_content = reasoning;
    return message;
}

// Claude and Gemini take a single system prompt, so a system note from the conversation (a tool result kept
// in the history, a death, a mode change) goes where it happened, as a user turn marked SYSTEM, the way
// strictFormat sends it on the text path. Gluing every such note onto the system prompt put them out of time
// order and changed the system prompt on every conversation, so nothing after it could be reused from a
// provider's prompt cache.
function systemNoteInPlace(turn) {
    return turn.role === 'system' ? { role: 'user', content: `SYSTEM: ${turn.content}` } : turn;
}

function schemaInstructions(system, format) {
    return format ? `${system || ''}\nRespond with JSON matching this schema:\n${JSON.stringify(format.json_schema?.schema || format)}` : system;
}

export function supportsNativeTools(provider) {
    return Boolean(provider.anthropic || provider.genAI || provider.openai?.chat?.completions || provider.groq?.chat?.completions ||
        provider.vllm?.chat?.completions || provider.client?.chat?.completions || provider.huggingface?.chatCompletion ||
        ['ollama','ollama_cloud','andy'].includes(provider.constructor.prefix) || typeof provider.sendToolRequest === 'function');
}

export function supportsToolImages(provider) {
    if (provider?.constructor?.prefix !== 'qwen') return false;
    return provider.capabilities?.tool_image_input === true;
}

// Which providers send their own form of a turn, with what the model thought signed or sealed, and want it back as it was.
function ownForm(provider) {
    if (provider.anthropic) return 'claude';
    if (provider.genAI) return 'gemini';
    return provider.usesResponses ? 'openai' : null;
}

// A turn as this provider can read it. A conversation can hold turns that another provider's model wrote (a model changed
// while the bot plays, a fallback, or the one for check-ins: `model_selection`): those go as their text and tool calls
// alone. Another model of the same provider is sent the turn as it was, and the provider leaves out what it can't use.
function readableBy(provider, turn, nativeVision) {
    const { from, content } = turn.provider_content ?? {};
    if (content && from === ownForm(provider)) turn.provider_content = content;
    else delete turn.provider_content;
    const takesThoughts = nativeVision || ['deepseek', 'qwen'].includes(provider.constructor.prefix);
    if (ownForm(provider) || !takesThoughts) delete turn.reasoning_content;
    return turn;
}

// DeepSeek, thinking, refuses a request with tools whose assistant turns don't all say what it thought there.
const wantsThoughts = (provider, params) => provider.constructor.prefix === 'deepseek' && params.thinking?.type !== 'disabled';

// OpenAI's newer models take tools on chat completions only with their reasoning off, and refuse the request otherwise,
// also when it says nothing of reasoning. On OpenAI's own API they are asked elsewhere (openai_responses.js), but others
// that offer them, such as Azure, have only this. Which models do is theirs to say: once one has, it is asked that way
// whenever it is offered tools.
const refusesToolsWhileReasoning = error => error?.status === 400 && /function tools/i.test(error.message) && /reasoning_effort/.test(error.message);

async function createWithTools(provider, pack, create) {
    const withoutReasoning = { ...pack, reasoning_effort: 'none' };
    if (pack.tools && provider.toolsWithoutReasoning) return await create(withoutReasoning);
    try {
        return await create(pack);
    } catch (refused) {
        if (!pack.tools || !refusesToolsWhileReasoning(refused)) throw refused;
        const response = await create(withoutReasoning).catch(error => {
            // A model that can't stop reasoning takes no tools here at all. Its first answer says what to do about it.
            throw error?.status === 400 ? refused : error;
        });
        provider.toolsWithoutReasoning = true;
        console.warn(`${pack.model} takes tools on chat completions only with its reasoning off, so it is asked without reasoning.`);
        return response;
    }
}

// Old saved system messages are historical: never reload their full grid into a new task.
// summaries also shortens detail:'summary' results, for what is kept after the loop.
export function compactBuildingInspections(history, limit = 2, {summaries = false} = {}) {
    if (!Number.isSafeInteger(limit) || limit < 0 || limit > 20) limit = 2;
    let retained = 0;
    for (const turn of [...history].reverse()) {
        const prefix = turn.role === 'system' && typeof turn.content === 'string' && turn.content.startsWith('inspectBuilding: ') ? 'inspectBuilding: ' : '';
        if (!(turn.role === 'tool' && turn.name === 'inspectBuilding') && !prefix) continue;
        if (typeof turn.content !== 'string') continue;
        const snapshot = parseBuildingSnapshot(turn.content.slice(prefix.length), {summaries});
        if (!snapshot) continue;
        if (!prefix && snapshot.layers && retained++ < limit) continue;
        turn.content = prefix + buildingSnapshotSummary(snapshot);
    }
    return history;
}

/**
 * Sends a native tool request: the conversation made ready (prepareToolTurns), then sent (sendPreparedToolRequest).
 * @returns {Promise<[string, object[], string?]>} the reply's text, raw, its tool calls, and what the model thought
 *   first when the provider wants that back with the turn (toolCallMessage)
 */
export async function sendToolRequest(provider, turns, systemMessage, tools = [], responseFormat = null, {signal, role, nativeVision = false, buildingTools = false, maxContextImages = 4, maxContextBuildingInspections = 2} = {}) {
    const prepared = await prepareToolTurns(provider, turns, {nativeVision, buildingTools, maxContextImages, maxContextBuildingInspections});
    return await sendPreparedToolRequest(provider, prepared, systemMessage, tools, responseFormat, {signal, role, nativeVision});
}

/**
 * The conversation of a native tool request as the model is given it, before it is reshaped for one provider's
 * API: a copy of `turns` with the older building inspections shortened, and pictures attached or dropped. This is
 * the one place a provider-neutral record of what the model really gets exists, so the prompter hands it to
 * whoever watches the call (MODEL_CALL, points.js) as `prepared`.
 * @returns {Promise<{model: string, params: object, history: object[]}>} the model's name as sent, the sampling
 *   settings as sent, and the conversation
 */
export async function prepareToolTurns(provider, turns, {nativeVision = false, buildingTools = false, maxContextImages = 4, maxContextBuildingInspections = 2} = {}) {
    const model = provider.model_name || defaults[provider.constructor.prefix];
    if (!model) throw new Error('Select an explicit model for native tool calling');
    const params = ['openai', 'azure'].includes(provider.constructor.prefix) && !provider.usesResponses ? chatParams(provider.params) : { ...(provider.params || {}) };
    // The experimental path owns its tools, structured messages and non-streaming response.
    for (const key of ['tools', 'tool_choice', 'messages', 'stream', 'response_format', 'stop']) delete params[key];
    const history = structuredClone(turns).map(turn => readableBy(provider, turn, nativeVision));
    if (buildingTools) compactBuildingInspections(history, maxContextBuildingInspections);
    // Only the explicitly configured Qwen tool-image format is supported. References
    // remain on the in-memory history; base64 exists only in this request copy.
    let remaining = maxContextImages;
    let bytesRemaining = 8 * 1024 * 1024;
    for (const turn of nativeVision ? [...history].reverse() : []) {
        const attachments = turn.attachments || [];
        delete turn.attachments;
        if (!attachments.length) continue;
        if (!supportsToolImages(provider)) {
            turn.content += '\n[Image not sent: this model has no configured native tool-image capability.]';
            continue;
        }
        const parts = [{type:'text', text:turn.content}];
        for (const attachment of attachments.slice().reverse()) {
            if (!remaining) { parts[0].text += '\n[Older image omitted from context.]'; continue; }
            try {
                if (attachment.type !== 'image' || !['image/jpeg','image/png'].includes(attachment.mimeType) || typeof attachment.path !== 'string') throw new Error('invalid image reference');
                const info = await stat(attachment.path);
                if (!info.isFile() || info.size > bytesRemaining) throw new Error('image exceeds payload limit');
                const data = await readFile(attachment.path);
                if (data.length > bytesRemaining) throw new Error('image exceeds payload limit');
                parts.push({type:'image_url',image_url:{url:`data:${attachment.mimeType};base64,${data.toString('base64')}`}});
                bytesRemaining -= data.length; remaining--;
            } catch { parts[0].text += '\n[Image unavailable or exceeds payload limit.]'; }
        }
        turn.content = parts.length > 1 ? parts : parts[0].text;
    }
    return { model, params, history };
}

/**
 * Sends a conversation made ready by prepareToolTurns to its provider, in that provider's shape.
 * @returns {Promise<[string, object[], string?]>} as sendToolRequest
 */
export async function sendPreparedToolRequest(provider, { model, params, history }, systemMessage, tools = [], responseFormat = null, {signal, role, nativeVision = false} = {}) {
    const apart = (name, args) => takeArgumentsApart(args, tools.find(tool => tool.function.name === name)?.function.parameters);
    const read = (text, calls, raw = text) => {
        const [said, made] = normalizeToolResponse(text, calls, { maySayNothing: role === 'conversation', raw });
        return [said, made.map(call => ({ ...call, arguments: apart(call.name, call.arguments) }))];
    };
    const own = content => ({ provider_content: { from: ownForm(provider), content } });
    if (provider.anthropic) {
        const messages = history.map(systemNoteInPlace).map(turn => {
            if (turn.role === 'tool') return { role: 'user', content: [{ type: 'tool_result', tool_use_id: turn.tool_call_id, content: turn.content }] };
            if (turn.provider_content) return { role: 'assistant', content: turn.provider_content };
            if (turn.tool_calls) return { role: 'assistant', content: [
                ...(turn.content ? [{ type: 'text', text: turn.content }] : []),
                ...turn.tool_calls.map(call => ({ type: 'tool_use', id: call.id, name: call.function.name, input: JSON.parse(call.function.arguments) })),
            ] };
            return turn;
        });
        if (!messages.length || messages[0].role !== 'user') messages.unshift({ role: 'user', content: '_' });
        // Claude 4.6 and later reject a request that ends on an assistant turn (a prefill).
        const closed = messages[messages.length - 1].role === 'assistant';
        if (closed) messages.push({ role: 'user', content: '_' });
        // Without a thinking budget, newer models still think by default and that thinking counts toward
        // max_tokens: 4,096 ended long turns as "truncated". Older models cap output lower, so the
        // default is model-aware (see claude_limits.js).
        const body = {
            ...params, model, max_tokens: params.max_tokens || defaultClaudeMaxTokens(model, params.thinking?.budget_tokens),
            system: schemaInstructions(systemMessage, responseFormat),
            messages, ...(tools.length ? { tools: tools.map(t => ({ name: t.function.name, description: t.function.description, input_schema: t.function.parameters })) } : {}),
        };
        // Cache markers (prompt_cache.js). The closing turn and the fresh block are sent once only.
        const response = await provider.anthropic.messages.create(markForCache(body, { uncachedTail: closed ? 1 : 0 }), {signal});
        if (response.stop_reason === 'max_tokens') throw cutOffReply();
        if (response.stop_reason === 'refusal')
            throw refusal(`Provider declined completion${response.stop_details?.category ? `: ${response.stop_details.category}` : ''}`);
        if (!Array.isArray(response.content)) throw new Error('Provider returned no completion');
        // Claude is shown its own turn again. With its calls as they were meant, since it writes the next ones after those.
        const content = response.content.map(c => (c.type === 'tool_use' ? { ...c, input: apart(c.name, c.input) } : c));
        return read(content.filter(c => c.type === 'text').map(c => c.text).join('\n'),
            content.filter(c => c.type === 'tool_use').map(c => ({ id: c.id, name: c.name, arguments: c.input, ...own(content) })));
    }
    if (provider.genAI) {
        // Gemini refuses a call of the current turn without its signature. One that another model made has none, and
        // says so with the words Google's documentation gives for it; of several calls, only the first carries it.
        const contents = history.map(systemNoteInPlace).map(turn => ({
            role: turn.role === 'assistant' ? 'model' : 'user',
            parts: turn.provider_content || (turn.role === 'tool'
                ? [{ functionResponse: { name: turn.name, response: { result: turn.content } } }]
                : [...(turn.content ? [{ text: turn.content }] : []), ...(turn.tool_calls || []).map((call, i) => ({
                    functionCall: { name: call.function.name, args: JSON.parse(call.function.arguments) }, ...(i ? {} : { thoughtSignature: 'skip_thought_signature_validator' }) }))]),
        }));
        const response = await provider.genAI.models.generateContent({ model, contents, config: {
            ...(provider.safetySettings ? { safetySettings: provider.safetySettings } : {}),
            ...params, abortSignal: signal,
            systemInstruction: schemaInstructions(systemMessage, responseFormat),
            ...(tools.length ? { tools: [{ functionDeclarations: tools.map(t => ({ name: t.function.name, description: t.function.description, parametersJsonSchema: t.function.parameters })) }] } : {}),
        } });
        const reason = response.candidates?.[0]?.finishReason;
        if (reason === 'MAX_TOKENS') throw cutOffReply();
        if (['MALFORMED_FUNCTION_CALL', 'UNEXPECTED_TOOL_CALL'].includes(reason))
            throw unreadableCall(response.candidates[0].finishMessage || 'a tool call was malformed, or named a tool that is not offered');
        if (response.promptFeedback?.blockReason || (reason && !['STOP','FINISH_REASON_UNSPECIFIED'].includes(reason)))
            throw refusal(`Provider blocked completion: ${response.promptFeedback?.blockReason || reason}`);
        return read(response.text, (response.functionCalls || []).map(call => ({ ...call, ...own(response.candidates?.[0]?.content?.parts) })));
    }
    if (provider.usesResponses) {
        const [text, calls, items] = readResponse(await provider.openai.responses.create(
            responsesRequest({ model, params, history }, systemMessage, tools, responseFormat), {signal}));
        return read(text, items ? calls.map(call => ({ ...call, ...own(items) })) : calls);
    }
    // A turn kept without its thinking (the bot's own history keeps a turn's text alone) says it was nothing.
    const thinks = wantsThoughts(provider, params);
    const turns = thinks ? history.map(turn => (turn.role === 'assistant' ? { reasoning_content: '', ...turn } : turn)) : history;
    // Claude behind OpenRouter takes a system note where it happened, and cache markers, as Claude itself does.
    const routedClaude = isRoutedClaude(provider);
    const messages = [...(systemMessage ? [{ role: 'system', content: systemMessage }] : []), ...(routedClaude ? turns.map(systemNoteInPlace) : turns)];
    let pack = { ...params, model, messages, stream: false, ...(tools.length ? { tools } : {}),
        ...(responseFormat ? { response_format: { ...responseFormat, json_schema: { ...responseFormat.json_schema, strict: false } } } : {}),
    };
    if (routedClaude && systemMessage) pack = markChatForCache(pack);
    if (provider.constructor.prefix === 'ollama' || provider.constructor.prefix === 'ollama_cloud') {
        const response = await provider.send(provider.chat_endpoint, { ...pack, messages: messages.map(turn => {
            if (!turn.tool_calls) return turn;
            return { ...turn, tool_calls: turn.tool_calls.map(call => ({ ...call, function: { ...call.function, arguments: JSON.parse(call.function.arguments) } })) };
        }), ...(responseFormat ? { format: responseFormat.json_schema.schema } : {}) }, {signal});
        if (!response.message) throw new Error(`Provider returned no completion${response.error ? `: ${response.error}` : ''}`);
        if (response.done_reason === 'length') throw cutOffReply();
        return read(response.message.content, response.message.tool_calls);
    }
    let response;
    const client = provider.openai || provider.groq || provider.vllm || provider.client;
    if (client?.chat?.completions?.create) response = await createWithTools(provider, pack, request => client.chat.completions.create(request, {signal}));
    else if (provider.constructor.prefix === 'andy') response = await provider.send(provider.chat_endpoint, pack, {signal});
    else if (provider.huggingface?.chatCompletion) response = await provider.huggingface.chatCompletion(pack, {signal});
    else if (typeof provider.sendToolRequest === 'function') {
        const [text,calls] = await provider.sendToolRequest(history, systemMessage, tools, responseFormat, {signal,role});
        return read(text,calls);
    }
    else throw new Error(`Native tool calling is not supported for provider '${provider.constructor.prefix}'. Disable use_function_calling or select a supported provider.`);
    const failed = reportedError(response);
    if (failed) throw failed;
    const choice = response.choices?.[0];
    if (!choice?.message) throw new Error('Provider returned no completion');
    if (choice.finish_reason === 'length') throw cutOffReply();
    if (choice.message.refusal) throw refusal(`Provider declined completion: ${choice.message.refusal}`);
    if (choice.finish_reason === 'content_filter') throw refusal('Provider blocked completion: content_filter');
    // Qwen can leave its reasoning in <think> tags inside the content. Those tags are not an answer and
    // must not reach the command parser, so the content is reduced to the final answer first. The separate
    // reasoning_content field comes back beside the reply where the provider needs it with the turn. It is never
    // shown to the user or parsed as a command.
    const content = provider.constructor.prefix === 'qwen'
        ? extractQwenFinalAnswer(choice.message)
        : choice.message.content;
    const normalized = read(content, choice.message.tool_calls, choice.message.content);
    const reasoning = choice.message.reasoning_content;
    return reasoning != null && (thinks || (nativeVision && normalized[1].length)) ? [...normalized, reasoning] : normalized;
}
