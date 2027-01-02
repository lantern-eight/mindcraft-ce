// SPDX-License-Identifier: CC0-1.0
// The shared project list, as a module of the agent: the bot's end of the list that the MindServer holds for its world
// (src/mindcraft/projects/). Its Brain reads the list with every request (lines.js) and has tools to work on it
// (tools.js). A part it has is a goal of its own, so what keeps its goals going carries that part too: here the two are
// kept the same. A bot that is alone in its world has none of this.
import { defineModule, runAlone } from '../framework/index.js';
import { BRAIN_TOOLS, WAKES } from '../agents/points.js';
import { SITUATION } from '../../models/points.js';
import { MESSAGE, TURN } from '../turn/points.js';
import { TOOL_CALL } from '../commands/points.js';
import { toolResultText } from '../tool_result.js';
import { isPerson, originOf } from '../turn/origin.js';
import { OWN_CHESTS } from '../storage/points.js';
import { worldOf } from '../scope/scope.js';
import { editionOf } from '../edition/index.js';
import { everythingHad } from '../library/had.js';
import { isHelper } from '../character/mode.js';
import { calledIn } from '../addressing/names.js';
import { sharedWords } from '../../utils/telling_words.js';
import { readLikes } from '../../utils/likes.js';
import convoManager from '../conversation.js';
import { serverProxy } from '../mindserver_proxy.js';
import { askServer, onChange } from '../server_talk.js';
import { isMine, openProjects, partLine, partsOfPeople, projectLines } from './lines.js';
import { withoutAsking } from './manners.js';
import { projectTools } from './tools.js';
import { placeKey, watchUsed, withBuckets } from './used.js';

const LOOK_EVERY_MS = 5000;
const COMPANY_KEPT_MS = 10 * 60_000; // a bot that restarts is still company: the tools stay as they are, and with them what a provider keeps of the prompt
const ASKED_LATELY_MS = 60_000;      // so long after a request that others heard too, the bot is told so
const HEARD_WITHIN_MS = 10_000;       // one bot may hear a line, and write it down, so long before another
const ASKS_WITHIN_MS = 2 * 60_000;   // told to ask a person how their part goes, it does so within this
const NEWS_KEPT_MS = 20_000;         // what changed is told with each request of one turn, and then no more

// Bots given one big thing between them each write it down as a goal of their own. Which goals are the same thing is for a model to say.
const shareNews = (all, me) => 'You are not alone here, and nothing is on the shared project list. What each of you is after:\n'
    + all.map(({ name, goals: theirs }) => `- ${name === me ? 'you' : name}: ${theirs.map(goal => `"${goal}"`).join('; ')}`).join('\n')
    + '\nIf any of that is one thing for all of you, put it on the list now with shareProject, so that you split it and nobody does it twice: in parts, each with its item and count for all of you together, '
    + 'the first steps first (tools, food and a bed for each of you come before iron and diamonds). Then take a part, and remove your own goal for the same thing. If each of you is after something else, leave it, and say nothing of it.';
const joinedNews = ({ name, by }) => `${by} put "${name}" on the shared project list, for all of you. If a goal of your own is the same thing, take a part of it with projectPart, and remove that goal. If not, carry on.`;
const finishedNews = (name, asker) => `All of "${name}" on the shared project list is done. Tell ${asker}, once.`;

