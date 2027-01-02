// SPDX-License-Identifier: CC0-1.0
// The nights of whole agents that play together (crew_scenarios.js, team_scenarios.js): an evening they stand in with what
// they are given, what each was at and when, and the night that is over from one moment to the next.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { delay, waitFor, GROUND_Y } from './stage.js';

const G = GROUND_Y;

/**
 * @param {object} stage - from openStage()
 * @param {object[]} agents - from startAgents(), each with a state by now
 * @returns {object} `timeOf(agent)`, `beds(agent)` in its bag, `doing()` and `story()` for a failure's words, `learned(agent)`,
 *   `evening(x, bags)` and `skipped(ms)`
 */
export function nightsOf(stage, agents) {
    const { cmd } = stage;
    const timeOf = agent => agent.state.gameplay.timeOfDay;
    const beds = agent => Object.entries(agent.state.inventory.counts).reduce((sum, [name, count]) => sum + (/(^|_)bed$/.test(name) ? count : 0), 0);
    const doing = () => agents.map(agent => `${agent.name} at ${timeOf(agent)}: ${agent.state.action.current}, ${JSON.stringify(agent.state.gameplay.position)}`).join('; ');
    /** What a bot has found out about the nights of this world. */
    const learned = agent => {
        const home = `bots/${agent.name}/nights`;
        try { return JSON.parse(readFileSync(`${home}/${readdirSync(home)[0]}/company.json`, 'utf8')); } catch { return { withoutAll: false, nightsOff: 0 }; }
    };
    /** What each bot was at, and since when by the clock, while a night is played. */
    const told = [];
    for (const agent of agents) agent.onState(({ action, gameplay }) => {
        const line = `${agent.name} ${action.current}`;
        if (told.findLast(({ line: other }) => other.startsWith(agent.name))?.line !== line) told.push({ line, time: gameplay.timeOfDay });
    });
    const story = () => told.map(({ line, time }) => `${time} ${line}`);

    /** An evening with each bot on fresh ground, holding what it is given and nothing else. */
    async function evening(x, bags) {
        await cmd('time set noon');
        for (const [i, agent] of agents.entries()) {
            await cmd(`clear ${agent.name}`);
            await cmd(`tp ${agent.name} ${x + 20 * i + 0.5} ${G} 0.5 -90 0`);
            for (const item of bags[i]) await cmd(`give ${agent.name} ${item}`);
            await stage.giveEffect(agent.name, 'instant_health', 1, 5);
            await stage.giveEffect(agent.name, 'saturation', 1, 20);
        }
        await delay(4000);
        for (const agent of agents) agent.heard.length = 0;
        told.length = 0;
        await cmd('time set 12250');
        await stage.daysPass(true);
        // A bot tells how it stands each second: until then it reads noon, which is a day like the next one.
        await waitFor(() => agents.every(agent => timeOf(agent) >= 12250), 15000, () => `the evening does not come. ${doing()}`);
    }
    /**
     * Waits for the night to be over from one moment to the next, which takes all of them in bed, and for them to be `up`.
     * Gives the time of day it was last.
     */
    async function skipped(ms, up = agent => agent.state.action.isIdle) {
        let last = 12250, over = false;
        await waitFor(() => { const time = timeOf(agents[0]); if (time >= 12000) last = time; else over = true; return over; }, ms, () => `the night is not skipped. ${doing()}\n${story().join('\n')}`);
        assert.ok(last < 23000, `it went on until ${last}`);
        await waitFor(() => agents.every(agent => up(agent) && timeOf(agent) < 12000), 20000, () => `not all are up. ${doing()}`);
        return last;
    }
    return { timeOf, beds, doing, learned, story, evening, skipped };
}
