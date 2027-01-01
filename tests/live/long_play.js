// SPDX-License-Identifier: CC0-1.0
// Leaves a bot, or several together, alone in a survival world for hours, to see how far they get (docs/run-reports.md,
// "A Long Play").
//   node tests/live/long_play.js --profile=<file.json>[,<file.json>] --minutes=240 [--edition=java|bedrock] [--usd=2]
//        [--seed=2026] [--name=<bot>] [--label=<text>] [--goal=<text>] [--goals=<file.json>] [--nudge-after=60] [--save-every=30]
//        [--page=<port>] [--settings=<file.json>] [--rules=<file.json>] [--out=<folder>] [--one-sleeper]
//   node tests/live/long_play.js --from=<a play's folder, or one of its saves/> --minutes=60 [the same options]
// A hosted model is PAID FOR, and hours of it add up: ask before running it. --usd= ends the play once that much is spent.
//
// It leaves a folder under server_data/plays/: the world and the bots' own folders every half hour and at the end, and a
// scorecard. Ctrl-C, or a file named `stop` in that folder, ends it early, with all of that written, and is the way to end
// one with --minutes=none. The bots' traces go to training/ as always. Run it from the repository's folder. On Java it needs Node 22, Java 25 and a
// server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it needs Docker.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import rootSettings from '../../settings.js';
import { asPage, span } from '../../src/agent/run_log/page.js';
import { playFolder, readPlay } from '../../src/agent/run_log/play.js';
import { scorecard } from '../../src/agent/run_log/scorecard.js';
import { Idle, PlayFolder, savedPlay, Spending } from '../helpers/long_play.js';
import { freePort, openPlayWorld } from '../helpers/play_world.js';
import { startAgents } from '../helpers/whole_agent.js';

const GOAL = 'Your long-term goal is a full set of diamond armor, worn: helmet, chestplate, leggings and boots. There is no rush, and nobody is here to ask, so decide everything yourself. Along the way, play freely: explore, find food, make a base with a bed, chests and a furnace, and follow whatever looks interesting. Stay alive. When one job is done, choose the next one yourself.';
const NUDGE = 'You have nothing under way. Nobody is here to ask, so choose what to do next yourself and carry on toward your goal.';
const TOGETHER = others => `You share this world with ${others}, bots like you, and nobody else is here to ask, so decide everything among yourselves. You are a crew: talk with each other, share what you find, help each other out, and split the work as it suits you. What one of you builds or stores is for all of you. Your long-term goal, together, is a full set of diamond armor for each of you, worn: helmet, chestplate, leggings and boots. There is no rush. Along the way, play freely: explore, find food, make a base with beds, chests and a furnace, and follow whatever looks interesting. Stay alive. When one job is done, choose the next one yourself.`;
// The MindServer's own name for a message sent from its page.
const ASKER = 'ADMIN';
const MINUTE = 60_000;
// A bot out of the game for this long is not coming back: its process is given five restarts, which take less.
const GONE_MS = 10 * MINUTE;

const option = (name, fallback = null) => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const number = (name, fallback, least = 0) => {
    const value = Number(option(name, fallback));
    if (!(value >= least)) throw new Error(`--${name}= takes a number, ${least} or more`);
    return value;
};
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

