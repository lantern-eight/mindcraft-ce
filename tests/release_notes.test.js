// SPDX-License-Identifier: CC0-1.0
// The notes of a GitHub release are the version's own changelog section (.github/release_notes.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { releaseNotes, sectionOf, unwrap, versionOf } from '../.github/release_notes.js';
import { tagOf } from './helpers/release_line.js';

const MAIN = `# Changelog

## [Unreleased]

### Added

- Something not out yet.

## [2.0.0] - 2026-12-12

The first plain version.

### Changed

- A change.

## [1.2.0-bedrock.1.3.0] - 2026-12-11

What this release is about.

### Fixed

- A fix.

## [1.1.0-bedrock.1.2.0] - 2026-12-10

### Added

- An older line.

[Unreleased]: https://example.test/compare/v2.0.0...HEAD
[2.0.0]: https://example.test/compare/v1.2.0-bedrock.1.3.0...v2.0.0
[1.2.0-bedrock.1.3.0]: https://example.test/compare/v1.1.0-bedrock.1.2.0...v1.2.0-bedrock.1.3.0
[1.1.0-bedrock.1.2.0]: https://example.test/compare/v1.0.0...v1.1.0-bedrock.1.2.0
`;

test('a version\'s notes are its section, without the next one or the link list, and end with its compare link', () => {
    const notes = releaseNotes('v1.2.0-bedrock.1.3.0', MAIN);
    assert.equal(notes, 'What this release is about.\n\n### Fixed\n\n- A fix.\n\n'
        + '**Full changelog:** https://example.test/compare/v1.1.0-bedrock.1.2.0...v1.2.0-bedrock.1.3.0\n');
    assert.equal(sectionOf(MAIN, '1.1.0-bedrock.1.2.0'), '### Added\n\n- An older line.', 'the last section stops at the links');
});

test('a plain version and the two-part version before it are found alike', () => {
    assert.equal(releaseNotes('v2.0.0', MAIN), 'The first plain version.\n\n### Changed\n\n- A change.\n\n'
        + '**Full changelog:** https://example.test/compare/v1.2.0-bedrock.1.3.0...v2.0.0\n');
    assert.equal(sectionOf(MAIN, '2.0.0'), 'The first plain version.\n\n### Changed\n\n- A change.', 'it stops at the release before');
});

test('a tag of a line of its own names the same version as the main line\'s tag', () => {
    assert.equal(versionOf('v1.2.0-bedrock.1.3.0'), '1.2.0-bedrock.1.3.0');
    assert.equal(versionOf('framework-v1.2.0-bedrock.1.3.0'), '1.2.0-bedrock.1.3.0');
    assert.equal(releaseNotes('framework-v1.2.0-bedrock.1.3.0', MAIN),
        releaseNotes('v1.2.0-bedrock.1.3.0', MAIN));
});

test('a version with no section has no notes: nothing is published empty', () => {
    assert.equal(releaseNotes('v9.9.9', MAIN), null);
    assert.equal(sectionOf(MAIN, '1.2.0'), null, 'a version is matched whole, not by its start');
});

test('every release in this changelog has notes and a compare link', () => {
    const text = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
    const versions = [...text.matchAll(/^## \[(\d[^\]]*)\]/gm)].map(m => m[1]);
    assert.ok(versions.length > 0);
    for (const version of versions) {
        const notes = releaseNotes(tagOf(version), text);
        assert.ok(notes && notes.trim().length > 0, version);
        assert.match(notes, /\*\*Full changelog:\*\* https:\/\/github\.com\/lantern-eight\/mindcraft-ce\//, version);
    }
});

test('wrapped paragraphs and list items are put back on one line; headings, tables and code are not', () => {
    const wrapped = 'A paragraph wrapped\nover two lines.\n\n### Fixed\n\n- An item wrapped\n  over two lines.\n- Another.\n\n| a | b |\n|---|---|\n\n```\ncode\nkept\n```';
    assert.equal(unwrap(wrapped), 'A paragraph wrapped over two lines.\n\n### Fixed\n\n- An item wrapped over two lines.\n- Another.\n\n| a | b |\n|---|---|\n\n```\ncode\nkept\n```');
});
