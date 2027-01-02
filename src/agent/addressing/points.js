// SPDX-License-Identifier: CC0-1.0
// What the other bots may ask of who this one is talking with (docs/framework.md).
import { ask, defineSlot } from '../framework/index.js';

/**
 * How near this bot is to someone who said something in open chat: `(name) => { spoke, distance }`, or null for someone it
 * doesn't listen to. The MindServer asks it of every bot, for all of them to tell whom a line is for (listener.js).
 */
export const NEARNESS = defineSlot({ name: 'nearness', about: 'How near this bot is to someone who said something' });

/** Asks it of an agent; null when there is none to ask, or it doesn't tell whom chat is for. */
export const nearnessOf = (agent, name) => (agent && ask(agent, NEARNESS)?.(name)) ?? null;

/**
 * Whether the bot had a line of open chat in another way as well: `(speaker, text) => boolean`. A bot tells its helper what it
 * calls to it in chat (src/agent/teamwork/), and then it is nothing the helper overheard.
 */
export const HAD_ALREADY = defineSlot({ name: 'had_already', about: 'Whether a line of open chat reached the bot in another way too' });
