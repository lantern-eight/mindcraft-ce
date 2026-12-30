// SPDX-License-Identifier: CC0-1.0
// Building from a plan, as a module of the agent. The model says once what a building is made of; the code works out the
// blocks, the order and what is missing, builds it a stretch at a time, and picks it up where it was
// (docs/building-plans.md). Off, the model has !fillBlocks and single blocks, as before.
import { defineModule, runAlone } from '../framework/index.js';
import { INSTRUCTIONS } from '../../models/points.js';
import { COMMANDS } from '../commands/points.js';
import { scopeOf } from '../scope/scope.js';
import { askerOf } from '../turn/asker.js';
import { noteStep } from './climb.js';
import { planCommands } from './commands.js';
import { createPlanBook } from './plan_book.js';
import { openShelf } from './schematic_shelf.js';

// The Brain gives the work out by the names of the tools, and has to know what a player who says "save my house" is after.
const TO_THE_BRAIN = 'A player who shows you a building and asks you to save it, copy it or make a schematic of it wants saveBuilding, whatever name they give it: it writes the building to a file, and is not naming a place. planSchematic and buildPlan then build it again elsewhere, and buildPlan with the name it was saved under mends it after damage: that puts back what is gone and changes nothing else. To save a building you walk through it, in by its door, and break and take nothing, so give no order to stay out of it.';

/** Building from a plan, as a module of the agent (docs/framework.md). */
export const buildPlansModule = defineModule({
    name: 'build_plans',
    about: 'Builds from a plan written down once',
    enabled: config => config.build_plans === true,
    settings: ['build_plans'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. */
export const installBuildPlans = (agent, options) => runAlone(buildPlansModule, agent, options);

/** @param {object} ctx - the module's context. Its options: `planDir`, the folder the plans are kept in, and `schematicDir`, the one with the saved buildings */
function setup(ctx) {
    const { agent, config } = ctx;
    const book = createPlanBook(ctx.options.planDir ?? `./bots/${agent.name}/build_plans`, () => scopeOf(agent.bot, config));
    const shelf = openShelf(ctx.options.schematicDir ?? './schematics');
    askerOf(agent); // who is being answered is kept from the first ask on
    ctx.listen(agent.bot, 'blockPlaced', (_, block) => {
        // A builder may stand in one spot for a long time: each block is progress, or the `unstuck` mode would stop it.
        if (noteStep(agent.bot, block)) agent.actions?.reportProgress?.(`Placed ${block?.name}`);
    });
    ctx.intercept(INSTRUCTIONS, 'notes', (next, text, role) => next(role === 'brain' ? `${text}\n${TO_THE_BRAIN}` : text, role));
    for (const { command, action } of planCommands(book, shelf)) ctx.register(COMMANDS, command, { action });
    return { book, shelf };
}
