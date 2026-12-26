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
            description: 'Shut yourself in where you are until morning: a pocket in a hillside, a pit with a lid, or walls from your blocks. Needs no tools and no blocks where the ground is soft. From two minutes before dusk; by day only from a mob close by, for a minute. You wait inside, and open it again in the morning, or as soon as you are told to go somewhere.',
            perform: asAction('shelter', agent => night.shelter(agent.bot)),
        },
        options: { action: true },
    },
    {
        command: {
            name: '!goToBed',
            description: 'Go to the nearest bed and sleep until morning. Within two minutes of dusk you wait by it for the night. With none near, puts down the bed you carry. Afterwards you take your own bed along, unless you carry one.',
            perform: asAction('goToBed', agent => night.sleep(agent.bot)),
        },
        options: { action: true, replace: true },
    },
];
