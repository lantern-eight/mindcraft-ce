// SPDX-License-Identifier: CC0-1.0
// The shared project list as the Brain reads it with each request: its own parts, what is open, who has the rest, and
// what changed since it last looked. Short, for it is sent every time.
import { likedBy } from '../../utils/likes.js';

const PROJECTS_TOLD = 4, OPEN_TOLD = 6, CHANGES_TOLD = 4;
const OFTEN = 2; // a part that came open again so many times says so: there may be something about it

const plain = name => name.replace(/_/g, ' ');
/** "#4 gather wool, 6 of 9 white wool, at the sheep pen" */
export function partLine({ id, text, item, count, had, place, state, note, reopened = 0 }) {
    return `#${id} ${text}${item ? `, ${Math.min(had, count)} of ${count} ${plain(item)}` : ''}${place ? `, at ${place}` : ''}${state === 'stuck' ? ` (was stuck: ${note})` : ''}${reopened >= OFTEN ? ` (came open again ${reopened} times)` : ''}`;
}
/** The open projects of a list. */
export const openProjects = view => (view?.projects ?? []).filter(project => !project.closedAt);
export const isMine = (part, name) => part.state === 'taken' && !part.person && part.who === name;
/** The parts people have. */
export const partsOfPeople = view => openProjects(view).flatMap(project => project.parts).filter(part => part.state === 'taken' && part.person);
const isOpen = part => part.state === 'open' || part.state === 'stuck';
/** Open parts of a project, the ones the bot likes first. */
const openParts = (project, likes) => project.parts.filter(isOpen).map((part, n) => ({ part, n, liked: likedBy(likes, `${part.text} ${part.item ?? ''}`) })).sort((a, b) => b.liked - a.liked || a.n - b.n);

/**
 * @param {object} view - the list as the MindServer hands it out
 * @param {{name: string, likes?: string[], changes?: string[]}} options - the bot; `changes`: what it has not read yet
 * @returns {string[]} none when there is nothing to tell
 */
export function projectLines(view, { name, likes = [], changes = [] }) {
    const mineFirst = project => (project.parts.some(part => isMine(part, name)) ? 0 : 1);
    const projects = openProjects(view).sort((a, b) => mineFirst(a) - mineFirst(b));
    if (!projects.length && !changes.length) return [];
    let left = OPEN_TOLD;
    const lines = projects.slice(0, PROJECTS_TOLD).flatMap(project => {
        const mine = project.parts.filter(part => isMine(part, name)), open = openParts(project, likes), told = open.slice(0, left);
        left -= told.length;
        const taken = project.parts.filter(part => part.state === 'taken' && !isMine(part, name)), others = taken.filter(part => !part.person);
        const done = project.parts.filter(part => part.state === 'done').length;
        return [
            `- "${project.name}"${project.asker ? `, asked for by ${project.asker}` : ''}${project.why ? `: ${project.why}` : ''}`,
            ...mine.map(part => `  - yours: ${partLine(part)}`),
            ...told.map(({ part, liked }) => `  - open: ${partLine(part)}${liked ? ' (you would like this one)' : ''}`),
            ...(open.length > told.length ? [`  - ${open.length - told.length} more open`] : []),
            ...(others.length ? [`  - ${others.map(part => `${part.who} has ${partLine(part)}`).join('; ')}`] : []),
            // What a person carries is not counted, so how far they are is not told: the bots' own few would read as theirs.
            ...taken.filter(part => part.person).map(part => `  - ${part.who}, a player, has #${part.id} ${part.text}${part.item ? `, ${part.count} ${plain(part.item)}` : ''}. Nobody can see how far they are. Leave it to them, and neither ask about it nor offer to do it unless they bring it up: one of you is told when it is time to ask.`),
            ...(done ? [`  - ${done} of ${project.parts.length} done`] : []),
        ];
    });
    if (projects.length > PROJECTS_TOLD) lines.push(`- and ${projects.length - PROJECTS_TOLD} more: ${projects.slice(PROJECTS_TOLD).map(project => `"${project.name}"`).join(', ')}`);
    return [`Shared project list. Every bot reads it by itself, so say nothing in chat that is on it:\n${[...lines, ...(changes.length ? [`New: ${changes.slice(-CHANGES_TOLD).join(' ')}`] : [])].join('\n')}`];
}