const from = option('from') ? savedPlay(option('from')) : null;
const edition = option('edition', from?.play.edition ?? 'java');
if (!['java', 'bedrock'].includes(edition)) throw new Error('--edition= takes java or bedrock');
if (from && from.play.edition !== edition) throw new Error(`That world is of the ${from.play.edition} edition`);
const profileFiles = option('profile')?.split(',') ?? from?.players.map(({ profile }) => profile);
if (!profileFiles?.every(Boolean)) throw new Error('--profile= names the profile of the bot that plays, or of each with commas between them');
const alone = profileFiles.length === 1;
if (!alone && (option('name') || option('label'))) throw new Error('--name= and --label= are for a bot that plays alone. Several have the names in their profiles');
if (from && from.players.length !== profileFiles.length) throw new Error(`That world had ${from.players.length} bots in it: give as many profiles, or none`);
const profiles = profileFiles.map((file, i) => {
    const profile = { use_brain_agent: true, ...json(file) };
    // A saved world knows its players by name: one that goes on under another name begins with an empty bag.
    profile.name = option('name', from?.players[i].name ?? profile.name ?? 'LongPlay');
    if (!/^\w{3,16}$/.test(profile.name)) throw new Error('A bot\'s name is 3 to 16 letters, digits and underscores: give one with --name=');
    return profile;
});
const names = profiles.map(({ name }) => name);
if (new Set(names).size < names.length) throw new Error(`Each bot needs a name of its own, not ${names.join(', ')}`);
const minutes = option('minutes') === 'none' ? Infinity : number('minutes', 60), saveEvery = number('save-every', 30), nudgeAfter = number('nudge-after', 60);
const usd = option('usd') === 'none' ? Infinity : number('usd', 2);
const seed = option('seed', from?.play.seed ?? '2026');
// --goals=<file.json> has a goal for each bot by name, for bots that are not to do the same.
const goals = option('goals') ? json(option('goals')) : {};
const goalOf = name => goals[name] ?? option('goal') ?? (from ? null : alone ? GOAL : TOGETHER(names.filter(other => other !== name).join(' and ')));
const oneSleeper = process.argv.includes('--one-sleeper');
const page = option('page') ? number('page', 0, 1) : null;
const given = option('settings') ? json(option('settings')) : {};
const rules = option('rules') ? json(option('rules')) : [];

const id = `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}-${edition}-${randomBytes(2).toString('hex')}`;
const folder = new PlayFolder(path.resolve(option('out', path.join('server_data', 'plays', id))), {
    edition, seed, minutes: Number.isFinite(minutes) ? minutes : null, from: option('from'), limitUsd: Number.isFinite(usd) ? usd : null, ...(oneSleeper && { oneSleeper }),
}, names.map((name, i) => ({ name, label: option('label', option('name') ? name : from?.players[i].label ?? name), goal: goalOf(name) })));
const { play } = folder;

let started = Date.now();
const say = text => console.log(`${span((Date.now() - started) / MINUTE).padStart(8)}  ${text}`);
console.log(`${names.join(', ')} ${alone ? 'plays' : 'play'} ${edition} ${Number.isFinite(minutes) ? `for ${minutes} min` : 'until it is stopped'}, ${Number.isFinite(usd) ? `for at most $${usd}` : 'with no limit on what it spends'}. In ${folder.dir}`);

