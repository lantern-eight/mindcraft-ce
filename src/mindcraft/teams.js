// SPDX-License-Identifier: CC0-1.0
// What a helper and the bot it helps, its lead, say to each other (src/agent/teamwork/). A helper tells whose helper it is
// (`lead` of its profile), and from then on the MindServer hands on what either says to the other, and how each of them is as it
// tells it itself. Words go between these two and to nobody else. Nothing is kept on disk: each bot tells it all
// again when it is back in the game.
const LONGEST_LINE = 2000, LONGEST_STATE = 4000, LONGEST_NAME = 100;

const isText = (text, longest) => typeof text === 'string' && text.length > 0 && text.length <= longest;

/** @param {{socketOf: (name: string) => object|null}} options - a bot's socket while it is in the game */
export function createTeams({ socketOf }) {
    const leads = new Map(); // helper -> its lead
    const send = (to, event, given) => { socketOf(to)?.emit(event, given); };

    /** Two that lead each other would have each other going without end. */
    function checkLead(name, lead) {
        for (let up = lead, steps = 0; up !== undefined && steps <= leads.size; up = leads.get(up), steps++)
            if (up === name) throw new Error(lead === name ? `${name} can't help itself` : `${name} can't be the helper of ${lead}, which is its helper`);
    }

    return {
        /** A bot tells how it is now (`state`), to its lead and to its helpers. A helper names its lead each time. */
        told(name, { lead = null, state = null }) {
            if (lead !== null && !isText(lead, LONGEST_NAME)) throw new Error('A lead is the name of a bot');
            if (state !== null && (typeof state !== 'object' || JSON.stringify(state).length > LONGEST_STATE)) throw new Error('That is no state of a bot');
            const before = leads.get(name); // a bot that is its helper no more tells it that
            if (lead === null) leads.delete(name);
            else { checkLead(name, lead); leads.set(name, lead); }
            const helpers = [...leads].filter(([, of]) => of === name).map(([helper]) => helper);
            for (const to of new Set([lead, before, ...helpers].filter(Boolean))) send(to, 'team', { name, lead, state });
        },
        /** A bot says something to its lead, or to a helper of its own. `more` goes with the words. */
        say(name, { to, text, more = null }) {
            if (!isText(text, LONGEST_LINE)) throw new Error(`A line has one to ${LONGEST_LINE} characters`);
            if (leads.get(name) !== to && leads.get(to) !== name) throw new Error(`${to} is neither your helper nor the one you help, or is not in the game`);
            if (!socketOf(to)) throw new Error(`${to} is not in the game`);
            send(to, 'team-said', { from: name, text, more });
        },
        /** A bot is no longer connected. Whom it helped is not told: it may be back in a moment. */
        left(name) { leads.delete(name); },
        clear() { leads.clear(); },
    };
}

/**
 * Takes what one connection says to its team.
 * @param {object} socket
 * @param {object} teams - createTeams'
 * @param {() => string|null} botOf - which bot is at the other end
 */
export function serveTeams(socket, teams, botOf) {
    for (const [event, does] of [['team-told', 'told'], ['team-say', 'say']]) {
        socket.on(event, (given, callback) => {
            const name = botOf();
            let answer = {};
            try { if (name) teams[does](name, given ?? {}); else answer = { error: 'Only a bot can do that' }; } catch (error) { answer = { error: error.message }; }
            if (typeof callback === 'function') callback(answer);
        });
    }
}
