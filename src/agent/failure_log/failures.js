// SPDX-License-Identifier: CC0-1.0
// What a bot failed at, grouped and counted, and the ranking over any number of bots. Plain code: no game, no files.
//
// A group is a tool, the failure's code and what it was about (`craftRecipe`, `error`, `iron_pickaxe`). Coordinates
// and players' names never make a group, so failing to reach ten places is one group and not ten.

/** The most groups kept for a bot. The ones that ended the fewest jobs, and among those the oldest, go first. */
const MOST_GROUPS = 300;
const MAX_WORDS = 300;
const MAX_SUBJECT = 60;

const keyOf = ({ tool, code, subject }) => JSON.stringify([tool, code, subject]);
const isGroup = each => each && typeof each.tool === 'string' && typeof each.code === 'string' && Number.isFinite(each.count) && Number.isFinite(each.jobs);

/** The groups in order: those that ended the most jobs, then the most frequent, then the latest. */
export const ranked = groups => [...groups].sort((a, b) => b.jobs - a.jobs || b.count - a.count || String(b.last).localeCompare(String(a.last)));

/** Puts the same groups of several bots together. */
export function merged(lists) {
    const all = new Map();
    for (const group of lists.flat().filter(isGroup)) {
        const known = all.get(keyOf(group));
        if (!known) { all.set(keyOf(group), { ...group }); continue; }
        known.count += group.count;
        known.jobs += group.jobs;
        if (String(group.last) > String(known.last)) { known.last = group.last; known.words = group.words; }
    }
    return [...all.values()];
}

const PLACE_KEYS = new Set(['x', 'y', 'z']);
/** Arguments that name a kind of thing though their type is only "string". */
const KIND_KEYS = new Set(['type', 'item_type', 'item_name', 'block_type', 'entity_type', 'recipe_name', 'targetItem', 'target', 'item']);

/**
 * What a call was about: the item, block or mob it names, or the kind of place it was to go to.
 * @param {object} args - the call's arguments
 * @param {object} [params] - the command's parameters, whose types say which argument is an item or a block
 * @returns {string|null}
 */
export function subjectOf(args = {}, params = {}) {
    const entries = Object.entries(args ?? {});
    const named = ([key, value]) => typeof value === 'string' && value && (/^(?:Item|Block|BlockOrItem)Name$/.test(params?.[key]?.type) || KIND_KEYS.has(key));
    const kind = entries.find(named);
    if (kind) return kind[1].toLowerCase().replace(/^minecraft:/, '').slice(0, MAX_SUBJECT);
    if (entries.some(([key]) => /player/i.test(key))) return 'a player';
    if (entries.filter(([key]) => PLACE_KEYS.has(key)).length >= 2) return 'coordinates';
    if (entries.some(([key]) => key === 'name')) return 'a saved place';
    return null;
}

/**
 * One bot's failures.
 * @param {object[]} [groups] - from its file
 */
export function createFailures(groups = [], { now = Date.now, most = MOST_GROUPS } = {}) {
    const known = new Map(groups.filter(isGroup).map(group => [keyOf(group), group]));
    return {
        /** Counts a failure, and answers its group. */
        add({ tool, code, subject = null, words = '' }) {
            const key = keyOf({ tool, code, subject });
            const group = known.get(key) ?? { tool, code, subject, count: 0, jobs: 0, last: null, words: '' };
            known.set(key, group);
            group.count++;
            group.last = new Date(now()).toISOString();
            group.words = String(words).trim().slice(0, MAX_WORDS);
            if (known.size > most) {
                const least = ranked([...known.values()].filter(each => each !== group)).at(-1);
                known.delete(keyOf(least));
            }
            return group;
        },
        /** A job ended on this failure. */
        endedJob(group) { group.jobs++; },
        groups: () => ranked(known.values()),
    };
}

/** The ranking as a table for a terminal. */
export function asTable(groups, { top = 30 } = {}) {
    if (!groups.length) return 'No failures are written down yet.';
    const shown = ranked(groups).slice(0, top);
    const rows = [['Jobs ended', 'Times', 'Tool', 'What', 'Code', 'Last'],
        ...shown.map(group => [String(group.jobs), String(group.count), group.tool, group.subject ?? '-', group.code, String(group.last ?? '').slice(0, 10)])];
    const widths = rows[0].map((_, column) => Math.max(...rows.map(row => row[column].length)));
    const line = row => row.map((cell, column) => (column < 2 ? cell.padStart(widths[column]) : cell.padEnd(widths[column]))).join('  ').trimEnd();
    return rows.flatMap((row, i) => [line(row), ...(i > 0 && shown[i - 1].words ? [`    ${shown[i - 1].words.replace(/\s+/g, ' ').slice(0, 140)}`] : [])]).join('\n')
        + (groups.length > shown.length ? `\n\n${groups.length - shown.length} more. --top=${groups.length} shows them all.` : '');
}
