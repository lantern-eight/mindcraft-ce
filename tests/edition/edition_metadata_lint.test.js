// SPDX-License-Identifier: CC0-1.0
// Keeps what a mob shows asked of the edition seam.
//
// Java numbers the entries of a mob's metadata, and the numbers move when the game adds one; Bedrock keeps
// them by name, as entity flags. Code that reads `entity.metadata[16]` for a creeper's fuse reads Java's
// entry of one version and nothing at all on Bedrock. This test reads the source and fails when such a read
// appears outside the editions themselves, so a new or ported skill asks the seam (src/agent/edition/).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = 'src';
// The editions are where the numbers belong.
const SKIP = ['src/agent/edition/', 'src/agent/bedrock/'];
const NUMBERED = /metadata\??\.?\[\s*\d+\s*\]/;

function sources(dir) {
    return readdirSync(dir).flatMap(name => {
        const file = path.join(dir, name);
        if (statSync(file).isDirectory()) return sources(file);
        return file.endsWith('.js') ? [file] : [];
    });
}

test('no code outside the editions reads a mob\'s metadata by a numbered entry', () => {
    const found = [];
    for (const file of sources(ROOT)) {
        const posix = file.split(path.sep).join('/');
        if (SKIP.some(skip => posix.startsWith(skip))) continue;
        readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
            if (NUMBERED.test(line)) found.push(`${posix}:${i + 1}: ${line.trim()}`);
        });
    }
    assert.deepEqual(found, [], 'ask the edition seam (src/agent/edition/) instead');
});
