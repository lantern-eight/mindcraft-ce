// SPDX-License-Identifier: CC0-1.0
// A temp folder for a test or a live script that is gone when its process ends.
//
// A folder made with `mkdtempSync` stays until someone removes it, and a test that forgets leaves one behind on
// every run. Made here, it is removed when the process exits, however the test went, and whichever way it was
// started: `npm test`, one file with `node --test`, or a live script.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const made = new Set();
let watching = false;

/**
 * Makes a new, empty folder under the system's temp folder.
 * @param {string} prefix - the start of its name, such as `memory-`
 * @returns {string} its path
 */
export function tempDir(prefix) {
    const dir = mkdtempSync(path.join(tmpdir(), prefix));
    made.add(dir);
    if (!watching) {
        watching = true;
        process.on('exit', () => { for (const each of made) rmSync(each, { recursive: true, force: true }); });
    }
    return dir;
}
