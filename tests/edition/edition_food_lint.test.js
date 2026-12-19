// SPDX-License-Identifier: CC0-1.0
// Keeps the food table asked of the edition seam.
//
// Java's game data carries a food table (`foodsByName`); Bedrock's has none. Code that reads it from the game
// data finds no food at all on Bedrock: a hurt bot there never ate to heal. The seam's `foodsOf` answers for
// both editions. This test reads the source and fails on a read of the table outside the editions themselves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = 'src';
const SKIP = ['src/agent/edition/', 'src/agent/bedrock/'];
const RAW = /\bfoodsByName\b/;

function sources(dir) {
    return readdirSync(dir).flatMap(name => {
        const file = path.join(dir, name);
        if (statSync(file).isDirectory()) return sources(file);
        return file.endsWith('.js') ? [file] : [];
    });
}

test('no code outside the editions reads the food table from the game data', () => {
    const found = [];
    for (const file of sources(ROOT)) {
        const posix = file.split(path.sep).join('/');
        if (SKIP.some(skip => posix.startsWith(skip))) continue;
        readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
            if (RAW.test(line) && !/^\s*(\*|\/\/)/.test(line)) found.push(`${posix}:${i + 1}: ${line.trim()}`);
        });
    }
    assert.deepEqual(found, [], 'ask the edition seam (editionOf(registry).foodsOf(registry)) instead');
});
