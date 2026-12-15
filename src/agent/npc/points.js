// SPDX-License-Identifier: CC0-1.0
// The agent's NPC goals, as the prompt asks for them (docs/framework.md).
import { ask, defineSlot } from '../framework/index.js';

/**
 * The agent's NPC controller (src/agent/npc/controller.js): the goals from its profile's `npc`, the blueprints it
 * builds from (`constructions`), and the step it is on. The npc_goals module answers. With no answer (a profile
 * with no `npc`), null.
 */
export const NPC = defineSlot({ name: 'npc', about: 'The goals the agent works on when idle, and the blueprints it builds from' });

/** The agent's NPC controller, or null. */
export const npcOf = agentOrBot => ask(agentOrBot, NPC);
