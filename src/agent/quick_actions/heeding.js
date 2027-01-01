// SPDX-License-Identifier: CC0-1.0
// A helper stops to listen. An order given while it works halts what it is doing at once, and the next call of its Task
// waits until the Brain has answered. The job itself is kept: when the answer leaves it be, it goes on from there, so
// taking small talk for an order costs a moment and never the job.
import { TOOL_CALL } from '../commands/points.js';
import { toolResult } from '../tool_result.js';
import { TURN } from '../turn/points.js';
import { originOf } from '../turn/origin.js';
import { soundsLikeAnOrder } from './orders.js';

const LOOK_MS = 250;
const GIVERS = new Set(['player', 'bot', 'admin']);

/** @param {object} ctx - the module's context */
export function heedOrders(ctx) {
    const { agent } = ctx;
    const system = agent.agentSystem;
    let listening = 0;       // orders the Brain is at work on
    let waiting = [];        // calls of the Task held up meanwhile: { stopped, go }
    const letGo = which => { const go = waiting.filter(which); waiting = waiting.filter(call => !go.includes(call)); for (const call of go) call.go(); };

    ctx.intercept(TURN, 'turn', async (next, source, message, ...rest) => {
        const heeds = typeof message === 'string' && !message.startsWith('!') && GIVERS.has(originOf(agent, source)) && soundsLikeAnOrder(message, agent.name);
        if (!heeds) return await next(source, message, ...rest);
        listening++;
        // A short order in hand is soon over, and could not be taken up where it was; a reflex keeps the bot alive.
        const job = system.currentDirective?.steps ? null : system.currentDirective;
        if (job && !system.ownIdea()) agent.actions.stop(`Stopped: ${source} spoke to you.`).catch(error => console.warn('Stopping to listen:', error.message));
        try {
            return await next(source, message, ...rest);
        } finally {
            listening--;
            if (!listening) {
                if (job && system.currentDirective === job)
                    system.queue.enqueue({ source: 'system', type: 'context', message: `${source} spoke to you, so what you were doing was halted for a moment. The job is still wanted: go on with it.` });
                letGo(() => true);
            }
        }
    });
    ctx.intercept(TOOL_CALL, 'review', async (next, call, how) => {
        if (listening && how.by === 'task') {
            await new Promise(go => { waiting.push({ stopped: how.stopped, go }); });
            if (how.stopped()) return toolResult('cancelled', 'The work was stopped before this call was carried out.', 'stopped');
        }
        return await next(call, how);
    });
    // A job that was stopped or replaced meanwhile has nothing left to wait for.
    ctx.every(LOOK_MS, () => letGo(call => call.stopped()));
    ctx.own(() => letGo(() => true));
}
