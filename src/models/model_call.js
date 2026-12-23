// SPDX-License-Identifier: CC0-1.0
// Runs the model points (points.js) for the code that owns each step: the prompter, the usage meter and the
// decision service.
import { run } from '../agent/framework/index.js';
import { DECISION, MODEL_CALL } from './points.js';

/** What a request is when every interceptor has passed it on: it is sent. One function, so its runner is kept. */
const SEND = (request, send) => send();

/**
 * Sends one request to a model through MODEL_CALL. With no kernel (a model used by itself) it is `send()`.
 * @param {object|null} agent - the agent asking
 * @param {object} request - what is asked (points.js, MODEL_CALL)
 * @param {() => Promise<any>} send - sends it, and answers what the model answered
 * @returns {Promise<any>}
 */
export function callModel(agent, request, send) {
    return run(agent, MODEL_CALL, SEND, request, send);
}

/** What a decision is when every interceptor has passed it on: it is asked. */
const ASK = (purpose, state, questions, ask) => ask(purpose, state, questions);

/**
 * Asks one typed decision through DECISION.
 * @param {object|null} agent
 * @param {(purpose: string, state: any, questions: object) => Promise<object|null>} ask - asks it
 * @returns {Promise<object|null>} the answers, or null when none came
 */
export function askDecision(agent, ask, purpose, state, questions) {
    return run(agent, DECISION, ASK, purpose, state, questions, ask);
}
