// SPDX-License-Identifier: CC0-1.0
// What the model can ask for the night: !shelter, !goToBed with a bed the bot carries, and !stay in a spot made safe first.
import { asAction } from '../action/as_action.js';

/**
 * @param {object} night - from install.js: `shelter(bot)`, `sleep(bot)` and `stay(bot, seconds, strict)`, each an action's work
 * @returns {{command: object, options: object}[]}
 */
export const nightCommands = night => [
    {
        command: {
            name: '!shelter',
            description: 'Shut yourself in where you are until morning: a pocket in a hillside, a pit with a lid, or walls from your blocks. Needs no tools and no blocks where the ground is soft. From two minutes before dusk; by day only from a mob close by or with health 10 or less, until you are better. You wait inside, and open it again in the morning once no hostile mob is about, or as soon as you are told to go somewhere.',
            perform: asAction('shelter', agent => night.shelter(agent.bot)),
        },
        options: { action: true },
    },
    {
        command: {
            name: '!goToBed',
            description: 'Go to your own bed, or else the nearest, and sleep until morning. Within two minutes of dusk you wait by it for the night. With none near, puts down the bed you carry. Afterwards you take your own bed along, unless you carry one.',
            perform: asAction('goToBed', agent => night.sleep(agent.bot)),
        },
        options: { action: true, replace: true },
    },
    {
        command: {
            name: '!stay',
            description: 'Stay in the current location. You still defend yourself, avoid danger and pick up items dropped near you, which ends the stay, unless strict is true: strict pauses all modes so nothing moves you. Only stay strictly somewhere safe. At night a small pocket you stand in is closed with your blocks first.',
            params: {
                'type': { type: 'int', description: 'The number of seconds to stay. -1 for forever.', domain: [-1, Number.MAX_SAFE_INTEGER] },
                'strict': { type: 'boolean', description: 'Stay no matter what: pauses all modes, so you will not defend yourself, avoid danger or pick anything up.', optional: true, default: false },
            },
            perform: asAction('stay', (agent, seconds, strict) => night.stay(agent.bot, seconds, strict)),
        },
        options: { action: true, replace: true },
    },
];
