// Mindcraft-CE's goal commands, moved here from src/agent/commands/actions.js so that they come and go with the
// self_prompting module. Inherited code, under the MIT License (ATTRIBUTION.md).
import convoManager from '../conversation.js';
import { selfPrompterOf } from './points.js';

export const goalCommands = [
    {
        name: '!goal',
        description: 'Set a goal prompt to endlessly work towards with continuous self-prompting.',
        params: {
            'selfPrompt': { type: 'string', description: 'The goal prompt.' },
        },
        perform: async function (agent, prompt) {
            // A Brain agent works from its own goals and tasks, and nothing would read this one.
            if (agent.prompter?.use_brain) {
                return 'Self-prompting goals are not used in Brain mode; use Brain goals and tasks instead.';
            }
            if (convoManager.inConversation()) {
                selfPrompterOf(agent).setPromptPaused(prompt);
            }
            else {
                selfPrompterOf(agent).start(prompt);
            }
        }
    },
    {
        name: '!endGoal',
        description: 'Call when you have accomplished your goal. It will stop self-prompting and the current action. ',
        perform: async function (agent) {
            selfPrompterOf(agent).stop();
            return 'Self-prompting stopped.';
        }
    },
];
