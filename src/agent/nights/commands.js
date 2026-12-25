// SPDX-License-Identifier: CC0-1.0
// What the model can ask for the night: !shelter, and !goToBed with a bed the bot carries.
import { asAction } from '../action/as_action.js';

/**
 * @param {object} night - from install.js: `shelter(bot)` and `sleep(bot)`, each an action's work
 * @returns {{command: object, options: object}[]}
 */
export const nightCommands = night => [
    {
        command: {
            name: '!shelter',
            description: 'Shut yourself in where you are until morning: a pocket in a hillside, a pit with a lid, or walls from your blocks. Needs no tools and no blocks where the ground is soft. You wait inside, and open it again in the morning, or as soon as you are told to go somewhere.',
            perform: asAction('shelter', agent => night.shelter(agent.bot)),
        },
        options: { action: true },
    },
    {
        command: {
            name: '!goToBed',
            description: 'Go to the nearest bed and sleep until morning. With none near, puts down the bed you carry, sleeps, and picks it up again.',
            perform: asAction('goToBed', agent => night.sleep(agent.bot)),
        },
        options: { action: true, replace: true },
    },
];
