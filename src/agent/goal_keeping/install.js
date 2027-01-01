// SPDX-License-Identifier: CC0-1.0
// Goal keeping: the Brain's goals get steps, notes and things to wait for, and a goal whose items are in the bag is
// closed without asking a model. The goals themselves are the agent system's (src/agent/goals/goals.js), which saves
// them; this module gives the Brain a tool to work on them and watches what they wait for.
import { defineModule, runAlone } from '../framework/index.js';
import { BRAIN_TOOLS } from '../agents/points.js';
import { GAME_DAY_MS, heldCount } from '../goals/goals.js';
import { howLong } from '../library/how_long.js';
import { FORMS, LONGEST_WAIT_MS, NOBODY_ASKS, readWait } from './waits.js';

const LOOK_EVERY_MS = 5000;
// For how long nothing comes of a goal the bot set itself before the Brain is asked whether it still wants it.
const STILL_MS = 3 * GAME_DAY_MS;

/** Goal keeping, as a module of the agent (docs/framework.md). */
export const goalKeeping = defineModule({
    name: 'goal_keeping',
    about: 'Steps, notes and waiting for the Brain\'s goals, and closing the ones the bag fulfils',
    enabled: config => config.goal_keeping === true,
    settings: ['goal_keeping'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. */
export const installGoalKeeping = (agent, options) => runAlone(goalKeeping, agent, options);

function setup(ctx) {
    const system = ctx.agent.agentSystem;
    if (!system) return; // goals are the Brain's, which works on native tools
    const { goals } = system.brain;
    ctx.register(BRAIN_TOOLS, updateGoalTool(goals));

    const closeFulfilled = () => {
        if (system.currentDirective) return []; // a job under way may still use up what it gathered
        const full = goals.active().filter(goal => goal.target && goals.isFulfilled(goal, ctx.bot));
        for (const goal of full) goals.complete(goal.id, ctx.bot);
        return full;
    };
    let closed = null; // the goal closed last that the Brain is still to hear of
    ctx.listen(system.events, 'directive', ({ current, last }) => {
        if (current) return;
        const full = closeFulfilled();
        // The end of a job is told, and the Brain sees then what it closed. Of a short order that went well it hears nothing.
        if (last?.steps && last.outcome === 'done' && !last.own) closed = full.at(-1)?.name ?? closed;
    });
    const stillGoals = watchStillGoals(goals, ctx.bot);
    ctx.every(LOOK_EVERY_MS, () => {
        // With nothing else to come the Brain would wait for a goal that is done. It is told once it is at nothing.
        closed = closeFulfilled().at(-1)?.name ?? closed;
        if (system.currentDirective || !system.runsDry()) closed = null;
        else if (closed && system.isFree()) {
            system.wake('system', `Done: your goal "${closed}", its items are in your bag. ${system.nothingUnderWay()}`, { kind: 'goal_closed' });
            closed = null;
        }
        const still = stillGoals({ idle: system.held });
        if (still.length) system.wake('system', still.map(question).join('\n'), { kind: 'goal_still' });
        const news = goals.waiting().map(goal => resumed(goals, goal, ctx.bot)).filter(Boolean);
        // With a job under way the goal is on again, and is read with everything else when that job ends.
        if (news.length && !system.currentDirective && !system.held) system.wake('system', news.join('\n'), { kind: 'goal_ready' });
    });
}

const question = ({ name }) => `For ${howLong(STILL_MS)} there was nothing new for your goal "${name}": no step done, no note, no more of its item. `
    + 'Is it still what you want? Keep it, change it, or take it off your list with removeGoal.';

/**
 * Sees when something comes of a goal that only the bag shows, and when nothing does for long. Counted is the time the bot
 * is in the world and free to work, so not while it is off or was told to stop.
 * @returns {(now: {idle: boolean}) => object[]} called at every look: the bot's own goals to ask about, each once in `STILL_MS`
 */
function watchStillGoals(goals, bot) {
    const seen = new Map(); // goal id -> how many of its item it had at most, when it last moved, and since when it is still
    return ({ idle }) => {
        const open = goals.active(), still = [], now = Date.now();
        for (const id of seen.keys()) if (idle || !open.some(goal => goal.id === id)) seen.delete(id);
        if (idle) return [];
        for (const goal of open) {
            const had = goal.target ? Math.max(heldCount(bot, goal.target.item), goal.had ?? 0) : 0;
            const last = seen.get(goal.id);
            if (last && had > last.had) goals.moved(goal.id);
            const same = last && last.moved === goal.moved_at;
            const asks = same && now - last.since >= STILL_MS && !goal.asker && !goal.part;
            if (asks) still.push(goal);
            seen.set(goal.id, { had: Math.max(had, last?.had ?? 0), moved: goal.moved_at, since: same && !asks ? last.since : now });
        }
        return still;
    };
}

/** Takes a goal up again when what it waits for has come, or has not for too long. Answers the words for it, or null. */
function resumed(goals, goal, bot) {
    const waitingFor = goal.waiting_for, wait = readWait(waitingFor);
    const waited = Date.now() - goal.waiting_since;
    const come = wait?.met(bot, waited);
    const patient = wait?.patient && !(wait.asked && goal.own_wait);
    if (!come && (patient || waited < LONGEST_WAIT_MS)) return null;
    const news = come ? wait.news : wait?.asked ? 'nobody asked for it within an hour' : `"${waitingFor}" did not come within an hour`;
    goals.resume(goal.id);
    goals.addNote(goal.id, `Waited for "${waitingFor}": ${news}.`);
    return `The goal "${goal.name}" was waiting, and ${news}. Go on with it, or say what else it waits for.`;
}

const updateGoalTool = goals => ({
    name: 'updateGoal',
    description: 'Work on a goal you have: plan it in steps, tick steps off, note what is worth knowing for later, or set it aside until something happens.',
    properties: {
        name: { type: 'string', description: 'The goal\'s name.' },
        steps: { type: 'array', items: { type: 'string' }, description: 'The whole plan, in order. Steps already done stay done.' },
        done: { type: 'array', items: { type: 'string' }, description: 'Steps that are finished, in the plan\'s own words.' },
        note: { type: 'string', description: 'One thing to remember for this goal: what failed and why, or where something is.' },
        wait_for: { type: 'string', description: `Set the goal aside until this comes: ${FORMS}. You are told when it does, but for "asked": when a player asks for it, take the goal up again with addGoal and the same name.` },
    },
    required: ['name'],
    perform(agent, { name, steps, done = [], note, wait_for: waitFor }) {
        const goal = goals.getGoal(name);
        if (!goal) throw new Error(goals.notAGoal(name));
        const wait = waitFor === undefined ? null : readWait(waitFor), asked = Boolean(agent.agentSystem.said);
        if (waitFor !== undefined && !wait) throw new Error(`A goal can wait for ${FORMS}, not "${waitFor}"`);
        if (wait?.asked && !goal.asker && !asked) throw new Error(NOBODY_ASKS);
        if (steps) goals.plan(name, steps);
        for (const step of done) {
            if (!goals.markChecklistItem(name, step)) throw new Error(`The goal has no step "${step}". Its steps: ${goal.check_list.map(item => item.description).join('; ') || 'none'}`);
        }
        if (note?.trim()) goals.addNote(name, note);
        if (wait) goals.wait(name, waitFor, { own: !asked });
        return goals.listFormattedGoal(name);
    },
});