/** The shared project list, as a module of the agent (docs/framework.md). */
export const projects = defineModule({
    name: 'shared_projects',
    about: 'A list of what the bots of one world do together, in parts that one of them takes at a time',
    enabled: config => config.shared_projects === true,
    settings: ['shared_projects'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. Its option: `socket`, in place of the one to the MindServer. */
export const installProjects = (agent, options) => runAlone(projects, agent, options);

function setup(ctx) {
    const { agent, bot, config, profile } = ctx;
    const system = agent.agentSystem, socket = ctx.options.socket ?? serverProxy.getSocket();
    if (!system || !agent.prompter?.use_brain || !socket?.on) return;
    const { goals } = system.brain, likes = readLikes(profile.likes);

    let view = null, world = null, lastCompany = -Infinity;
    let died = false;                 // since the MindServer was told of the bot
    let settling = false;             // the goals are being made the same as the list: their changes are not the bot's own
    let read = 0;                     // the latest change on the list the Brain has read
    let news = { lines: [], at: 0 };  // what it is told of now
    const planned = new Map();        // goal -> its steps and notes when last looked at

    const send = (event, given) => askServer(socket, event, given, { what: 'The project list' });
    const quietly = (event, given) => { send(event, given).catch(error => console.warn(`[projects] ${error.message}`)); };
    const act = given => send('projects-do', given);
    const tellOfSelf = onChange(tell => quietly('projects-told', tell));
    const withOthers = () => Boolean(view?.members.some(name => name !== agent.name));
    // What is left on the list goes on concerning a bot whose company is gone.
    const hasCompany = () => {
        if (withOthers()) lastCompany = Date.now();
        return Date.now() - lastCompany < COMPANY_KEPT_MS || openProjects(view).length > 0;
    };
    const mine = () => openProjects(view).flatMap(project => project.parts.filter(part => isMine(part, agent.name)).map(part => ({ project, part })));
    const partGoals = () => goals.listGoals().filter(goal => goal.part && goal.status !== 'completed');

    // ---- the list, as it comes ----

    ctx.listen(socket, 'projects', take);
    function take(list) {
        if (!Array.isArray(list?.projects)) return;
        const before = view;
        if (withOthers()) lastCompany = Date.now();
        view = list;
        // What was on the list when the bot came is no news, and a line to another bot that says what the list says is none either.
        if (!before) read = view.changes.at(-1)?.id ?? 0;
        const known = before?.changes.at(-1)?.id ?? read;
        for (const { id, text } of view.changes) if (id > known) convoManager.talk?.say(text);
        settle();
    }

    /** Makes the bot's goals say what the list says: a goal for each part it has, and none for one it no longer has. */
    function settle() {
        if (!view || !system.ready) return;
        settling = true;
        try {
            const have = mine(), told = [];
            for (const { project, part } of have) {
                let goal = goals.listGoals().find(({ part: key, status }) => key === part.key && status !== 'completed');
                if (!goal) {
                    goal = goals.addGoal(`#${part.id} ${part.text}`, `Your part of "${project.name}"${project.why ? `, ${project.why}` : ''}${part.place ? `. Where: ${part.place}` : ''}`, project.asker ? 2 : 1);
                    if (part.given) told.push(`You were given a part of the shared project "${project.name}": ${partLine(part)}. Start on it with directTask, or give it back with projectPart if you can't.`);
                }
                Object.assign(goal, { part: part.key, asker: project.asker, had: part.had, target: part.item ? { item: part.item, count: part.count } : null });
            }
            for (const goal of partGoals().filter(({ part }) => !have.some(({ part: { key } }) => key === part))) {
                const now = view.projects.flatMap(project => project.parts).find(({ key }) => key === goal.part);
                if (now?.state === 'done') {
                    if (goal.target) goal.had = goal.target.count;
                    goals.complete(goal.id, bot);
                } else {
                    goals.removeGoal(goal.id);
                    told.push(`"${goal.name}" is no longer yours: ${!now ? 'it is off the list' : now.who ? `${now.who} has it` : 'it is open again'}. Stop what you were doing for it.`);
                }
            }
            if (told.length && !system.held) system.wake('system', told.join('\n'), { kind: 'project' });
        } finally { settling = false; }
    }

    // ---- what the bot does ----

    ctx.listen(system.events, 'goal', ({ op, name, verified }) => {
        if (settling || !['complete', 'remove'].includes(op) || verified === false) return;
        const goal = goals.listGoals().find(({ name: known, id, part }) => part && (known === name || id === name));
        if (!goal || !mine().some(({ part }) => part.key === goal.part)) return;
        if (op === 'remove') { quietly('projects-do', { op: 'free', part: goal.part }); return; }
        act({ op: 'done', part: goal.part, note: goal.target ? `${agent.name} had them all` : '' })
            .then(({ last, name: whole, asker }) => { if (last && asker) system.wake('system', finishedNews(whole, asker), { kind: 'project' }); }, error => console.warn(`[projects] ${error.message}`));
    });
    ctx.listen(system.events, 'directive', ({ current, last }) => {
        if (current || last?.outcome !== 'done') return;
        const have = mine();
        for (const { part } of have) if (have.length === 1 || sharedWords(last.objective, `${part.text} ${(part.item ?? '').replace(/_/g, ' ')}`)) quietly('projects-do', { op: 'moved', part: part.key });
    });
    ctx.listen(bot, 'death', () => { died = true; });
    const used = watchUsed(ctx, name => originOf(agent, name) === 'player');

    ctx.every(LOOK_EVERY_MS, () => {
        const spent = used.take();
        settle();
        if (!hasCompany()) return;
        for (const goal of partGoals()) {
            const steps = JSON.stringify([goal.check_list, goal.log?.at(-1)]);
            if (planned.has(goal.id) && planned.get(goal.id) !== steps) quietly('projects-do', { op: 'moved', part: goal.part });
            planned.set(goal.id, steps);
        }
        const counted = new Set(view.projects.flatMap(project => project.parts).filter(part => part.item && (part.state !== 'done' || part.kept || part.used)).map(part => part.item));
        const only = items => Object.fromEntries(Object.entries(items ?? {}).filter(([item]) => counted.has(item)));
        const chests = counted.size ? (ctx.ask(OWN_CHESTS)?.list() ?? []).filter(chest => chest.items && Number.isFinite(chest.at)).map(({ at, items, ...place }) => ({ key: placeKey(bot, place), at, items: only(withBuckets(items)) })) : [];
        // A helper's order is split between it and its lead already.
        const own = goals.active().filter(goal => !goal.part && !goal.order).slice(0, 4).map(({ name, goal_description: about }) => (about ? `${name}: ${about}` : name).slice(0, 160));
        const tell = { free: isFree(), goals: own, bag: only(used.bag ?? withBuckets(everythingHad(bot) ?? {})), used: only(spent.used), down: only(spent.down), up: only(spent.up), chests, working: Boolean(system.currentDirective) && !died, died };
        died = false;
        tellOfSelf(tell, { anew: ['used', 'down', 'up'].some(what => Object.keys(tell[what]).length > 0) });
    });
    const isFree = () => system.isFree() && !goals.active().length;
    ctx.register(WAKES, { name: 'offer', when: () => (withOthers() ? 'a part of a shared project is offered to you' : null) });

    // ---- what the MindServer asks of it ----

    ctx.listen(socket, 'projects-tell', ({ kind, project: projectId, part: partId, name, asker, goals: all } = {}, answer = () => {}) => {
        const project = view?.projects.find(({ id }) => id === projectId), part = project?.parts.find(({ id }) => id === partId);
        const tell = text => { system.wake('system', text, { kind: 'project' }); answer(true); };
        if (kind === 'finished') {
            if (asker && system.ready && !system.held) tell(finishedNews(name, asker));
            else answer(true);
        } else if (kind === 'share' && Array.isArray(all) && system.ready && !system.held) {
            tell(shareNews(all, agent.name));
        } else if (kind === 'joined' && project && system.ready && !system.held && goals.active().some(goal => !goal.part)) {
            tell(joinedNews(project));
        } else if (kind === 'offer' && part && isFree()) {
            tell(`You have nothing to do, and a part of "${project.name}" on the shared project list is open: ${partLine(part)}. Take it with projectPart, or another open one that suits you better. If none does, wait.`);
        } else if (kind === 'ask' && part && system.ready && !system.held && bot.players?.[part.who]) {
            mayAsk = { part: part.key, at: Date.now() };
            tell(`${part.who} has had #${part.id} (${part.text}) of "${project.name}" for a while. Ask ${part.who} once how it goes, and whether one of you should take it. Then leave it to them.`);
        } else answer(false);
    });

    // ---- what it leaves to people ----

    let mayAsk = null;  // the part it was told to ask a person about, and when, until it has
    let answering = 0;  // turns that answer a person: what they asked is theirs to bring up
    ctx.intercept(TURN, 'turn', async (next, source, ...rest) => {
        const asks = isPerson(originOf(agent, source));
        if (asks) answering++;
        try { return await next(source, ...rest); } finally { if (asks) answering--; }
    });
    ctx.intercept(TOOL_CALL, 'review', async (next, call, how) => {
        if (how.by !== 'brain' || call.name !== 'say' || typeof call.arguments?.message !== 'string' || answering) return next(call, how);
        const theirs = partsOfPeople(view), line = call.arguments.message;
        const asked = mayAsk && Date.now() - mayAsk.at < ASKS_WITHIN_MS && theirs.find(part => part.key === mayAsk.part);
        if (asked && withoutAsking(line, [asked])) { mayAsk = null; return next(call, how); }
        const cut = withoutAsking(line, theirs);
        if (!cut) return next(call, how);
        const why = `${cut.part.who} has #${cut.part.id} and is left to it. One of you is told when it is time to ask`;
        if (!cut.rest) return `Not said: ${why}. Do something of your own, or wait.`;
        const result = await next({ ...call, arguments: { ...call.arguments, message: cut.rest } }, how);
        return `${toolResultText(result)} Said was only: "${cut.rest}" ${why}.`;
    });

    // ---- what people say ----

    let asked = null; // the last thing a person asked of the bot: { source, message, at, others }, `others`: the bots it was said to as well
    ctx.observe(MESSAGE, ({ args: [source, message] }) => {
        if (!isPerson(originOf(agent, source))) return;
        const text = String(message), { called, everyone } = calledIn(text, view?.members ?? []);
        asked = { source, message: text, at: Date.now(), others: (everyone ? view?.members ?? [] : called).filter(name => name !== agent.name) };
    });
    /** For a request several bots heard: that they did, until it is on the list. Two that start on one each would do it twice. */
    function heardByOthers() {
        if (!asked?.others.length || Date.now() - asked.at > ASKED_LATELY_MS || openProjects(view).some(({ asker, at }) => asker === asked.source && at > asked.at - HEARD_WITHIN_MS)) return [];
        return [`${asked.source} said this to ${asked.others.join(' and ')} too. If it is work, put it on the shared project list with shareProject before any of you starts, with an item and a count for each thing to get or make, also when it is a single thing to build or get, or it is done more than once.`];
    }
    const askedBy = source => (isPerson(originOf(agent, source)) ? { asker: source, request: asked?.source === source ? asked.message : null } : { asker: null, request: null });
    const hear = (from, text) => {
        if (from === agent.name || originOf(agent, from) !== 'player' || !openProjects(view).length) return;
        quietly('projects-heard', { from, text: String(text) });
    };
    ctx.listen(bot, 'chat', (from, text, translate) => { if (translate !== 'chat.type.admin') hear(from, text); });
    ctx.listen(bot, 'whisper', hear);

    // ---- what the Brain has of it ----

    const tools = projectTools({ act, view: () => view, askedBy });
    ctx.register(BRAIN_TOOLS, { name: 'projects', tools: () => (hasCompany() ? tools : []) });
    ctx.intercept(SITUATION, 'memory', (next, role) => {
        const lines = next(role);
        return role === 'brain' && view && hasCompany() ? [...lines, ...heardByOthers(), ...projectLines(view, { name: agent.name, likes, changes: unread() })] : lines;
    });
    function unread() {
        const fresh = view.changes.filter(({ id }) => id > read);
        if (fresh.length) {
            read = fresh.at(-1).id;
            const recent = Date.now() - news.at < NEWS_KEPT_MS ? news.lines : [];
            news = { at: Date.now(), lines: [...recent, ...fresh.filter(({ by }) => by !== agent.name).map(({ text }) => text)] };
        }
        return Date.now() - news.at < NEWS_KEPT_MS ? news.lines : [];
    }
    // Last: in a bot that plays already this happens at once, and the list comes back.
    ctx.at('scope', (_life, scope) => {
        if (worldOf(scope) === world) return;
        const remembers = world !== null || agent.remembers === true;
        world = worldOf(scope);
        quietly('projects-join', { world, remembers, likes, helper: isHelper(config, profile), items: editionOf(bot.registry).itemNames(bot.registry) });
    });
    ctx.own(() => { if (world) socket.emit('projects-leave', { forget: true }); }); // switched off while the bot plays
    return { get view() { return view; }, act, settle };
}