let world = null, agents = [], stopping = null;
const spent = () => play.players.reduce((sum, { spentUsd }) => sum + spentUsd, 0);
let why;
try {
    world = await openPlayWorld({ edition, seed, from: from?.world ?? null, oneSleeper });
    // The test servers' own answer to these is to end at once. Here the first one ends the play, and a second one that.
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
        process.removeAllListeners(signal);
        process.once(signal, () => { stopping = `it was stopped (${signal})`; });
    }
    folder.lend(Object.fromEntries((from?.players ?? []).map(({ bot }, i) => [names[i], bot])));
    agents = await startAgents({ profiles, dir: folder.dir, spawnMs: 180_000, settings: { init_message: '', load_memory: true, share_chests: true, ...given,
        ...world.settings, mindserver_port: page ?? await freePort(),
        training: { ...rootSettings.training, maxRunMb: 2000, ...given.training, capture: true, rules: [...rules, ...(given.training?.rules ?? rootSettings.training?.rules ?? [])] } } });
    await delay(5000);
    started = Date.now();
    const bots = agents.map((agent, i) => ({ agent, player: play.players[i], spending: new Spending(), idle: new Idle(profiles[i].agent_mode === 'helper' ? 0 : nudgeAfter * 1000), away: new Idle(GONE_MS), gone: false, job: '', who: alone ? '' : `${names[i]}: ` }));
    for (const { agent, player } of bots) if (player.goal) agent.tell(ASKER, player.goal);

    let printed = agents[0].log.length, savedAt = started, writtenAt = started;
    for (;;) {
        await delay(1000);
        const now = Date.now();
        for (const each of bots) {
            const { agent, player, spending, away, who } = each;
            player.spentUsd = spending.count(agent.state?.agentSystem?.usage);
            each.inGame = agent.status()?.in_game !== false;
            if (each.inGame) each.gone = false;
            if (away.look(each.inGame || each.gone, now)) {
                each.gone = true;
                say(`${who}left the game and did not come back`);
            }
        }
        if (stopping) why = stopping;
        else if (existsSync(path.join(folder.dir, 'stop'))) why = 'it was stopped (the file `stop`)';
        else if (!agents[0].running) why = 'the agent\'s process ended';
        else if (bots.every(({ gone }) => gone)) why = `${alone ? 'the bot' : 'every bot'} left the game and did not come back`;
        else if (spent() >= usd) why = `it had spent $${usd}`;
        else if (now - started < minutes * MINUTE) why = null;
        else why = 'the time was up';
        if (why) break;

        for (const each of bots) {
            const { agent, player, idle, who } = each, system = agent.state?.agentSystem, objective = system?.directive?.objective ?? '';
            if (objective && objective !== each.job) say(`${who}job: ${objective.slice(0, 200)}`);
            each.job = objective;
            // A helper waits for what it is asked, so it is never told to go on (its Idle waits for nothing).
            if (idle.look(Boolean(objective) || !system || !each.inGame, now)) {
                agent.tell(ASKER, NUDGE);
                player.nudges.push(now);
                say(`${who}nothing under way for a while: told to go on`);
            }
        }
        // Whole lines only: the last one may be on its way still. They share one log.
        const log = agents[0].log, end = log.lastIndexOf('\n') + 1;
        for (const line of log.slice(printed, end).split('\n')) if (line.includes('[alarm] ')) say(line.slice(line.indexOf('[alarm] ')));
        printed = Math.max(printed, end);
        if (saveEvery && now - savedAt >= saveEvery * MINUTE) {
            savedAt = now;
            await folder.save(Math.round((now - started) / MINUTE), world.save)
                .then(dir => say(`saved to ${path.relative(folder.dir, dir)}, $${spent().toFixed(2)} so far`), error => say(`the world was not saved: ${error.message}`));
        }
        // Now and then, so that a play that is killed outright still says which runs it had.
        if (now - writtenAt >= MINUTE) { writtenAt = now; folder.write(); }
    }
} catch (error) {
    why = `it broke: ${error.message}`;
    console.error(error);
    process.exitCode = 1;
}

say(`over: ${why}`);
await agents[0]?.stop().catch(error => say(`the agent did not stop: ${error.message}`));
if (agents.length) writeFileSync(path.join(folder.dir, 'agent.log'), agents[0].log);
if (world) {
    writeFileSync(path.join(folder.dir, 'server.log'), await Promise.resolve(world.log()).catch(() => ''));
    await world.close(path.join(folder.dir, 'world')).catch(error => { say(`the world was not kept: ${error.message}`); process.exitCode = 1; });
}
folder.takeBack();
folder.end(why);
if (play.players.some(({ runs }) => runs.length)) {
    const cards = [];
    for (const { runs, ...extra } of playFolder(folder.dir)) cards.push(scorecard(await readPlay(runs, extra)));
    writeFileSync(path.join(folder.dir, 'scorecard.json'), `${JSON.stringify(alone ? cards[0] : cards, null, 2)}\n`);
    writeFileSync(path.join(folder.dir, 'scorecard.md'), asPage(cards));
    console.log(`\n${asPage(cards)}`);
}
console.log(`All of it is in ${folder.dir}`);
process.exit();
