// SPDX-License-Identifier: CC0-1.0
// Measurements kept in the repository a release at a time: the route rounds (route_results.js) and the
// perception bench (fairplay_perception_bench.js).
//
// Each kind has a folder, and each release a file in it named after the release, `<release>.json`, holding that
// release's records as a list: more than one where a release is measured more than one way (a route round per
// view, a bench run per seed and game version). A release's commit adds a file rather than rewriting one that
// grows with every release, and a release's records are found by name.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * The numbers in a release's name, to order releases by: 1.9.0 before 1.10.0. Releases before 2.0.0 had a
 * version in two parts, one for each edition (1.52.2-bedrock.1.55.0 before 1.53.0-bedrock.1.56.0); both forms
 * order together, every two-part release before 2.0.0.
 */
function numbersOf(release) {
    return String(release).match(/\d+/g)?.map(Number) ?? [];
}

/** Orders two releases by their numbers, the earlier first. */
export function compareReleases(a, b) {
    const x = numbersOf(a), y = numbersOf(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const d = (x[i] ?? -1) - (y[i] ?? -1);
        if (d) return d;
    }
    return 0;
}

/** The file a release's records are kept in. */
export function fileOf(dir, release) {
    return path.join(dir, `${release}.json`);
}

/**
 * Every record in the folder, the oldest release first; a release's own records in the order they were kept.
 * @param {string} dir
 * @returns {object[]}
 */
export function readRecords(dir) {
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
        .filter(name => name.endsWith('.json'))
        .map(name => name.slice(0, -'.json'.length))
        .sort(compareReleases)
        .flatMap(release => JSON.parse(readFileSync(fileOf(dir, release), 'utf8')));
}

/**
 * Keeps a record in its release's file, in place of a record kept before that `same` says it replaces.
 * @param {string} dir
 * @param {{release: string}} record
 * @param {(kept: object) => boolean} same - whether a record already kept for this release is this one again
 * @returns {string} the file written
 */
export function keepRecord(dir, record, same) {
    const file = fileOf(dir, record.release);
    const kept = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, `${JSON.stringify([...kept.filter(r => !same(r)), record], null, 2)}\n`);
    return file;
}
