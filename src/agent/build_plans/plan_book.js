// SPDX-License-Identifier: CC0-1.0
// The plans the bot has, on disk: one file for each world and dimension, so that a building outlives a restart and is never
// started in a world it wasn't meant for.
import path from 'node:path';
import { readJsonFile, scopeDir, writeJsonFile } from '../scope/files.js';

const MOST_KEPT = 30;

/** A plan's name as it is kept: how the model writes it once, it may not write it again. */
export const planName = name => String(name ?? '').trim().replace(/^["']|["']$/g, '').toLowerCase().replace(/[\s_-]+/g, ' ').slice(0, 40).trim();

/**
 * @param {string} baseDir - the folder the bot's plans are in
 * @param {() => string} scope - the world and dimension the bot is in now
 */
export function createPlanBook(baseDir, scope) {
    const fileNow = () => path.join(scopeDir(baseDir, scope()), 'plans.json');
    const read = () => readJsonFile(fileNow(), { check: data => (Array.isArray(data?.plans) ? null : 'no list of plans in it') })?.plans ?? [];
    return {
        /** The plans for where the bot is, the newest last: `{ name, corner, parts, asOf }`, and `saved` for one of a building that stood there, with the schematic it is in as `file`. */
        all: read,
        find: name => read().find(plan => plan.name === planName(name)) ?? null,
        /** Keeps a plan, in place of one of the same name. The oldest goes when there are too many. */
        keep(plan) {
            const kept = { ...plan, name: planName(plan.name), asOf: new Date().toISOString() };
            const plans = [...read().filter(({ name }) => name !== kept.name), kept].slice(-MOST_KEPT);
            writeJsonFile(fileNow(), () => ({ scope: scope(), plans }));
            return kept;
        },
    };
}
