// SPDX-License-Identifier: CC0-1.0
// What the agent system does about a death: once the bot is back in the world, whoever was working is told of it and of
// what it cut short, and decides what comes next. Deaths that follow close on each other are told together.
import { nameAtStart } from '../../utils/names.js';

const SETTLE_MS = 5000; // how long the bot has to stay alive before it is asked what to do
const LONGEST_WAIT_MS = 15000; // from the first respawn, however often it dies meanwhile

export class Deaths {
    /** @param {(what: {times: number, cut: object|null}) => void} tell - called once per run of deaths */
    constructor(tell, { now = Date.now } = {}) {
        this.tell = tell;
        this.now = now;
        this.forget();
    }

    /** Drops what is waiting to be told. */
    forget() {
        clearTimeout(this.timer);
        this.timer = null;
        this.times = 0;
        this.cut = null;
        this.alive = true;
        this.backSince = null;
    }

    /** The bot has died. `cut` is the work that was in hand, or null: of several, the last is what is told. */
    died(cut) {
        clearTimeout(this.timer);
        this.timer = null;
        this.alive = false;
        this.times++;
        this.cut = cut ?? this.cut;
    }

    /** The bot has spawned, after a death or not: a change of dimension is a spawn too. */
    respawned() {
        if (this.alive) return;
        this.alive = true;
        this.backSince ??= this.now();
        const wait = Math.max(0, Math.min(SETTLE_MS, this.backSince + LONGEST_WAIT_MS - this.now()));
        this.timer = setTimeout(() => {
            const { times, cut } = this;
            this.forget();
            this.tell({ times, cut });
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

/**
 * A run of deaths in words, for whoever decides what comes next. Where and how the bot died is in the conversation
 * already, noted as it happened. `advice` says what to do about it, or is null.
 */
export function deathNews({ times, cut }, advice = null) {
    return [
        `You died${times > 1 ? ` ${times} times in a row` : ''}, and are back.`,
        cut?.objective ? `The job it cut short: ${cut.objective}` : null,
        cut?.cut?.length ? `What waited for that one: ${cut.cut.map(({ objective }) => objective).join('; ')}` : null,
        advice || LOOK,
        'Decide what comes next.',
    ].filter(Boolean).join('\n');
}
