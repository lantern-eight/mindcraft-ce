// SPDX-License-Identifier: CC0-1.0
// What the bot says of its usage limits, as a module of the agent (docs/framework.md): a warning when most of one is used,
// one line when one is reached, and one when it can go on. A person who was not there to hear that it is paused is told
// when they speak to it. Shortly before one is reached it gets the bot somewhere safe (last_of_it.js). The limits themselves are the usage meter's (src/models/usage.js).
//
// It is always set up, since a limit can be set while the bot plays, and says nothing while there is none.
import { defineModule } from '../framework/index.js';
import { MESSAGE } from '../turn/points.js';
import { originOf } from '../turn/origin.js';
import { SITUATION } from '../../models/points.js';
import { SAFE_PLACE } from '../nights/points.js';
import { createLastOfIt } from './last_of_it.js';
import { BUDGET_VOICE } from './points.js';

const CHECK_MS = 1000;
// How much of a limit is used when the bot warns of it, and when it is so far down again that it may warn once more.
const WARN_SHARE = 0.8;
const WARN_AGAIN_SHARE = 0.5;

const SPAN = { usd_per_session: 'for this session', usd_per_day: 'for today', tokens_per_hour: 'for this hour' };

/** A stretch of time in words: "about 12 minutes". */
function inWords(ms) {
    const minutes = Math.max(1, Math.ceil(ms / 60000));
    return minutes < 90 ? `about ${minutes} minute${minutes === 1 ? '' : 's'}` : `about ${Math.round(minutes / 60)} hours`;
}

export class BudgetNotices {
    /**
     * @param {object} usage - the agent's usage meter
     * @param {(text: string) => void} say - says it in open chat
     * @param {() => string[]} listeners - who is there to hear it
     * @param {() => number} [now]
     */
    constructor(usage, say, listeners, now = Date.now) {
        Object.assign(this, { usage, say, listeners, now });
        this.warned = new Set();
        this.told = null; // while it is paused: who has been told
    }

    /** Says what has changed since the last look. */
    check() {
        if (!this.usage.available()) {
            if (this.told) return;
            this.told = new Set(this.listeners());
            this.say(this.pausedText());
            return;
        }
        if (this.told) {
            this.told = null;
            this.warned.clear();
            this.say("I'm under my usage limit again, so I can go on.");
            return;
        }
        for (const { name, share } of this.usage.limits()) {
            if (share < WARN_AGAIN_SHARE) this.warned.delete(name);
            if (share < WARN_SHARE || this.warned.has(name)) continue;
            this.warned.add(name);
            this.say(`I've used ${Math.min(99, Math.floor(share * 100))}% of my usage limit ${SPAN[name]}.`);
        }
    }

    /** Tells someone who speaks to it while it is paused, unless they have heard. */
    spokenTo(name) {
        this.check();
        if (!this.told || this.told.has(name)) return;
        try { this.usage.assertAvailable(); return; } catch { /* no answer will come */ }
        this.told.add(name);
        this.say(this.pausedText());
    }

    pausedText() {
        const { state, resumes_at, limits } = this.usage.snapshot();
        const until = resumes_at === null ? null : inWords(resumes_at - this.now());
        if (state === 'unmeasured') return `I can't tell how much my model uses, so I'm pausing to keep to my usage limit${until ? ` for ${until}` : ''}.`;
        const kept = this.usage.kept.size > 0 && limits.every(({ share }) => share < 1);
        const span = SPAN[limits.reduce((most, limit) => (limit.share > most.share ? limit : most)).name];
        if (kept) return `I've nearly used up my usage limit ${span}, so I'm getting somewhere safe and pausing ${until ? `for ${until}` : 'until I am restarted or the limit is raised'}.`;
        return `I've reached my usage limit ${span}, so I'm pausing ${until ? `for ${until}` : 'until I am restarted or the limit is raised'}.`;
    }
}

export default defineModule({
    name: 'usage_budget',
    about: 'Says once when a usage limit is near, reached and free again',
    setup(ctx) {
        const { agent } = ctx;
        if (!agent.prompter?.usage) return null;
        const notices = new BudgetNotices(agent.prompter.usage, text => { agent.openChat(text); },
            // The MindServer page shows what is said in open chat, so its user has heard it too.
            () => [...Object.keys(agent.bot.players ?? {}), 'ADMIN']);
        const { usage } = agent.prompter;
        const last = createLastOfIt({ usage, place: () => ctx.ask(SAFE_PLACE), free: () => agent.isIdle?.() !== false || Boolean(agent.agentSystem?.currentDirective) });
        ctx.intercept(SITUATION, 'facts', (next, role) => {
            const lines = next(role);
            if (role === 'task' || !last.keeps()) return lines;
            const { resumes_at } = usage.snapshot();
            return [...lines, `Your usage limit is nearly used up, so you have paused, somewhere safe: you can answer people, but no job starts ${resumes_at === null ? 'until you are restarted or the limit is raised' : `for ${inWords(resumes_at - Date.now())}`}. Tell whoever asks for one.`];
        });
        ctx.provide(BUDGET_VOICE, () => notices.check());
        ctx.observe(MESSAGE, ({ args: [source] }) => { if (originOf(agent, source) === 'player') notices.spokenTo(source); });
        ctx.at('spawn', life => life.every(CHECK_MS, () => { last.look(); notices.check(); }));
        return notices;
    },
});
