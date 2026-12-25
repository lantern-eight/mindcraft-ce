// SPDX-License-Identifier: CC0-1.0
// What the agent asks of models (docs/framework.md), as pipelines a module can stand in. Two add to what a model is
// told: its standing instructions, and how things stand now. The others stand round a request once it is decided: each
// one a model is sent, what the usage meter counts of each answer, and each typed decision. Those change nothing that
// is asked, and are for keeping a call's context (a recorder, say) while it is out.
import { definePipeline } from '../agent/framework/index.js';

/**
 * The standing instructions of a request: `(text, role)` answers the system prompt, with what a module adds to it.
 * Run by the prompter (`layoutRequest`) once the template is filled in. `role` is who asks: `brain`, `task`, `rp`,
 * `conversation` or `coding`.
 *
 * Providers keep the unchanged start of a request for the next one, so what is added here must read the same from
 * one request to the next. What changes goes in `SITUATION`.
 * - `character`: who the bot is. `notes`: what its owner wants it to know.
 */
export const INSTRUCTIONS = definePipeline({ name: 'instructions', about: 'The standing instructions of a model\'s request', bands: ['notes', 'character'], sync: true });

/**
 * How things stand as a request goes out: `(role)` answers lines of text, which are sent after the conversation with
 * the bot's stats and inventory, for this request alone, and never kept. A module puts its lines after those of
 * `next(role)`, and says nothing for a role that has no use for them. Run by the prompter for the native tool path.
 * - `facts`: what the bot can tell of itself and its place in the world. `memory`: what it keeps in mind.
 */
export const SITUATION = definePipeline({ name: 'situation', about: 'How things stand, told with a model\'s request', bands: ['memory', 'facts'], sync: true });

/**
 * One request to a model, from the moment it is put together to its answer. Run by `callModel`
 * (model_call.js) with `(request, send)`: the prompter's native tool requests (`requestTools`), and every plain
 * completion and picture request the usage meter sees (a model's `sendRequest` and `sendVisionRequest`, usage.js).
 * A request made inside another of the same model (a picture request that sends a plain one) is the outer's,
 * and is not run here again. It answers what the model answered, raw, with any `<think>` text still in it
 * (thinking.js): the text for a plain request; `[text, calls]` for a tool request, with what the model thought first
 * as a third where its provider wants that back (_tool_request.js).
 *
 * `request` is `{ role, kind, model, system, tools, responseFormat, messages, sent, fresh, prepared, image, signal }`:
 * - `role`: who asks (`brain`, `task`, `rp`, `conversation`, `coding`, `vision`, `summary`, `diary`, `classifier`, or
 *   `text` for none); `kind`: `tools` for the native tool path, `text` for a plain completion.
 * - `model`: the model object. `system`: the system prompt as sent. `tools`: the tool list offered, in order.
 *   `responseFormat`: the JSON schema asked for, or null.
 * - `messages`: the conversation before the fresh block; `sent`: with the fresh block after it (the same array
 *   when there is none); `fresh`: what each part of the fresh block read, by placeholder, or null.
 * - `prepared`: for a tool request, `{ history, params, model }`, the conversation as the provider is given it
 *   (old pictures dropped, building inspections shortened) before it is reshaped for one provider's API; null
 *   for a plain one.
 * - `image`: the picture of a picture request; `signal`: what the asker gives up on the request with. Each null
 *   when there is none.
 *
 * `send()` sends it. An interceptor passes both on as they are.
 * - `record`: what lasts while the call is out (a recorder's place for it, so that what the usage meter counts
 *   meanwhile reaches the call).
 */
export const MODEL_CALL = definePipeline({ name: 'model_call', about: 'A request sent to a model, until its answer', bands: ['record'] });

/**
 * What the usage meter counts of one provider answer: `(response, role, pricing, latencyMs)` answers
 * `{ input, output, cached, written, cost }` (usage.js, `UsageMeter.record`). The raw response is the only place
 * the token counts, the model a router really used and why the reply ended are given. It runs inside the
 * request it belongs to (MODEL_CALL, or DECISION), so a module that stands round that request can tell whose
 * answer it is. Typed decisions are counted here too.
 * - `count`: what an answer is counted as. What only watches observes.
 */
export const MODEL_USAGE = definePipeline({ name: 'model_usage', about: 'What the usage meter counts of a provider\'s answer', bands: ['count'], sync: true });

/**
 * One typed decision: a question with set answers, asked of the decision service (`agent.decisions.ask`,
 * src/agent/decisions.js). Run by `askDecision` (model_call.js) with `(purpose, state, questions, ask)`; `ask`
 * asks it, and an interceptor passes all four on as they are. It answers the answers, or null when the service
 * gave none (its `lastError` says why). Asked only while the service is on. The decision service is a model the
 * agent asks, metered by the same usage meter, so its point is here with the models'.
 * - `record`: what lasts while the question is out.
 */
export const DECISION = definePipeline({ name: 'decision', about: 'A typed decision asked of the decision service', bands: ['record'] });
