// SPDX-License-Identifier: CC0-1.0
// What a helper has been told to do by its lead. Each order is a goal of the helper's (`goal.order`: when it was given), so what
// keeps its goals going carries the order too: its Brain reads it with every request and is asked about it while nothing is under
// way. It is a goal the lead asked for (`asker`), in the words each job for it carries (`asked_for`, a job's `asked`), and by
// those a job is told to be for it. It ends as any goal does, done or removed, and either way the lead is told.
import { saidBy } from '../agents/job_limits.js';
import { soundsLikeAnOrder } from '../quick_actions/orders.js';

const LONGEST = 160, LONGEST_WHY = 160, PRIORITY = 2; // as what a player asks for on the project list
const TOLD = 3; // orders in what the lead reads, the latest

/** Whether a line of chat is an order, in any of its sentences. Told with the tool, the lead says so itself. */
export const isOrder = (text, name) => soundsLikeAnOrder(text.replace(/(?<=[.!?])\s+/g, '\n'), name);

/** An order without the name of whom it is for: "Tess, get 3 wool" is "get 3 wool". */
function plainOrder(text, name) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return text.trim().replace(new RegExp(`^(?:hey |ok |okay )?${escaped}\\s*[,:!.]*\\s+`, 'i'), '').slice(0, LONGEST);
}

/**
 * @param {object} ctx - the module's context
 * @param {{lead: string, report: (text: string) => void}} options - `report`: tells the lead something
 */
export function keepOrders(ctx, { lead, report }) {
    const { agent, bot } = ctx;
    const system = agent.agentSystem, { goals } = system.brain;
    let ended = null;   // the order that ended last: { text, at, state, since, why }
    let quiet = false; // no order that ends now is told of

    const open = () => goals.listGoals().filter(goal => goal.order && goal.status !== 'completed');
    /** The open order that was given in these words, `{ who, text }`. */
    const orderOf = said => (said?.who === lead ? open().findLast(goal => goal.asked_for === said.text) : undefined);
    const whyNot = order => {
        const { lastDirective: last } = system;
        const why = last?.outcome === 'blocked' && last.startedAt >= order.at ? last.result?.reason ?? last.result?.chat_response ?? last.error : null;
        return why ? String(why).replace(/\s+/g, ' ').slice(0, LONGEST_WHY) : null;
    };

    ctx.listen(system.events, 'goal', ({ op, name, verified }) => {
        if (quiet || !['complete', 'remove'].includes(op) || verified === false) return;
        const goal = goals.listGoals().findLast(({ id, name: known, order }) => order && (known === name || id === name));
        if (!goal || goal.order.ended) return;
        goal.order.ended = true; // a name can be completed twice
        const why = op === 'remove' ? whyNot(goal.order) : null;
        ended = { text: goal.name, at: goal.order.at, state: op === 'complete' ? 'done' : 'given up', since: Date.now(), why };
        report(op === 'complete' ? `Done: ${goal.name}` : `Not done, and given up: ${goal.name}${why ? `. ${why}` : ''}`);
    });
    // A short order is carried out in the reply to it, and when that goes well nobody asks the Brain again. It is done once
    // nothing more comes of that reply: another job can be behind the steps, or still be about to be given.
    function endShort() {
        const { currentDirective: now, lastDirective: last, said } = system;
        if (!last?.steps || last.own || last.outcome !== 'done') return;
        const goal = orderOf(last.asked);
        if (!goal || last.startedAt < goal.order.at || [said, now?.asked, last.next?.asked].some(asked => orderOf(asked) === goal)) return;
        if (last.goesOn) end(goal, 'begun', () => goals.complete(goal.id, bot)); // a follow has no end to tell of
        else goals.complete(goal.id, bot);
    }
    ctx.listen(system.events, 'directive', ({ current }) => { if (!current) endShort(); });
    /** Takes an order off its goals without a word to the lead. */
    function end(goal, state, off) {
        quiet = true;
        try { off(); } finally { quiet = false; }
        goal.order.ended = true;
        ended = { text: goal.name, at: goal.order.at, state, since: Date.now(), why: null };
    }

    return {
        /**
         * Its lead tells it something: an order becomes a goal, and a stop takes back those there are.
         * @param {string} text
         * @param {boolean} ordered - whether it is an order
         * @param {() => Promise<any>} answer - has its Brain answer
         */
        async heard(text, ordered, answer) {
            if (system.isPlainStop(text)) {
                for (const goal of open()) end(goal, 'stopped', () => goals.removeGoal(goal.id));
                return await answer();
            }
            if (!ordered) return await answer();
            const goal = goals.addGoal(plainOrder(text, agent.name), `An order of ${lead}'s.`, PRIORITY);
            goal.order ??= { at: Date.now() };
            Object.assign(goal, { asker: lead, asked_for: saidBy(lead, text).text });
            try { return await answer(); } finally { endShort(); }
        },
        /** What its lead reads of its orders: those open, or else the last one. */
        told() {
            const now = open().slice(-TOLD).map(({ name, order, waiting_for: waits }) => ({ text: name, at: order.at, state: 'open', waits: waits ?? null }));
            return now.length ? now : ended ? [ended] : [];
        },
    };
}
