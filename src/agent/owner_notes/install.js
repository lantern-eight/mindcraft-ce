// SPDX-License-Identifier: CC0-1.0
// Owner's notes: text files the owner of the bots writes for them, in the standing instructions of every model that
// decides or acts. A server's rules and commands, what belongs to whom, how the owner likes things done.
//
// The files are read again when one changes, so a note can be written while the bot runs. Between changes the text is
// the same from one request to the next, which is what lets a provider reuse the start of a request.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { defineModule, runAlone } from '../framework/index.js';
import { INSTRUCTIONS } from '../../models/points.js';

export const MAX_CHARS = 6000;
// Whoever decides or acts. The role that only puts a message in the bot's voice adds no facts to it.
const ROLES = new Set(['brain', 'task', 'conversation', 'coding']);

/** Owner's notes, as a module of the agent (docs/framework.md). */
export const ownerNotes = defineModule({
    name: 'owner_notes',
    about: 'Notes from the owner of the bots, in every model\'s instructions',
    enabled: config => config.owner_notes === true,
    settings: ['owner_notes'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. Its options: `dir`, in place of bots/, and `warn`. */
export const installOwnerNotes = (agent, options) => runAlone(ownerNotes, agent, options);

function setup(ctx) {
    const { dir = './bots', warn = console.warn } = ctx.options;
    const { host, port } = ctx.config;
    const folders = [path.join(dir, 'notes'), ...(host ? [path.join(dir, 'notes', fileName(host)), path.join(dir, 'notes', fileName(`${host}_${port}`))] : []),
        path.join(dir, ctx.agent.name, 'notes')];
    const notes = notesReader(folders, warn);
    ctx.intercept(INSTRUCTIONS, 'notes', (next, text, role) => {
        const written = ROLES.has(role) ? notes() : '';
        return next(written ? `${text}\nNotes from the owner of this bot. Follow them unless a player's safety is at stake:\n${written}` : text, role);
    });
}

const fileName = text => String(text).replace(/[^\w.-]/g, '_');

/** Answers what the `.md` files of the folders say, in order, read again only when a file came, went or changed. */
function notesReader(folders, warn) {
    let key = null, text = '';
    return () => {
        const files = folders.flatMap(notesIn);
        const now = files.map(file => `${file}:${changedAt(file)}`).join('|');
        if (now === key) return text;
        key = now;
        const all = files.map(read).filter(Boolean).join('\n\n');
        if (all.length > MAX_CHARS) warn(`The owner's notes are ${all.length} characters long; the bot is told the first ${MAX_CHARS}.`);
        text = all.slice(0, MAX_CHARS);
        return text;
    };
}

function notesIn(folder) {
    try { return readdirSync(folder).filter(name => name.endsWith('.md')).sort().map(name => path.join(folder, name)); } catch { return []; }
}
function changedAt(file) { try { return statSync(file).mtimeMs; } catch { return 0; } }
function read(file) { try { return readFileSync(file, 'utf8').trim(); } catch { return ''; } }
