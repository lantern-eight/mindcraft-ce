// The look commands: a picture from the bot's eye, described by the vision model. They are the vision module's
// (index.js), so an agent without vision does not have them.
import { asAction } from '../action/as_action.js';
import { toolResult } from '../tool_result.js';
import { visionOf } from './points.js';

// The camera is made once the bot is in the world (index.js): asked before that, the command says so.
const NOT_READY = 'The camera is not ready yet: the bot is not in the world. Try again in a moment.';

// A picture is asked of the vision model, which may never answer: a look ends after this many minutes.
const LONGEST_LOOK = 10;

/**
 * A look command's `perform`: `look(vision, ...args)` run as one of the bot's actions, answered with what it says or,
 * when no picture could be taken, with why. What can be refused at once, by `refuse(...args)` or for want of a camera,
 * is, and leaves the action in hand alone. Native tool calls use its `structured`, which gives the whole result, so
 * the model is told a look that failed did.
 */
function lookAction(name, look, refuse = () => null) {
    const action = asAction(name, async (agent, ...args) => {
        const vision = visionOf(agent);
        return vision ? toolResult('ok', await look(vision, ...args)) : toolResult('failed', NOT_READY);
    }, { timeout: LONGEST_LOOK });
    const refused = (agent, args) => refuse(...args) ?? (visionOf(agent) ? null : NOT_READY);
    const perform = async (agent, ...args) => refused(agent, args) ?? await action(agent, ...args);
    perform.structured = async (agent, ...args) => {
        const why = refused(agent, args);
        return why ? toolResult('failed', why) : await action.structured(agent, ...args);
    };
    return perform;
}

export const lookCommands = [
    {
        name: '!lookAtPlayer',
        description: 'Look at a player or look in the same direction as the player.',
        params: {
            'player_name': { type: 'string', description: 'Name of the target player' },
            'direction': {
                type: 'string',
                description: 'How to look ("at": look at the player, "with": look in the same direction as the player)',
            }
        },
        perform: lookAction('lookAtPlayer', (vision, player_name, direction) => vision.lookAtPlayer(player_name, direction),
            (_player_name, direction) => ['at', 'with'].includes(direction) ? null : "Invalid direction. Use 'at' or 'with'."),
    },
    {
        name: '!lookAtPosition',
        description: 'Look at specified coordinates.',
        params: {
            'x': { type: 'int', description: 'x coordinate' },
            'y': { type: 'int', description: 'y coordinate' },
            'z': { type: 'int', description: 'z coordinate' }
        },
        perform: lookAction('lookAtPosition', (vision, x, y, z) => vision.lookAtPosition(x, y, z)),
    },
];
