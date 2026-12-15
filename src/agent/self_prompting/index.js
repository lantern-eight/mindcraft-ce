// SPDX-License-Identifier: CC0-1.0
// Self-prompting as a module: Mindcraft-CE's `!goal`, which has the agent prompt itself toward a goal it set.
//
// The self-prompter is Mindcraft-CE's own (src/agent/self_prompter.js). What the module adds is where it stands:
// it is made here rather than by the agent, its commands are its own, and its clock is its own. Everything else
// asks for it through the SELF_PROMPTER slot (points.js).
import { defineModule } from '../framework/index.js';
import { COMMANDS } from '../commands/points.js';
import { SelfPrompter } from '../self_prompter.js';
import { goalCommands } from './commands.js';
import { SELF_PROMPTER } from './points.js';

// How often the self-prompter checks whether to prompt again: the agent's own tick.
const TICK_MS = 300;

export const selfPrompting = defineModule({
    name: 'self_prompting',
    about: 'Mindcraft-CE\'s goal: !goal sets one, and the agent prompts itself toward it while idle',
    enabled: () => true,
    setup,
});

function setup(ctx) {
    const prompter = new SelfPrompter(ctx.agent);
    ctx.provide(SELF_PROMPTER, prompter);
    for (const command of goalCommands) ctx.register(COMMANDS, command, { action: true });
    // The loop is started again once the agent has been idle a while; it is counted from the bot's first spawn.
    ctx.at('firstSpawn', life => {
        let last = Date.now();
        const timer = life.every(TICK_MS, () => {
            const now = Date.now();
            prompter.update(now - last);
            last = now;
        });
        // The bot's connection keeps the process alive, not this.
        timer.unref?.();
    });
    // Taken off the agent, its loop stops with it.
    ctx.own(() => {
        prompter.stop(false).catch(error => console.error('Self-prompting did not stop:', error?.message || error));
    });
    return prompter;
}

export default selfPrompting;
