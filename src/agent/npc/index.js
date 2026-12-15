// SPDX-License-Identifier: CC0-1.0
// NPC goals as a module: Mindcraft-CE's goals a profile gives under `npc` (items to gather, things to build),
// which the bot works on, a step at a time, whenever it is idle.
//
// The controller and its goals are Mindcraft-CE's own (controller.js, item_goal.js, build_goal.js). What the
// module adds is where they stand: the controller is made here rather than by the agent, and the bot going idle
// reaches it through the module. The prompt asks for its blueprints through the NPC slot (points.js).
import { defineModule } from '../framework/index.js';
import { NPCContoller } from './controller.js';
import { NPC } from './points.js';

export const npcGoals = defineModule({
    name: 'npc_goals',
    about: 'Mindcraft-CE\'s NPC goals: what the profile\'s npc asks for, worked on whenever the bot is idle',
    enabled: (config, profile) => profile?.npc != null,
    setup,
});

function setup(ctx) {
    const npc = new NPCContoller(ctx.agent);
    ctx.provide(NPC, npc);
    ctx.at('firstSpawn', life => {
        npc.init();
        life.listen(ctx.bot, 'idle', () => {
            npc.onIdle().catch(error => console.error('[npc] A goal step failed:', error?.message || error));
        });
    });
    return npc;
}

export default npcGoals;
