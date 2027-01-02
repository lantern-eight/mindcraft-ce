// SPDX-License-Identifier: CC0-1.0
// Simple things the Brain does itself: "come here", "give me some bread", "go to bed". It names one to four commands, and
// they are carried out in order as a job with no Task model behind it (TaskAgent.performSteps), so such an order takes
// one request instead of three or four. A helper also stops to listen when it is given one (heeding.js). The commands are the agent's own, with their checks and whatever stands round them.
import { defineModule, runAlone } from '../framework/index.js';
import { BRAIN_TOOLS } from '../agents/points.js';
import { validateArguments } from '../agents/structured.js';
import { getToolDefinitions } from '../commands/tool_registry.js';
import { isHelper } from '../character/mode.js';
import { heedOrders } from './heeding.js';

// Each is one thing to do that ends by itself, or goes on by itself. One the agent hasn't got is left out.
const ACTIONS = ['goToPlayer', 'followPlayer', 'goToPlace', 'goToRememberedPlace', 'goToBed', 'shelter', 'stay', 'moveAway',
    'consume', 'equip', 'discard', 'givePlayer', 'bringItem', 'putAway', 'stash'];
// What a step takes when the Brain leaves it out, for what a player's order seldom says.
const USUAL = { goToPlayer: { closeness: 3 }, stay: { type: 300 }, moveAway: { distance: 8 }, putAway: { what: 'all', whose: 'any', distance: 32 } };
// What the bot can do beside someone it follows, and go on following.
const BESIDE = new Set(['consume', 'equip', 'discard', 'givePlayer', 'bringItem']);
// What can go on for a night, or for longer than this at a stay or a timed follow: a job given meanwhile doesn't wait for its end.
const LASTS = new Set(['goToBed', 'shelter']), TIME = { stay: 'type', followPlayer: 'seconds' }, SOON_S = 30;
const lasts = (action, given) => LASTS.has(action) || given[TIME[action]] > SOON_S || (action === 'stay' && given.type < 0);
const MOST_STEPS = 4;

/** Simple things the Brain does itself, as a module of the agent (docs/framework.md). */
export const quickActions = defineModule({
    name: 'quick_actions',
    about: 'Lets the Brain carry out simple orders itself, without the Task',
    shares: ['orders.js'],
    enabled: config => config.quick_actions === true,
    settings: ['quick_actions', 'agent_mode'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. */
export const installQuickActions = (agent, options) => runAlone(quickActions, agent, options);

function setup(ctx) {
    const { agent } = ctx;
    if (!agent.agentSystem || !agent.prompter?.use_brain) return;
    if (isHelper(ctx.config, ctx.profile)) heedOrders(ctx);
    watchWhatGoesOn(ctx);
    // Read at each request: a command comes and goes with its module and with `blocked_actions`, while the bot plays.
    ctx.register(BRAIN_TOOLS, { name: 'quick_actions', tools: () => [quickAction(agent)] });
}

function quickAction(agent) {
    const known = new Map(getToolDefinitions(agent).filter(tool => ACTIONS.includes(tool.function.name)).map(tool => [tool.function.name, tool]));
    const words = ACTIONS.filter(name => known.has(name)).map(name => signature(known.get(name).function));
    return {
        name: 'quickAction',
        description: `Do something simple yourself, at once, without the Task: one to ${count(MOST_STEPS)} steps, each an action and its args, done in order until one fails. `
            + 'Use it for a short order such as "come here"; use directTask for anything that takes looking, choosing or gathering. It takes the place of a job under way. '
            + 'To stop following or staying, call stopTask. '
            + `You are told if it fails or cut a job short, and when it was your own idea, once nothing is left to do. The actions:\n${words.join('\n')}`,
        properties: { steps: { type: 'array', items: { type: 'object', properties: { action: { type: 'string', enum: [...known.keys()] }, args: { type: 'object' } }, required: ['action'] } } },
        required: ['steps'],
        ends: true,
        covers: name => known.has(name),
        async perform(_agent, { steps }, { source, interrupted }) {
            const checked = readSteps(steps, known);
            const { begun, cut } = await agent.agentSystem.startSteps(checked, source, { interrupted, staysWith: checked.every(({ beside }) => beside) });
            if (!begun) return 'Stopped, so it was not begun.';
            return `Under way.${cut ? ` The job it stopped: ${cut}. You are asked about it once this is done.` : ''}`;
        },
    };
}

/** Tells the Brain when what a short order had going on by itself (an endless follow) fails, at its start or later. */
function watchWhatGoesOn(ctx) {
    const running = new Map(); // action id -> its command, and what was to be taken up again as it began
    ctx.listen(ctx.bot, 'action_start', ({ action, id }) => { if (action?.startsWith('action:')) running.set(id, { command: action.slice('action:'.length), resumed: ctx.agent.actions?.resume_func }); });
    ctx.listen(ctx.bot, 'action_complete', ({ id, result }) => {
        const began = running.get(id);
        running.delete(id);
        // One that was interrupted takes itself up again.
        if (began && result?.status === 'failed') ctx.agent.agentSystem.endedByItself(began.command, result.text, began.resumed);
    });
}

const count = n => ['no', 'one', 'two', 'three', 'four'][n] ?? String(n);

/** "goToPlayer(player_name, closeness?): Go to the given player." */
function signature({ name, description, parameters }) {
    const optional = key => !parameters.required.includes(key) || key in (USUAL[name] ?? {});
    return `${name}(${Object.keys(parameters.properties).map(key => `${key}${optional(key) ? '?' : ''}`).join(', ')}): ${/^[^.]*\./.exec(description)?.[0] ?? description}`;
}

/** The steps, each checked before any is begun and with what is usual filled in. */
function readSteps(steps, known) {
    if (steps.length < 1 || steps.length > MOST_STEPS) throw new Error(`Give one to ${count(MOST_STEPS)} steps`);
    return steps.map(({ action, args = {} }) => {
        const tool = known.get(action);
        if (!tool) throw new Error(`You can't do ${action} yourself. Give it to the Task with directTask. You can do: ${[...known.keys()].join(', ')}`);
        const given = { ...USUAL[action], ...args };
        try { validateArguments(tool, given); } catch (error) { throw new Error(`${action}: ${error.message}`, { cause: error }); }
        // In the command's own order, as it is read out: "givePlayer(Sam, bread, 2)".
        const inOrder = Object.keys(tool.function.parameters.properties).filter(key => key in given).map(key => [key, given[key]]);
        return { action, args: Object.fromEntries(inOrder), beside: BESIDE.has(action), lasts: lasts(action, given) };
    });
}
