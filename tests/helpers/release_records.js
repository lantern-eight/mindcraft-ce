// SPDX-License-Identifier: CC0-1.0
// Measurements kept in the repository a release at a time: the route rounds (route_results.js) and the
// perception bench (fairplay_perception_bench.js).
//
// Each kind has a folder, and each release a file in it named after the release, `<release>.json`, holding that
// release's records as a list: more than one where a release is measured more than one way (a route round per
// view, a bench run per seed and game version). A release's commit adds a file rather than rewriting one that
// grows with every release, and a release's records are found by name.
//
// Releases of more than one line can share a folder (release_line.js). The main line's files have bare names; any
// other line's carry its tag prefix (`framework-v1.4.1-bedrock.1.4.1.json`), so two lines' releases of the same
// number never meet. A checkout reads the main line's records first, as the history its line grew from, then its
// own line's: the framework line started from the main line's 1.50.1, and a route's spread over every release is
// how a round's counts are judged. Another line's records are not read.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { releaseLine } from './release_line.js';

const MAIN_PREFIX = 'v';
/** What a line's file names start with: nothing on the main line, its tag prefix on another. */
const namePrefixOf = line => (line.tagPrefix === MAIN_PREFIX ? '' : line.tagPrefix);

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

/**
 * The file a release's records are kept in, on a line.
 * @param {string} dir
 * @param {string} release - as in package.json
 * @param {{tagPrefix: string}} [line] - release_line.js; this checkout's if left out
 */
export function fileOf(dir, release, line = releaseLine()) {
    return path.join(dir, `${namePrefixOf(line)}${release}.json`);
}

/**
 * Every record of a line in the folder, the oldest release first: the main line's, then the line's own (none
 * more on the main line), each by release number; a release's own records in the order they were kept.
 * @param {string} dir
 * @param {{tagPrefix: string}} [line] - release_line.js; this checkout's if left out
 * @returns {object[]}
 */
export function readRecords(dir, line = releaseLine()) {
    if (!existsSync(dir)) return [];
    const names = readdirSync(dir).filter(name => name.endsWith('.json')).map(name => name.slice(0, -'.json'.length));
    // A release's name starts with its number; a prefix before it names its line.
    const releasesOf = prefix => names.filter(name => name.startsWith(prefix) && /^\d/.test(name.slice(prefix.length)))
        .map(name => name.slice(prefix.length)).sort(compareReleases);
    const read = (release, prefix) => JSON.parse(readFileSync(path.join(dir, `${prefix}${release}.json`), 'utf8'));
    const own = namePrefixOf(line);
    const main = releasesOf('').map(release => read(release, ''));
    return own ? [...main, ...releasesOf(own).map(release => read(release, own))].flat() : main.flat();
}

/**
 * Keeps a record in its release's file, in place of a record kept before that `same` says it replaces.
 * @param {string} dir
 * @param {{release: string}} record
 * @param {(kept: object) => boolean} same - whether a record already kept for this release is this one again
 * @param {{tagPrefix: string}} [line] - release_line.js; this checkout's if left out
 * @returns {string} the file written
 */
export function keepRecord(dir, record, same, line = releaseLine()) {
    const file = fileOf(dir, record.release, line);
    const kept = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, `${JSON.stringify([...kept.filter(r => !same(r)), record], null, 2)}\n`);
    return file;
}
