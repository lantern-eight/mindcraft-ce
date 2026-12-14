// SPDX-License-Identifier: CC0-1.0
// The notes of a GitHub release: the version's own section of the changelog, as it was written for the release.
//   node .github/release_notes.js v1.47.0-bedrock.1.49.0 [folder]
//   node .github/release_notes.js framework-v1.0.0-bedrock.1.0.0 [folder]   (a line of its own: tests/helpers/release_line.js)
// Prints the notes, or fails when no changelog has the version, so that a release is never published empty. The
// changelogs are read from the folder given (the release workflow puts the tagged commit's there), or from here.
//
// A version's lines are in CHANGELOG.md, and on the `bedrock` branch also in CHANGELOG-bedrock.md: the library
// pins released with it, or a release of the pins alone. Each file the tagged commit has is read, and the
// sections found go in that order, each line of text put back on one line. The notes end with the version's
// compare link from CHANGELOG.md.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const FILES = [
    { file: 'CHANGELOG.md', heading: null },
    { file: 'CHANGELOG-bedrock.md', heading: 'Bedrock library pins' },
];

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The version a tag names: `v1.0.0` and `framework-v1.0.0` both name `1.0.0`. */
export const versionOf = tag => tag.replace(/^(?:[a-z]+(?:-[a-z]+)*-)?v(?=\d)/, '');

/**
 * The body of a version's section: everything under its `## [version]` heading, up to the next `## ` heading or
 * the link list at the bottom. Null when the changelog has no such section.
 * @param {string} text - the changelog
 * @param {string} version - without the leading "v"
 * @returns {string|null}
 */
export function sectionOf(text, version) {
    const lines = text.split('\n');
    const start = lines.findIndex(line => new RegExp(`^## \\[${escape(version)}\\](\\s|$)`).test(line));
    if (start < 0) return null;
    let end = start + 1;
    while (end < lines.length && !/^## /.test(lines[end]) && !/^\[[^\]]+\]: /.test(lines[end])) end++;
    return lines.slice(start + 1, end).join('\n').trim();
}

/** The version's compare link from the changelog's link list, or null. */
export function compareLinkOf(text, version) {
    const match = text.match(new RegExp(`^\\[${escape(version)}\\]: (\\S+)`, 'm'));
    return match ? match[1] : null;
}

// Lines that start a block of their own rather than carry on the one before.
const STARTS_A_BLOCK = /^(#|[-*+] |\d+\. |\||>|```)/;

/**
 * The changelog is wrapped at a fixed width; GitHub may show each line break in a release as a break. Each
 * paragraph and list item is put back on one line. Headings, tables and fenced code are left as they are.
 * @param {string} text
 * @returns {string}
 */
export function unwrap(text) {
    const out = [];
    let fenced = false;
    for (const line of text.split('\n')) {
        if (line.trimStart().startsWith('```')) fenced = !fenced;
        const previous = out.length ? out[out.length - 1] : '';
        const carriesOn = !fenced && line.trim() !== '' && !STARTS_A_BLOCK.test(line.trimStart())
            && previous.trim() !== '' && !/^(#|\||```)/.test(previous.trimStart());
        if (carriesOn) out[out.length - 1] = `${previous} ${line.trim()}`;
        else out.push(line);
    }
    return out.join('\n');
}

/**
 * The release notes for a tag, from the changelogs given.
 * @param {string} tag - the line's prefix (`v` on the main line) and the version
 * @param {{text: string, heading: string|null}[]} changelogs - each file's text, and the heading its section goes under
 * @returns {string|null} null when no changelog has the version
 */
export function releaseNotes(tag, changelogs) {
    const version = versionOf(tag);
    const parts = [];
    let link = null;
    for (const { text, heading } of changelogs) {
        const section = sectionOf(text, version);
        link ??= compareLinkOf(text, version);
        if (section === null) continue;
        parts.push(heading ? `## ${heading}\n\n${unwrap(section)}` : unwrap(section));
    }
    if (!parts.length) return null;
    if (link) parts.push(`**Full changelog:** ${link}`);
    return parts.join('\n\n') + '\n';
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const tag = process.argv[2];
    if (!tag) {
        console.error('usage: node .github/release_notes.js <tag> [folder]');
        process.exit(2);
    }
    const folder = process.argv[3] ?? '.';
    const changelogs = FILES.filter(({ file }) => existsSync(path.join(folder, file)))
        .map(({ file, heading }) => ({ text: readFileSync(path.join(folder, file), 'utf8'), heading }));
    const notes = releaseNotes(tag, changelogs);
    if (!notes) {
        console.error(`No changelog section for ${tag}: add one under "## [${versionOf(tag)}]" before releasing.`);
        process.exit(1);
    }
    process.stdout.write(notes);
}
