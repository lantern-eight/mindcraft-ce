// SPDX-License-Identifier: CC0-1.0
// What the bot might like to do with free time, from what it knows: the people around it, its diary, the places it was
// told of, what it could not finish. Each idea is a line for the Brain to pick from. What it needs (food, a bed for the
// night, room in its bag) isn't here: how things stand is told to the Brain with every request.
import { ask } from '../framework/index.js';
import { getNearbyPlayers } from '../library/world.js';
import { whereFrom } from '../library/where.js';
import { WORLD_MEMORY } from '../memory/points.js';
import { PEOPLE } from '../people/points.js';
import { DIARY } from '../diary/points.js';
import { savedPlacesOf } from '../points.js';
import { originOf } from '../turn/origin.js';

const NEAR = 24, TOLD_WITHIN = 1000;
const HOMES = ['home', 'base'];

/** The people the bot has near it, and the other bots. */
export function company(agent) {
    const names = getNearbyPlayers(agent.bot, NEAR).map(({ username }) => username).filter(Boolean);
    return { players: names.filter(name => originOf(agent, name) === 'player'), bots: names.filter(name => originOf(agent, name) === 'bot') };
}

/** Each looks at one thing the bot knows, and answers a line or null. In the order they matter. */
const LOOKS = [
    ({ agent, players }) => {
        const [name] = players;
        const standing = name && ask(agent, PEOPLE)?.standing(name);
        return name ? `${name} is here${standing ? `, ${standing}` : ''}. See what they are up to, or give them a hand.` : null;
    },
    ({ idea }) => (idea ? `You once thought: "${idea}"` : null),
    ({ agent }) => {
        const last = agent.agentSystem.lastDirective;
        return last?.outcome === 'blocked' ? `You could not finish "${last.objective}". There may be another way.` : null;
    },
    ({ agent }) => {
        const here = agent.bot.entity?.position;
        const told = here && ask(agent, WORLD_MEMORY)?.placesNear(here, { maxDistance: TOLD_WITHIN, limit: Infinity }).find(place => place.kind === 'told');
        return told ? `You were told of "${told.name}", ${whereFrom(here, told.min)}, and have never seen it.` : null;
    },
    ({ agent }) => (HOMES.some(name => savedPlacesOf(agent)?.recallPlace(name)) ? null
        : 'You have no home of your own yet: a spot with a bed and a chest, saved by the name "home".'),
    ({ bots }) => (bots.length ? `${bots[0]} is near: a job can start a conversation with them (startConversation).` : null),
    () => 'See what lies where you have never been.',
    () => 'Better what you have: a sturdier tool, a tidier chest, a fuller larder.',
];

/**
 * A few ideas, those not given lately first.
 * @param {object} now - `{ agent, players, bots }` (company), and `idea`, one from the diary, or null
 * @param {Map<number, number>} given - which look gave its idea when, by its place in the list; kept by the caller
 * @param {number} count
 * @returns {string[]}
 */
export function someIdeas(now, given, count) {
    const at = Date.now();
    const all = LOOKS.map((look, i) => ({ i, text: look(now) })).filter(({ text }) => text);
    const chosen = all.sort((a, b) => (given.get(a.i) ?? 0) - (given.get(b.i) ?? 0) || a.i - b.i).slice(0, count).sort((a, b) => a.i - b.i);
    for (const { i } of chosen) given.set(i, at);
    return chosen.map(({ text }) => text);
}

/** What the diary has the bot wanting to do, or null. */
export const diaryIdea = agent => ask(agent, DIARY)?.ideas()[0] ?? null;
