// SPDX-License-Identifier: CC0-1.0
// Which chunks an agent's map is fed: the ones the server sent the bot, or another source's.
import settings from '../settings.js';
import { ask } from '../framework/index.js';
import { SIGHT_RULES } from '../perception/points.js';
import { LoadedColumns } from './loaded_columns.js';
import { MAP_SOURCE } from './points.js';

/** A chunk source that never holds a column, so the map is sent none and its list of seen chunks stays empty. */
export const NO_CHUNKS = Object.freeze({ watch: () => () => {}, columns: () => [], serialize: () => null });

/**
 * Where an agent's map feed takes its chunks from.
 *
 * With nothing limiting what the bot may know, that is the agent's own `feedSource`, or the columns the server sent.
 * Under rules of sight (`SIGHT_RULES`) those would tell the map what is behind walls, and on Bedrock Edition
 * `LoadedColumns` can't read them, so there the map is fed from whoever answers `MAP_SOURCE`, and from nothing when
 * nobody does.
 *
 * Ask once the agent's modules are set up: before that no rules are in force and nobody has answered.
 * @param {object} agent
 * @returns {object} a chunk source, as `Feed` (feed.js) takes it
 */
export function chunkSourceFor(agent) {
    const edition = agent.prompter?.profile?.minecraft_edition ?? settings.minecraft_edition;
    if (!ask(agent, SIGHT_RULES) && edition !== 'bedrock') return agent.feedSource ?? new LoadedColumns();
    return ask(agent, MAP_SOURCE) ?? NO_CHUNKS;
}
