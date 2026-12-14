// SPDX-License-Identifier: CC0-1.0
// Which line of releases a checkout is on: the prefix its version tags carry, and its two branches, the one the
// code goes into and the one that adds the Bedrock library pins to it. The main line (tags `vX`, `main` and
// `bedrock`) needs nothing said. Another line names itself in package.json, under `releaseLine`, and every tool
// that tags, compares with a release or fetches the other edition's libraries asks here.
import { readFileSync } from 'node:fs';
import path from 'node:path';

const MAIN_LINE = Object.freeze({ tagPrefix: 'v', branch: 'main', bedrockBranch: 'bedrock' });

/**
 * The release line of the checkout in `cwd`: the main line's names, with what its package.json says over them.
 * @param {{cwd?: string}} [options] - the checkout to ask; this process's folder if left out
 * @returns {{tagPrefix: string, branch: string, bedrockBranch: string}}
 */
export function releaseLine({ cwd = process.cwd() } = {}) {
    let named = null;
    try {
        named = JSON.parse(readFileSync(path.join(cwd, 'package.json'), 'utf8')).releaseLine ?? null;
    } catch {
        named = null;
    }
    return { ...MAIN_LINE, ...named };
}

/** The tag of a version on a line: `v1.0.0-bedrock.1.0.0` on the main line. */
export const tagOf = (version, line = releaseLine()) => `${line.tagPrefix}${version}`;
