// SPDX-License-Identifier: CC0-1.0
// Which release a measurement is compared with: the route round's record (round_check.js) and the perception
// bench's (fairplay_perception_bench.js) alike.
//
// The version in package.json means one of two things. On the "Release X" commit it is X, not made yet, and the
// round or bench is X's own: it is compared with the release before. Everywhere else (a working branch, main
// after the release merged) it is the release this checkout is built on, already made: that release is the one
// to compare with, and the one whose record must not be overwritten. The tag tells them apart: a release is
// made once its tag (`vX` on the main line, release_line.js) is on this checkout's history.
import { execFileSync } from 'node:child_process';
import { releaseLine, tagOf } from './release_line.js';

/**
 * Whether `version` is a release already made in this checkout's history: its tag on the checkout's release
 * line (`v<version>` on the main line) is HEAD or behind it. A tag of the same version on another line doesn't count. False when the tag doesn't exist (the release being made) or git can't answer.
 * @param {string} version - as in package.json
 * @param {{cwd?: string}} [options] - the checkout to ask; this process's folder if left out
 */
export function isReleased(version, { cwd = process.cwd() } = {}) {
    try {
        execFileSync('git', ['merge-base', '--is-ancestor', tagOf(version, releaseLine({ cwd })), 'HEAD'], { cwd, stdio: 'ignore' });
        return true;
    } catch {
        return false;
    }
}

/**
 * The record to compare with, from records oldest first, each with its `release`: once `version` is released,
 * its own record (falling back to the last before it when it has none); while it is being made, the last
 * record of another release.
 * @param {{release: string}[]} records - of one kind already (one view, one land), oldest first
 * @param {string} version - as in package.json
 * @param {{released: boolean}} options - isReleased(version)
 */
export function baselineOf(records, version, { released }) {
    if (released) {
        const own = records.findLast(record => record.release === version);
        if (own) return own;
    }
    return records.filter(record => record.release !== version).at(-1) ?? null;
}

/** Why `--record` is refused for an already-made release, or null when the version may be recorded. */
export function recordRefusal(version, { released }) {
    return released
        ? `${version} is already released (its tag is on this branch's history), and its record is the one to compare `
            + 'with. Set the new version in package.json first: only the "Release X" commit records.'
        : null;
}
