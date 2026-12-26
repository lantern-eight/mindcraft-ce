// SPDX-License-Identifier: CC0-1.0
// What the agent system does about a death: once the bot is back in the world, whoever was working is told what
// happened and what it cut short, and decides what comes next. Deaths that follow close on each other are told together.
import { nameAtStart } from '../../utils/names.js';

const SETTLE_MS = 5000; // how long the bot has to stay alive before it is asked what to do
const LONGEST_WAIT_MS = 15000; // from the first respawn, however often it dies meanwhile
const NOTES_KEPT = 5;
const SAME_DEATH_MS = 5000; // how long before a death what the server says can be of it

export class Deaths {
    /** @param {(what: {notes: string[], times: number, cut: object|null}) => void} tell - called once per run of deaths */
    constructor(tell, { now = Date.now } = {}) {
        this.tell = tell;
        this.now = now;
        this.forget();
    }

    /** Drops what is waiting to be told. */
    forget() {
        clearTimeout(this.timer);
        this.timer = null;
        this.notes = [];
        this.notedAt = null;
        this.times = 0;
        this.cut = null;
        this.alive = true;
        this.backSince = null;
    }

    /** The bot has died. `cut` is the work that was in hand, or null: of several, the last is what is told. */
    died(cut) {
        clearTimeout(this.timer);
        this.timer = null;
        if (!this.times && this.now() - this.notedAt > SAME_DEATH_MS) this.notes = []; // of one before it, told already
        this.alive = false;
        this.times++;
        this.cut = cut ?? this.cut;
    }

    /** What the server said of the death. It can come before the respawn or after it, or never: a server can keep deaths quiet. */
    note(text) {
        this.notes = [...(this.times ? this.notes : []), text].slice(-NOTES_KEPT);
        this.notedAt = this.now();
        this.schedule();
    }

    /** The bot has spawned. */
    respawned() {
        if (this.alive) return;
        this.alive = true;
        this.backSince ??= this.now();
        this.schedule();
    }

    schedule() {
        if (!this.alive || !this.times || this.timer) return;
        const wait = Math.max(0, Math.min(SETTLE_MS, this.backSince + LONGEST_WAIT_MS - this.now()));
        this.timer = setTimeout(() => {
            const { notes, times, cut } = this;
            this.forget();
            this.tell({ notes, times, cut });
        }, wait);
        this.timer.unref?.();
    }
}

const LOOK = 'What you carried was dropped where you died, unless this world keeps it. Look at your health, what you have now and the time of day.';

/** What the server said of the bot's own death, or null when a message (`messagestr`'s text and data) is of something else. */
export function ownDeath(agent, text, message) {
    if (!message?.translate?.startsWith?.('death')) return null;
    return nameAtStart(text, [agent.name, ...Object.keys(agent.bot?.players ?? {})]) === agent.name ? text : null;
}

/** A run of deaths in words, for whoever decides what comes next. `advice` says what to do about it, or is null. */
export function deathNews({ notes, times, cut }, advice = null) {
    return [
        `You died${times > 1 ? ` ${times} times in a row` : ''}, and are back${notes.length ? ':' : '.'}`,
        ...notes.map(note => `- ${note}`),
        cut?.objective ? `The job it cut short: ${cut.objective}` : null,
        cut?.cut ? `The job that waited for that one: ${cut.cut}` : null,
        advice || LOOK,
        'Decide what comes next.',
    ].filter(Boolean).join('\n');
}
