// SPDX-License-Identifier: CC0-1.0
// A test agent's message handling, made of the same points as the agent's own (src/agent/turn/message.js):
// a message is offered to the modules (MESSAGE), and the agent's turn at it runs under TURN.
import { offerMessage, takeTurn } from '../../src/agent/turn/message.js';

/**
 * A `handleMessage` for a test's agent, as the agent's own is: the message is offered to the modules, and when
 * none takes it, `own(source, message, ...rest)` answers it as the agent's turn. A method: `this` is the agent.
 * What is not words (a live scene's function, run as if `source` had asked for it) is a turn, and not offered.
 * @param {Function} [own] - the agent's answer; "model" by default
 */
export function handling(own = async () => 'model') {
    const turn = (...args) => own(...args);
    return async function (source, message, ...rest) {
        if (typeof message === 'string' && await offerMessage(this, source, message)) return true;
        return takeTurn(this, turn, source, message, ...rest);
    };
}

/**
 * The agent's turn alone, as `answerMessage` and `runUserCommand` take it: `own(source, ...rest)` run for
 * `source`, while the modules can tell who it is for. A method: `this` is the agent.
 * @param {Function} own
 */
export function turnOf(own) {
    const turn = (...args) => own(...args);
    return function (source, ...rest) { return takeTurn(this, turn, source, ...rest); };
}
