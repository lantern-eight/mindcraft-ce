// SPDX-License-Identifier: CC0-1.0
// The notes of a GitHub release: the version's own section of the changelog, as it was written for the release.
//   node .github/release_notes.js v2.0.0 [folder]
//   node .github/release_notes.js framework-v2.0.0 [folder]   (a line of its own: tests/helpers/release_line.js)
// Prints the notes, or fails when no changelog has the version, so that a release is never published empty. The
// changelogs are read from the folder given (the release workflow puts the tagged commit's there), or from here.
//
// Each line of text in the section is put back on one line, and the notes end with the version's compare link.
// A release before 2.0.0 is named with a part for each edition (v1.47.0-bedrock.1.49.0). Its library pins for
// Bedrock Edition were listed in CHANGELOG-bedrock.md, so that file's section follows under a heading of its
// own, and is all the notes for a release of those pins alone. A plain version is looked for in CHANGELOG.md only.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const CHANGELOG = 'CHANGELOG.md';
const BEDROCK_CHANGELOG = 'CHANGELOG-bedrock.md';
const inTwoParts = version => version.includes('-bedrock.');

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
 * The release notes for a tag, from the changelogs.
 * @param {string} tag - the line's prefix (`v` on the main line) and the version
 * @param {string} text - the changelog
 * @param {string} bedrock_text - the changelog of the Bedrock pins, for a version in two parts
 * @returns {string|null} null when no changelog has the version
 */
export function releaseNotes(tag, text, bedrock_text = '') {
    const version = versionOf(tag);
    const parts = [];
    const section = sectionOf(text, version);
    if (section !== null) parts.push(unwrap(section));
    const pins = inTwoParts(version) ? sectionOf(bedrock_text, version) : null;
    if (pins !== null) parts.push(`## Bedrock library pins\n\n${unwrap(pins)}`);
    if (!parts.length) return null;
    const link = compareLinkOf(text, version) ?? (inTwoParts(version) ? compareLinkOf(bedrock_text, version) : null);
    if (link) parts.push(`**Full changelog:** ${link}`);
    return parts.join('\n\n') + '\n';
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const tag = process.argv[2];
    if (!tag) {
        console.error('usage: node .github/release_notes.js <tag> [folder]');
        process.exit(2);
    }
    const read = (name) => {
        const file = path.join(process.argv[3] ?? '.', name);
        return existsSync(file) ? readFileSync(file, 'utf8') : '';
    };
    const notes = releaseNotes(tag, read(CHANGELOG), read(BEDROCK_CHANGELOG));
    if (!notes) {
        console.error(`No changelog section for ${tag}: add one under "## [${versionOf(tag)}]" before releasing.`);
        process.exit(1);
    }
    process.stdout.write(notes);
}
