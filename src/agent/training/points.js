// SPDX-License-Identifier: CC0-1.0
// What the training traces offer the agent's other modules (docs/framework.md).
import { defineSlot } from '../framework/index.js';

/**
 * Rates a tool call of the run being recorded, for a person who watches it: `(toolCallId, 'up' | 'down') => void`. It
 * throws, in words for them, when the call is none of this run's. Answered while a run is recorded; null otherwise.
 */
export const RATE_CALL = defineSlot({ name: 'rate_call', about: 'Rates a tool call in the run being recorded' });

/**
 * Writes an event of a module's own into the run being recorded: `(type, fields) => void`, plain data that holds no
 * secret. It lands in `events.jsonl` in its place among the rest (docs/training-traces.md lists the types). Answered
 * while a run is recorded; null otherwise.
 */
export const RUN_RECORD = defineSlot({ name: 'run_record', about: 'Writes an event into the run being recorded' });
