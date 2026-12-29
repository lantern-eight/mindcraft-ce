// SPDX-License-Identifier: CC0-1.0
// What the Brain can do to the shared project list. The list itself, and who may do what to it, is the MindServer's
// (src/mindcraft/projects/): what it refuses comes back with why, for the Brain to go on from.
import { isPerson, originOf } from '../turn/origin.js';
import { isMine, openProjects, partLine } from './lines.js';
import { editionOf } from '../edition/index.js';
import { amountQuestion, readAmount, uncounted } from './amounts.js';

const ONE_QUESTION_MS = 2 * 60_000; // a project sent again within this of a question about it is taken as it comes
const DOES = { take: 'take', done: 'done', give_back: 'free', stuck: 'stuck', drop: 'drop' };

/**
 * @param {object} deps
 * @param {(given: object) => Promise<object>} deps.act - does something to the list, and throws with why it can't be
 * @param {() => object|null} deps.view - the list
 * @param {(source: string) => {asker: string|null, request: string|null}} deps.askedBy - whom the Brain is answering, when that is a person, and their words
 */
export function projectTools({ act, view, askedBy }) {
    const partOf = id => openProjects(view()).flatMap(project => project.parts).find(part => part.id === id);
    let questionAt = -Infinity;    // when the Brain was last asked for amounts,
    const questioned = new Set();  // and the parts it was asked about
    /** The parts as the list takes them. One the Brain is to be asked about goes along with what it `lacks`: whether it is new is the list's to say. */
    function readParts(parts, names) {
        const asked = Date.now() - questionAt < ONE_QUESTION_MS;
        return parts.map(given => {
            const { part: { what, item, count, place, who }, lacks } = readAmount(given, names);
            const part = { what, ...(item ? { item } : {}), ...(count ? { count } : {}), ...(place ? { place } : {}), ...(who ? { who } : {}) };
            if (!lacks) return part;
            return asked || questioned.has(what) ? uncounted(part) : { ...part, lacks };
        });
    }
    return [{
        name: 'shareProject',
        description: 'Put something that several of you can work on side by side on the shared project list, in parts. The other bots read it at once, and each takes a part: nothing about it needs saying in chat. For a small job of your own use directTask.',
        properties: {
            name: { type: 'string', description: 'A short name.' },
            why: { type: 'string', description: 'What it is for, in a few words.' },
            parts: { type: 'array', items: { type: 'object', properties: {
                what: { type: 'string', description: 'The part in a few words, such as "gather wool". One thing to get or make for each part, always with its item and count.' },
                item: { type: 'string', description: 'For every part that gets or makes something: the item\'s exact name, such as white_wool. It is then counted for you, and ticked off when it is there.' },
                count: { type: 'integer', description: 'How many of the item, for every part with one. Work it out (a stack is 64, a bed takes 3 wool), or give a good estimate.' },
                place: { type: 'string', description: 'Where, when that matters.' },
                who: { type: 'string', description: 'Who does it: your own name for the part you take yourself, or a player who said they would. Leave it out, and whoever is free takes it.' },
            }, required: ['what'] }, description: 'Parts that can be done at the same time by different bots.' },
            add: { type: 'boolean', description: 'True to add these parts to the project of that name, which is on the list already.' },
        },
        required: ['name', 'parts'],
        async perform(agent, { name, why, parts, add = false }, { source } = {}) {
            if (parts.some(part => !part || typeof part.what !== 'string')) throw new Error('Each part needs "what", in words');
            const { asker, request } = askedBy(source), given = readParts(parts, editionOf(agent.bot?.registry).itemNames(agent.bot?.registry));
            const answer = add ? await act({ op: 'extend', project: name, parts: given }) : await act({ op: 'add', project: { name, why, asker, request, parts: given } });
            if (answer.lacking) {
                questionAt = Date.now();
                for (const { what } of given.filter(({ lacks }) => lacks)) questioned.add(what);
                throw new Error(amountQuestion(answer.lacking));
            }
            const project = openProjects(view()).find(({ id }) => id === answer.project);
            const shown = (project?.parts ?? []).map(part => `${partLine(part)}: ${part.state === 'taken' ? part.who : part.state}`).join('\n');
            const next = (project?.parts ?? []).some(part => isMine(part, agent.name)) ? 'Start on yours with directTask.' : 'Take one with projectPart.';
            if (answer.already) return `That is on the list already, written down by ${project?.by ?? 'another bot'} as "${project?.name ?? name}":\n${shown}\n${next}`;
            return `${add ? 'Added' : 'On the list'}:\n${shown}\n${next}`;
        },
    }, {
        name: 'projectPart',
        description: 'Take a part of the shared project list for yourself, or say how it went. Taking it makes it a goal of yours, and the others leave it alone.',
        properties: {
            part: { type: 'integer', description: 'The part\'s number, as in #4.' },
            do: { type: 'string', enum: ['take', 'done', 'give_back', 'stuck', 'give_to', 'player_done', 'player_gives_back', 'drop'],
                description: 'take: you do it. done: yours is finished (what can be counted is ticked off by itself). give_back: somebody else may do it. stuck: you can\'t, with why in note. give_to: the one named in who does it, such as a player who said so. player_done, player_gives_back: what a player told you of their own part. drop: nobody needs it any more.' },
            who: { type: 'string', description: 'For give_to: whose it is.' },
            note: { type: 'string', description: 'Why, or for a counted part that was used up or handed over: where the items went.' },
        },
        required: ['part', 'do'],
        async perform(agent, { part: id, do: does, who, note }, { source } = {}) {
            const part = partOf(id);
            if (!part) throw new Error(`There is no open part #${id} on the list`);
            if (!DOES[does] && !['give_to', 'player_done', 'player_gives_back'].includes(does)) throw new Error(`A part is not to be "${does}"`);
            if (does === 'drop' && !isPerson(originOf(agent, source)) && !isMine(part, agent.name)) throw new Error('Only a part of your own is dropped without a player asking for it');
            if (does === 'give_to') {
                if (!who?.trim()) throw new Error('Name who is to have it');
                await act({ op: 'give', part: id, who: who.trim() });
                return `#${id} is ${who.trim()}'s.`;
            }
            if (does === 'player_done' || does === 'player_gives_back') { await act({ op: does === 'player_done' ? 'person-done' : 'person-gives', part: id, note }); return `#${id} is ${does === 'player_done' ? 'done' : 'open again'}.`; }
            const answer = await act({ op: DOES[does], part: id, note });
            if (does === 'take') return `#${id} is yours, and a goal of yours: ${partLine(partOf(id) ?? part)}. Start on it with directTask.`;
            if (does === 'done') return answer.last ? `#${id} is done, and with it all of "${answer.name}".${answer.asker ? ` Tell ${answer.asker}, once.` : ''}` : `#${id} is done.`;
            return does === 'drop' ? `#${id} is off the list.` : `#${id} is open to the others.`;
        },
    }];
}
