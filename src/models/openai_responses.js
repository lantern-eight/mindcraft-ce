// SPDX-License-Identifier: CC0-1.0
// Native tools on OpenAI's own API. They go through its responses endpoint, the one where all of its models take tools
// and reason too: from GPT-5.4 on, chat completions takes tools only from a model that doesn't reason.
import { responsesParams } from './gpt_utils.js';
import { cutOffReply, refusal } from './bad_reply.js';

/** Whether an address is OpenAI's own. A server that speaks its API seldom has more than chat completions. */
export function isOpenAI(url) {
    try { return !url || /^([a-z]+\.)?api\.openai\.com$/.test(new URL(url).hostname); } catch { return false; }
}

/** Whether what a turn kept of its model's own (`provider_content`) came from here. Claude's blocks have types too. */
export const isResponsesContent = own => Array.isArray(own) && own.some(item => item?.type === 'function_call');

// A turn of the conversation, as items of a request's input.
function itemsOf(turn) {
    if (turn.role === 'tool') return [{ type: 'function_call_output', call_id: turn.tool_call_id, output: turn.content }];
    // The model's own items, what it thought among them, let it go on from there after a tool's result.
    if (turn.provider_content) return turn.provider_content;
    return [
        ...(turn.content || !turn.tool_calls ? [{ role: turn.role, content: turn.content }] : []),
        ...(turn.tool_calls ?? []).map(call => ({ type: 'function_call', call_id: call.id, name: call.function.name, arguments: call.function.arguments })),
    ];
}

/** The request for a conversation made ready by prepareToolTurns (_tool_request.js). */
export function responsesRequest({ model, params, history }, systemMessage, tools = [], responseFormat = null) {
    const { text, ...rest } = responsesParams(params);
    const format = responseFormat && { type: 'json_schema', name: responseFormat.json_schema.name, schema: responseFormat.json_schema.schema, strict: false };
    return {
        // Nothing is kept there from one request to the next, so what the model thought comes along, encrypted. Only tool
        // calls send it back, and without tools a model that doesn't reason (gpt-4o-mini) refuses to be asked for it.
        store: false, ...(tools.length ? { include: ['reasoning.encrypted_content'] } : {}),
        ...rest, model, ...(systemMessage ? { instructions: systemMessage } : {}), input: history.flatMap(itemsOf),
        ...(text || format ? { text: { ...text, ...(format ? { format } : {}) } } : {}),
        // Left out, `strict` would be true, and every tool's optional arguments required.
        ...(tools.length ? { tools: tools.map(({ function: { name, description, parameters } }) => ({ type: 'function', name, description, parameters, strict: false })) } : {}),
    };
}

/** A response as its text and its tool calls. One that can't be used throws. */
export function readResponse(response) {
    const { output, status, incomplete_details: incomplete, error } = response ?? {};
    if (error || status === 'failed') throw new Error(`Provider returned no completion: ${error?.message ?? status}`);
    if (!Array.isArray(output)) throw new Error('Provider returned no completion');
    if (incomplete?.reason === 'max_output_tokens') throw cutOffReply();
    if (incomplete) throw refusal(`Provider blocked completion: ${incomplete.reason}`);
    const parts = output.filter(item => item.type === 'message').flatMap(item => item.content);
    const declined = parts.find(part => part.type === 'refusal');
    if (declined) throw refusal(`Provider declined completion: ${declined.refusal}`);
    // A thought that came without its content can't be sent back, and then the turn goes back as plain text and calls.
    const own = output.every(item => item.type !== 'reasoning' || item.encrypted_content) ? { provider_content: output } : {};
    return [parts.filter(part => part.type === 'output_text').map(part => part.text).join('\n'),
        output.filter(item => item.type === 'function_call').map(call => ({ id: call.call_id, name: call.name, arguments: call.arguments, ...own }))];
}
