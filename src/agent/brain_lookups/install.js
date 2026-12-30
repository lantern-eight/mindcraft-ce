// SPDX-License-Identifier: CC0-1.0
// The Brain's look-ups: questions the agent can answer from what it knows (places, remembered blocks, chests,
// building plans, recipes, old talk), offered to the Brain as tools of its own, so that a job it hands out names the right place and the right
// amounts. They are the agent's commands, with their checks and their answers, whatever module added them.
import { defineModule, runAlone } from '../framework/index.js';
import { BRAIN_TOOLS } from '../agents/points.js';
import { executeTool, getToolDefinitions } from '../commands/tool_registry.js';
import { toolResultText } from '../tool_result.js';

// Each answers at once and changes nothing. One the agent hasn't got is left out.
const QUESTIONS = ['places', 'recall', 'chests', 'furnaces', 'buildPlans', 'pastTalk', 'getCraftingPlan', 'getItemUses', 'searchWiki'];
// A turn of the Brain goes on after each answer. After this many it has to decide.
export const LOOKUPS_PER_TURN = 6;

/** The Brain's look-ups, as a module of the agent (docs/framework.md). */
export const brainLookups = defineModule({
    name: 'brain_lookups',
    about: 'Lets the Brain ask what the bot knows before it hands out a job',
    enabled: config => config.brain_lookups === true,
    settings: ['brain_lookups'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. */
export const installBrainLookups = (agent, options) => runAlone(brainLookups, agent, options);

function setup(ctx) {
    if (!ctx.agent.agentSystem) return;
    // Read at each request: a command comes and goes with its module and with `blocked_actions`, while the bot plays.
    ctx.register(BRAIN_TOOLS, { name: 'lookups', tools(agent) {
        const definitions = new Map(getToolDefinitions(agent).map(tool => [tool.function.name, tool.function]));
        return QUESTIONS.map(question => definitions.get(question)).filter(Boolean).map(lookup);
    } });
}

const lookup = ({ name, description, parameters }) => ({
    name, description, properties: parameters.properties, required: parameters.required,
    async perform(agent, args, { step }) {
        if (step >= LOOKUPS_PER_TURN) throw new Error('That is enough looking up for now. Decide with what you know: hand out a job, answer the player, or wait.');
        return toolResultText(await executeTool(agent, name, args, { ownJob: true }));
    },
});
