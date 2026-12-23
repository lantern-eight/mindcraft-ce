// SPDX-License-Identifier: CC0-1.0
// ATTRIBUTION.md says which files are this fork's own (CC0) and which came in under another license. A file marked
// CC0 is in its list, by name, by a pattern or by its folder, and every file the list names is there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';

const text = readFileSync('ATTRIBUTION.md', 'utf8');
const added = text.slice(text.indexOf('## What This Fork Added'), text.indexOf('## Keeping This File True'));
const named = [...added.matchAll(/`([^`\s]+)`/g)].map(match => match[1]).filter(name => name.includes('/'));
const matcherOf = name => {
    if (name.endsWith('/')) return file => file.startsWith(name);
    if (!name.includes('*')) return file => file === name;
    const pattern = new RegExp(`^${name.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}$`);
    return file => pattern.test(file);
};

const tracked = () => {
    try { return execFileSync('git', ['ls-files'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean); } catch { return null; }
};

test('every file marked CC0 is in the list of what this fork added', t => {
    const files = tracked();
    if (!files?.length) return t.skip('not a Git checkout');
    const matchers = named.map(matcherOf);
    const marked = files.filter(file => /\.(c?js|mjs|py|sh)$/.test(file) && existsSync(file)
        && readFileSync(file, 'utf8').slice(0, 300).includes('SPDX-License-Identifier: CC0-1.0'));
    assert.ok(marked.length > 100, `${marked.length} files marked`);
    assert.deepEqual(marked.filter(file => !matchers.some(matches => matches(file))), []);
});

test('every file and folder the list names is there', () => {
    assert.deepEqual(named.filter(name => !name.includes('*') && !name.includes('<') && !existsSync(name)), []);
});
